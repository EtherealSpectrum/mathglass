// Background v3.4.0 — αξιόπιστο toggle + proxy για insert/tracker
(() => {
  'use strict';
  const KEYS = { draft: 'latex_editor_text', geometry: 'latex_panel_geometry' };
  const MSG = {
    INSERT: 'latex-insert-into-page',
    TRACKER: 'latex-inject-tracker',
    CAPTURE_TAB: 'latex-capture-visible-tab',
    TOGGLE_EDITOR: 'latex-toggle-editor',
  };
  const CONTENT_PANEL = 'js/content/floating-panel.js';
  const CONTENT_TRACKER = 'js/content/tracker.js';
  const actionApi = (typeof chrome !== 'undefined' && chrome.action) ? chrome.action
    : (typeof browser !== 'undefined' && browser.action ? browser.action : null);
  const sidePanelApi = (typeof chrome !== 'undefined' && chrome.sidePanel) || null;
  const sidebarApi = (typeof browser !== 'undefined' && browser.sidebarAction) || null;
  const PROTECTED_PREFIXES = [
    'chrome://', 'edge://', 'brave://', 'opera://', 'vivaldi://', 'about:',
    'chrome-extension://', 'moz-extension://',
    'https://chrome.google.com/webstore', 'https://chromewebstore.google.com',
    'https://addons.mozilla.org',
  ];
  const isProtectedPage = url => !url || PROTECTED_PREFIXES.some(p => url.startsWith(p));

  const openWindows = new Set();
  const storageSession = (typeof chrome !== 'undefined' && chrome.storage?.session)
    ? chrome.storage.session
    : ((typeof browser !== 'undefined' && browser.storage?.session) ? browser.storage.session : null);
  const SESSION_OPEN_WINDOWS_KEY = 'mathglass_open_sidepanel_windows';
  async function getOpenWindowsSet() {
    if (storageSession) {
      try {
        const res = await storageSession.get([SESSION_OPEN_WINDOWS_KEY]);
        if (Array.isArray(res?.[SESSION_OPEN_WINDOWS_KEY])) {
          openWindows.clear();
          res[SESSION_OPEN_WINDOWS_KEY].forEach(id => openWindows.add(id));
        }
      } catch { }
    }
    return openWindows;
  }
  async function saveOpenWindowsSet() {
    if (!storageSession) return;
    try { await storageSession.set({ [SESSION_OPEN_WINDOWS_KEY]: Array.from(openWindows) }); } catch { }
  }

  async function toggleSidePanel(tab) {
    if (!sidePanelApi?.open) return;
    const wid = tab.windowId;
    const tracked = await getOpenWindowsSet();
    if (tracked.has(wid)) {
      try {
        await sidePanelApi.setOptions({ enabled: false });
        openWindows.delete(wid);
        await saveOpenWindowsSet();
        await new Promise(r => setTimeout(r, 120));
        await sidePanelApi.setOptions({ enabled: true, path: 'popup.html' });
      } catch (e) {
        try { await sidePanelApi.setOptions({ enabled: true, path: 'popup.html' }); } catch { }
      }
    } else {
      try {
        await sidePanelApi.open({ windowId: wid });
        openWindows.add(wid);
        await saveOpenWindowsSet();
      }
      catch (e) { console.warn('[LaTeX] side panel open failed:', e); }
    }
  }

  function toggleSidebar() {
    if (!sidebarApi) return;
    if (typeof sidebarApi.toggle === 'function') { try { sidebarApi.toggle(); } catch { } return; }
    if (typeof sidebarApi.isOpen === 'function') {
      sidebarApi.isOpen({}, isOpen => { try { isOpen ? sidebarApi.close() : sidebarApi.open(); } catch { } });
      return;
    }
    try { sidebarApi.open(); } catch { }
  }

  function injectPanel(tabId) {
    return (typeof chrome !== 'undefined' ? chrome : browser).scripting.executeScript({
      target: { tabId }, files: [CONTENT_PANEL],
    });
  }

  const lastToggleByTab = new Map();
  async function handleToggle(tab) {
    if (!tab?.id) return;
    const now = Date.now();
    const prev = lastToggleByTab.get(tab.id) || 0;
    if (now - prev < 220) return;
    lastToggleByTab.set(tab.id, now);

    const targetUrl = tab.url || tab.pendingUrl || '';
    if (!isProtectedPage(targetUrl)) {
      try { await injectPanel(tab.id); return; }
      catch (e) { console.warn('[LaTeX] inject failed:', e); }
    }
    if (sidePanelApi?.open) { toggleSidePanel(tab); return; }
    if (sidebarApi) { toggleSidebar(); return; }
  }

  function __insertIntoPageFn(code) {
    const isEditable = e => {
      if (!e) return false;
      const tag = (e.tagName || '').toLowerCase();
      if (tag === 'textarea') return true;
      if (tag === 'input') return ['text', 'search', 'email', 'url'].includes((e.type || 'text').toLowerCase());
      if (e.isContentEditable) return true;
      return false;
    };
    let el = (typeof window.__latexGetLastFocused === 'function') ? window.__latexGetLastFocused() : null;
    if (!isEditable(el)) el = document.activeElement;
    if (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!isEditable(el)) {
      const f = document.forms?.postform;
      if (f?.elements?.message) el = f.elements.message;
    }
    if (!isEditable(el)) el = document.getElementById('message');
    if (!isEditable(el)) {
      el = Array.prototype.slice.call(document.querySelectorAll('textarea'))
        .find(t => t.offsetParent !== null && !t.disabled && !t.readOnly) || null;
    }
    if (!isEditable(el)) return { success: false };
    el.focus();
    if (el.isContentEditable) {
      try {
        const sel = getSelection();
        if (sel?.rangeCount) {
          const r = sel.getRangeAt(0); r.deleteContents();
          const tn = document.createTextNode(code); r.insertNode(tn);
          r.setStartAfter(tn); r.collapse(true);
          sel.removeAllRanges(); sel.addRange(r);
        } else el.textContent += code;
      } catch { el.textContent += code; }
    } else {
      const s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, s) + code + el.value.slice(e);
      el.selectionStart = el.selectionEnd = s + code.length;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { success: true };
  }

  let lastCaptureAt = 0;
  let lastCaptureUrl = null;
  let lastCaptureKey = null;
  async function handleCaptureTab(sender, msg) {
    const now = Date.now();
    const wid = sender?.tab?.windowId;
    const tabKey = `${wid ?? 'w'}:${sender?.tab?.id ?? 't'}`;
    if (!msg?.force && lastCaptureUrl && tabKey === lastCaptureKey && now - lastCaptureAt < 60) {
      return { ok: true, dataUrl: lastCaptureUrl, cached: true };
    }
    const tabsApi = (typeof browser !== 'undefined' && browser.tabs?.captureVisibleTab)
      ? browser.tabs
      : ((typeof chrome !== 'undefined' && chrome.tabs?.captureVisibleTab) ? chrome.tabs : null);
    if (!tabsApi) return { ok: false, reason: 'capture-unsupported' };
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        try {
          const maybePromise = tabsApi.captureVisibleTab(wid, { format: 'png' }, res => {
            const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
            if (err) reject(new Error(err.message));
            else resolve(res || null);
          });
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(resolve, reject);
          }
        } catch (err) {
          reject(err);
        }
      });
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        lastCaptureAt = Date.now();
        lastCaptureUrl = dataUrl;
        lastCaptureKey = tabKey;
        return { ok: true, dataUrl, cached: false };
      }
      return { ok: false, reason: 'empty-capture' };
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  }

  const ffRuntime = (typeof browser !== 'undefined' && browser.runtime) ? browser.runtime : null;
  const tabsApi = (typeof browser !== 'undefined' && browser.tabs)
    ? browser.tabs
    : ((typeof chrome !== 'undefined' && chrome.tabs) ? chrome.tabs : null);
  const commandsApi = (typeof browser !== 'undefined' && browser.commands)
    ? browser.commands
    : ((typeof chrome !== 'undefined' && chrome.commands) ? chrome.commands : null);
  const windowsApi = (typeof browser !== 'undefined' && browser.windows)
    ? browser.windows
    : ((typeof chrome !== 'undefined' && chrome.windows) ? chrome.windows : null);

  async function queryActiveTab() {
    if (!tabsApi?.query) return null;
    try {
      const lastFocused = await new Promise(resolve => {
        try {
          const p = tabsApi.query({ active: true, lastFocusedWindow: true }, tabs => resolve(tabs?.[0] || null));
          if (p && typeof p.then === 'function') p.then(tabs => resolve(tabs?.[0] || null), () => resolve(null));
        } catch { resolve(null); }
      });
      if (lastFocused?.id) return lastFocused;
      const currentWin = await new Promise(resolve => {
        try {
          const p = tabsApi.query({ active: true, currentWindow: true }, tabs => resolve(tabs?.[0] || null));
          if (p && typeof p.then === 'function') p.then(tabs => resolve(tabs?.[0] || null), () => resolve(null));
        } catch { resolve(null); }
      });
      return currentWin?.id ? currentWin : null;
    } catch {
      return null;
    }
  }

  if (ffRuntime) {
    ffRuntime.onMessage.addListener((msg, sender) => {
      if (msg?.action === MSG.INSERT) return ffInsertIntoPage(msg.code);
      if (msg?.action === MSG.TRACKER) return ffInjectTracker();
      if (msg?.action === MSG.CAPTURE_TAB) return handleCaptureTab(sender, msg);
      if (msg?.action === MSG.TOGGLE_EDITOR) {
        return (sender?.tab?.id ? Promise.resolve(sender.tab) : queryActiveTab())
          .then(tab => { if (tab) return handleToggle(tab); });
      }
    });
  }

  async function ffInsertIntoPage(code) {
    try {
      const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id || !/^https?:/.test(tab.url || '')) return { success: false, reason: 'no-eligible-tab' };
      const results = await browser.scripting.executeScript({
        target: { tabId: tab.id }, func: __insertIntoPageFn, args: [code],
      });
      return { success: !!(results?.[0]?.result?.success) };
    } catch (err) {
      return { success: false, reason: String(err?.message || err) };
    }
  }

  async function ffInjectTracker() {
    try {
      const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id || isProtectedPage(tab.url)) return { ok: false, reason: 'no-eligible-tab' };
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: [CONTENT_TRACKER] });
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }

  if (actionApi?.onClicked) actionApi.onClicked.addListener(handleToggle);
  if (commandsApi?.onCommand) {
    commandsApi.onCommand.addListener(async (cmd, cmdTab) => {
      if (cmd !== 'toggle-editor') return;
      const tab = cmdTab?.id ? cmdTab : await queryActiveTab();
      if (tab) handleToggle(tab);
    });
  }
  if (windowsApi?.onRemoved) {
    windowsApi.onRemoved.addListener(wid => {
      openWindows.delete(wid);
      saveOpenWindowsSet();
    });
  }
  if (!ffRuntime && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg?.action === MSG.INSERT) {
        (sender?.tab?.id ? Promise.resolve(sender.tab) : queryActiveTab())
          .then(async tab => {
            if (!tab?.id || !/^https?:/.test(tab.url || '')) {
              sendResponse({ success: false, reason: 'no-eligible-tab' });
              return;
            }
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id }, func: __insertIntoPageFn, args: [msg.code],
            });
            sendResponse({ success: Boolean(results?.[0]?.result?.success) });
          })
          .catch(err => sendResponse({ success: false, reason: String(err?.message || err) }));
        return true;
      }
      if (msg?.action === MSG.CAPTURE_TAB) {
        handleCaptureTab(sender, msg).then(sendResponse).catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
        return true;
      }
      if (msg?.action === MSG.TOGGLE_EDITOR) {
        (sender?.tab?.id ? Promise.resolve(sender.tab) : queryActiveTab())
          .then(tab => (tab ? handleToggle(tab) : null))
          .then(() => sendResponse({ ok: true }))
          .catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
        return true;
      }
      if (msg?.action !== MSG.TRACKER) return;
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
        const tab = tabs?.[0];
        if (!tab?.id || isProtectedPage(tab.url)) { sendResponse({ ok: false, reason: 'no-eligible-tab' }); return; }
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [CONTENT_TRACKER] })
          .then(() => sendResponse({ ok: true }))
          .catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
      });
      return true;
    });
  }
})();
