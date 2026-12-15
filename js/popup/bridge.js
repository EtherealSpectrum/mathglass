import { MSG, KEYS } from '../core/constants.js';
import { $, on, isFloatingPanelMode } from '../core/dom.js';
import { state, applyAdaptiveInk, applyTheme, applyTransparency, applyBlurLevel, applyBlur, applyToolbarHidden, applyPreviewHidden, applyActionsHidden, applyMathEngine, applyBusyTexFallbackEngine, applyForumOverrideEnabled, openDonatePage } from './settings/index.js';
import { createExtBackdropSampler } from './settings/ext-backdrop-sampler.js';
import { get, set, remove } from '../core/storage.js';
import * as toolbar from './toolbar/index.js';
import * as notepad from './notepad/index.js';
import { toggleMusicFromPanel } from './music/index.js';
import { toggleWallpaperFromPanel } from './wallpaper/index.js';

let skipSave = false;

function flushDrafts() {
  if (skipSave) return;
  if (state.ta) set(KEYS.draft, state.ta.value);
  const npTa = $('#notepad-input');
  if (npTa) set(KEYS.notepadText, npTa.value);
}

export const __insertIntoPageFn = function (code) {
  function isEditable(e) {
    if (!e) return false;
    const tag = e.tagName ? e.tagName.toLowerCase() : '';
    if (tag === 'textarea') return true;
    if (tag === 'input') return ['text', 'search', 'email', 'url'].includes((e.type || 'text').toLowerCase());
    if (e.isContentEditable) return true;
    return false;
  }

  let el = (typeof window.__latexGetLastFocused === 'function') ? window.__latexGetLastFocused() : null;
  if (!isEditable(el)) el = document.activeElement;
  if (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!isEditable(el)) {
    const form = document.forms ? document.forms['postform'] : null;
    if (form?.elements?.message) el = form.elements['message'];
  }
  if (!isEditable(el)) {
    el = document.getElementById('message');
  }
  if (!isEditable(el)) {
    const cand = Array.prototype.slice.call(document.querySelectorAll('textarea'))
      .filter(t => t.offsetParent !== null && !t.disabled && !t.readOnly);
    if (cand.length) el = cand[0];
  }
  if (!isEditable(el)) return { success: false };

  if (el.isContentEditable) {
    el.focus();
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const textNode = document.createTextNode(code);
        range.insertNode(textNode);
        range.setStartAfter(textNode);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      } else el.textContent += code;
    } catch { el.textContent += code; }
  } else {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.value = el.value.slice(0, start) + code + el.value.slice(end);
    const pos = start + code.length;
    try { el.selectionStart = el.selectionEnd = pos; } catch { }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.focus();
  }
  return { success: true };
};

const isInlineMode = document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
const isExtensionContext = location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
const canBridgeToParent = isExtensionContext || isInlineMode || isFloatingPanelMode();

export function reportNaturalSize(delay) {
  if (window.parent === window || !canBridgeToParent) return;
  clearTimeout(reportNaturalSize._t);
  reportNaturalSize._t = setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
    const q = s => document.querySelector(s);
    const headerH = q('.standalone-header')?.offsetHeight || 0;
    const tbEl = q('#toolbars-container');
    const tbH = (tbEl && !tbEl.classList.contains('hidden')) ? tbEl.offsetHeight : 0;
    const tsEl = q('#toolbar-search-wrap');
    const tsH = tsEl ? tsEl.offsetHeight : 0;
    const rzEl = q('#resizer-middle');
    const rzH = (rzEl && !rzEl.classList.contains('hidden')) ? rzEl.offsetHeight : 0;
    const kbdEl = q('#mg-mobile-keyboard');
    const ubH = (kbdEl && kbdEl.classList.contains('active') && getComputedStyle(kbdEl).display !== 'none') ? kbdEl.offsetHeight : 0;
    const ftEl = q('footer');
    const ftH = (ftEl && !ftEl.classList.contains('hidden')) ? (ftEl.offsetHeight || 120) : 0;
    const pvHidden = q('.preview-outer')?.classList.contains('hidden');
    const pvMin = pvHidden ? 0 : Math.max(50, parseInt(getComputedStyle(document.documentElement).getPropertyValue('--preview-min-height')) || 50);
    window.parent.postMessage({ type: MSG.PANEL_NATURAL_SIZE, height: Math.ceil(headerH + tbH + tsH + 50 - rzH + pvMin + ubH + ftH + 12) }, '*');
  })), delay ?? 60);
}

function queryExtensionApi(fn, ...args) {
  return new Promise(resolve => {
    if (typeof fn !== 'function') { resolve(null); return; }
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      resolve(val ?? null);
    };
    try {
      const maybePromise = fn(...args, res => finish(res));
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(finish, () => finish(null));
      }
    } catch {
      finish(null);
    }
  });
}

async function initSidePanelPortBridge(extRoot, sig) {
  if (!extRoot?.runtime?.connect || sig.aborted) return;
  const currentTab = extRoot.tabs?.getCurrent ? await queryExtensionApi(extRoot.tabs.getCurrent.bind(extRoot.tabs)) : null;
  if (currentTab?.id || sig.aborted) return;

  const isFirefoxExt = typeof browser !== 'undefined' && typeof browser.runtime?.getBrowserInfo === 'function';
  window.__isMathGlassSidePanel = true;

  let activePort = null;
  let reconnectTimer = null;
  let lastReconnectAt = 0;
  let isClosing = false;

  const closeNow = () => {
    isClosing = true;
    clearTimeout(reconnectTimer);
    flushDrafts();
    try { activePort?.disconnect(); } catch { }
    activePort = null;
    try { window.close(); } catch { }
  };

  if (!isFirefoxExt) {
    window.__closeSidePanel = closeNow;
  }

  const resolveWindowId = async () => {
    const winApi = extRoot.windows;
    if (!winApi) return null;
    if (typeof winApi.getCurrent === 'function') {
      const w = await queryExtensionApi(winApi.getCurrent.bind(winApi));
      if (Number.isInteger(w?.id)) return w.id;
    }
    if (typeof winApi.getLastFocused === 'function') {
      const w = await queryExtensionApi(winApi.getLastFocused.bind(winApi));
      if (Number.isInteger(w?.id)) return w.id;
    }
    return null;
  };

  const connectPort = async () => {
    if (isClosing || sig.aborted) return;
    const wid = await resolveWindowId();
    if (!Number.isInteger(wid) || isClosing || sig.aborted) return;
    let port;
    try {
      port = extRoot.runtime.connect({ name: 'mathglass-sidepanel' });
    } catch {
      return;
    }
    activePort = port;
    port.onMessage.addListener(msg => {
      if (msg?.type === 'close-sidepanel') closeNow();
    });
    port.onDisconnect.addListener(() => {
      if (activePort === port) activePort = null;
      if (isClosing || sig.aborted) return;
      const now = Date.now();
      if (now - lastReconnectAt < 1000) return;
      lastReconnectAt = now;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => { void connectPort(); }, 250);
    });
    try {
      port.postMessage({ type: 'sidepanel-ready', windowId: wid });
    } catch { }
  };

  const cleanup = () => {
    isClosing = true;
    clearTimeout(reconnectTimer);
    try { activePort?.disconnect(); } catch { }
    activePort = null;
  };

  sig.addEventListener('abort', cleanup, { once: true });
  on(window, 'pagehide', cleanup, false, sig);
  void connectPort();
}

export function init(ac) {
  const sig = ac.signal;
  window.__reportNaturalSize = reportNaturalSize;
  window.__insertIntoPageFn = __insertIntoPageFn;
  const extSampler = createExtBackdropSampler(sig);

  on(window, 'message', e => {
    const d = e.data;
    if (!d) return;
    if (d.type === MSG.PANEL_WILL_CLOSE) {
      window.__handoffAmbientMusic?.();
      skipSave = true;
      remove(KEYS.draft);
      return;
    }
    if (d.type === MSG.PANEL_SAVE_DRAFT) {
      flushDrafts();
      return;
    }
    if (d.type === 'latex-panel-bg-luminance') {
      applyAdaptiveInk(d);
      return;
    }
    if (d.type === 'latex-panel-host-rect') {
      extSampler.updateHostRect(d);
      return;
    }
    if (d.type === MSG.PANEL_ACTION) {
      switch (d.action) {
        case 'set-panel-anchors': toolbar.setPanelAnchors(d); break;
        case 'toggle-settings': toolbar.toggleSettingsFromPanel(d.anchorLeft); break;
        case 'toggle-recent': toolbar.toggleRecentFromPanel(d.anchorLeft); break;
        case 'toggle-wallpaper': toggleWallpaperFromPanel(d.anchorLeft); break;
        case 'toggle-music': toggleMusicFromPanel(d.anchorLeft); break;
        case 'toggle-notepad': notepad.toggleNotepad(); break;
        case 'toggle-tutorial':
          if (window.__isTutorialOpen?.()) window.__closeTutorial?.(true);
          else window.__openTutorial?.(true);
          break;
        case 'toggle-web-mode':
          if (!isExtensionContext || window.mathglassDesktop?.isDesktop) {
            window.__toggleWebBrowser?.();
          }
          break;
        case 'open-donate': openDonatePage(); break;
        case 'close-popups': toolbar.closeAllPopups(); break;
        case 'focus-editor': try { window.focus(); } catch { } window.__focusActiveEditor?.(); break;
        case 'run-shortcut': window.__handlePanelShortcut?.(d); break;
        case 'set-theme': applyTheme(d.theme, false); break;
        case 'set-transparency':
          applyTransparency(d.level, false);
          extSampler.nudge(true);
          break;
        case 'nudge-sampler':
          extSampler.nudge(true);
          break;
        case 'set-blur': applyBlur(d.enabled, false); break;
        case 'set-blur-level': applyBlurLevel(d.level, false); break;
        case 'set-toolbar-hidden':
          applyToolbarHidden(d.hidden, false);
          toolbar.closeAllPopups();
          reportNaturalSize(60);
          break;
        case 'set-preview-hidden':
          applyPreviewHidden(d.hidden, false);
          reportNaturalSize(60);
          break;
        case 'set-actions-hidden':
          applyActionsHidden(d.hidden, false);
          reportNaturalSize(60);
          break;
        case 'set-math-engine':
          if (typeof d.engine === 'string') applyMathEngine(d.engine, false);
          break;
        case 'set-busytex-fallback':
          if (typeof d.fallbackEngine === 'string') applyBusyTexFallbackEngine(d.fallbackEngine, false);
          break;
        case 'set-forum-override':
          if (typeof d.enabled === 'boolean') applyForumOverrideEnabled(d.enabled, false);
          break;
        case 'music-handoff':
          window.__handoffAmbientMusic?.();
          break;
      }
    }
  }, false, sig);

  if (window.parent === window) {
    const extRoot = (typeof browser !== 'undefined' && browser.runtime) ? browser : (typeof chrome !== 'undefined' ? chrome : null);
    try { extRoot?.runtime?.sendMessage?.({ action: MSG.INJECT_TRACKER })?.catch?.(() => { }); } catch { }
    if (isExtensionContext && !isInlineMode && !window.mathglassDesktop?.isDesktop && extRoot?.runtime?.connect) {
      initSidePanelPortBridge(extRoot, sig);
    }
  }

  on(window, 'pagehide', flushDrafts, false, sig);
  on(document, 'visibilitychange', () => { if (document.hidden) flushDrafts(); }, false, sig);

  on(window, 'wheel', e => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || window.parent === window || !canBridgeToParent) return;
    let el = e.target;
    while (el && el !== document.body && el !== document.documentElement) {
      const cs = getComputedStyle(el);
      const canY = cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowY === 'overlay';
      const canX = cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'overlay';
      const v = canY && (el.scrollHeight - el.clientHeight) > 1;
      const h = canX && (el.scrollWidth - el.clientWidth) > 1;
      const hd = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (v && ((e.deltaY > 0 && el.scrollTop < el.scrollHeight - el.clientHeight - 1) || (e.deltaY < 0 && el.scrollTop > 1))) return;
      if (h && (hd || !v) && ((e.deltaX > 0 && el.scrollLeft < el.scrollWidth - el.clientWidth - 1) || (e.deltaX < 0 && el.scrollLeft > 1))) return;
      el = el.parentElement;
    }
    e.preventDefault();
    window.parent.postMessage({ type: MSG.PANEL_SCROLL, deltaX: e.deltaX, deltaY: e.deltaY }, '*');
  }, { passive: false }, sig);

  get([KEYS.draft]).then(r => {
    if (typeof r[KEYS.draft] === 'string' && !window.__draftUserEdited) {
      state.ta.value = r[KEYS.draft];
      window.__resetTextareaHistory?.(state.ta);
      window.__renderPreview?.();
      window.__refreshSyntaxHighlight?.();
      window.__syncHighlightFont?.('latex-input');
    }
  });
}
