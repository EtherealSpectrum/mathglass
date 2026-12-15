import { KEYS, LIMITS, DEFAULTS, FONT_PRESETS, WINDOW_PRESETS } from '../../core/constants.js';
import { $, clamp, isAiOcrSupported, isWebAppMode, isMobileAppMode, isFloatingPanelMode } from '../../core/dom.js';
import { normalizeEngine, setEngine, normalizeBusyTexFallbackEngine, setBusyTexFallbackEngine, ENGINE_BUSYTEX } from '../../core/math-engine.js';
import { ensureBusyTexReady, subscribeBusyTexProgress, getBusyTexProgress } from '../../core/busytex/index.js';
import { loadBusyTexToolbarAtlas, isBusyTexToolbarAtlasLoaded } from '../../core/busytex-toolbar-atlas.js';
import { mirrorSet } from '../../core/storage.js';
import { previewState, katexPreviewCache } from '../preview/state.js';
import { state, SCALE_PROP, SCALE_KEY, persist } from './state.js';
import {
  isThemeLocked,
  isTransparencyThemeLocked,
  isWallpaperThemeLocked,
  syncDesktopVisualState,
  applyDomTheme,
  syncThemeLockUi,
  applyAdaptiveInk,
  setWallpaperAdaptiveState,
  onTransparencyLevelChange,
} from './adaptive-theme.js';

export {
  applyAdaptiveInk,
  isThemeLocked,
  isTransparencyThemeLocked,
  isWallpaperThemeLocked,
  syncThemeLockUi,
  setWallpaperAdaptiveState,
};

export function isInlineMode() {
  return document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
}

function postToFloatingHost(payload) {
  if (typeof window === 'undefined' || window.parent === window || isInlineMode() || !isFloatingPanelMode()) return;
  try { window.parent.postMessage(payload, '*'); } catch { }
}

export function applyTheme(theme, shouldPersist = true, { fromAuto = false } = {}) {
  const inlineMode = isInlineMode();
  const t = theme === 'light' ? 'light' : 'dark';
  if (!fromAuto && isThemeLocked()) return;
  if (!fromAuto) {
    state.manualTheme = t;
    window.__onManualThemeChangeForWallpaper?.(t);
  }
  applyDomTheme(t);
  if (!fromAuto) {
    const themeKey = inlineMode ? KEYS.inlineTheme : KEYS.theme;
    if (shouldPersist) {
      persist(themeKey, t);
      postToFloatingHost({ type: 'latex-panel-theme', theme: t, persist: true });
    } else {
      mirrorSet(themeKey, t);
    }
  }
}

export function snapTransparency(raw) {
  const v = clamp(Math.round(Number(raw) || 0), 0, 100);
  return v >= 88 && v <= 96 ? 90 : v;
}

export function applyTransparency(lvl, shouldPersist = true) {
  const noWindowTransparency = isInlineMode() || isWebAppMode() || isMobileAppMode();
  const level = noWindowTransparency ? 0 : clamp(Math.round(Number(lvl) || 0), 0, 100);
  const panelAlpha = level > 0 ? 1 - level / 100 : 1;
  const panelHoverAlpha = Math.round(Math.min(1, panelAlpha + 0.5) * 1000) / 1000;
  const wpPanelAlpha = 0;
  const wpOpacity = Math.round(Math.max(0, 1 - level / 100) * 1000) / 1000;
  const root = document.documentElement;
  root.setAttribute('data-transparent', level > 0 ? 'true' : 'false');
  root.setAttribute('data-full-transparent', level >= 100 ? 'true' : 'false');
  root.style.setProperty('--panel-alpha', String(panelAlpha));
  root.style.setProperty('--mg-cc-panel-hover-alpha', String(panelHoverAlpha));
  root.style.setProperty('--wp-panel-alpha', String(wpPanelAlpha));
  root.style.setProperty('--mg-wp-opacity', String(wpOpacity));
  onTransparencyLevelChange(level);
  window.__onTransparencyChangedForWallpaper?.(level);
  const trT = $('#transparency-toggle'), trS = $('#transparency-slider'), trV = $('#transparency-val');
  if (trT) { trT.classList.toggle('active', level > 0); trT.title = (level > 0 ? 'Αδιαφάνεια' : 'Διαφάνεια') + ' (Alt+O)'; }
  if (trS) {
    if (Number(trS.value) !== level) trS.value = String(level);
    trS.title = `Βαθμός Διαφάνειας: ${level}%${level === 90 ? ' (Μαγνήτης 90%)' : ' (μαγνήτης στο 90%)'}`;
  }
  if (trV) { trV.textContent = `${level}%`; trV.classList.toggle('at-magnet', level === 90); }
  syncDesktopVisualState();
  if (!noWindowTransparency) {
    if (shouldPersist) {
      persist(KEYS.transparency, level);
      postToFloatingHost({ type: 'latex-panel-transparency', level, persist: true });
    } else {
      mirrorSet(KEYS.transparency, level);
    }
  }
}

export function snapBlurLevel(raw) {
  const num = Number(raw);
  const v = Number.isFinite(num)
    ? clamp(Math.round(num), LIMITS.blurLevel.min, LIMITS.blurLevel.max)
    : DEFAULTS.blurLevel;
  const mag = LIMITS.blurLevel.magnet;
  return Math.abs(v - mag) <= 2 ? mag : v;
}

function syncBlurCssVars() {
  const root = document.documentElement;
  const blurOn = root.getAttribute('data-blur') !== 'false';
  const wpActive = root.getAttribute('data-custom-wallpaper') === 'true';
  const rawLvl = Number(state.blurLevel);
  const px = clamp(
    Math.round(Number.isFinite(rawLvl) ? rawLvl : DEFAULTS.blurLevel),
    LIMITS.blurLevel.min,
    LIMITS.blurLevel.max
  );
  const overlayPx = Math.min(px, 10);
  const pxVal = `${px}px`;
  const overlayVal = `${overlayPx}px`;
  const activeWpBlurVal = (blurOn && wpActive) ? pxVal : '0px';
  if (root.style.getPropertyValue('--mg-blur-px') !== pxVal) {
    root.style.setProperty('--mg-blur-px', pxVal);
  }
  if (root.style.getPropertyValue('--mg-overlay-blur-px') !== overlayVal) {
    root.style.setProperty('--mg-overlay-blur-px', overlayVal);
  }
  if (!isWebAppMode() && !isMobileAppMode()) {
    if (!isInlineMode() && root.style.getPropertyValue('--mg-wp-active-blur') !== activeWpBlurVal) {
      root.style.setProperty('--mg-wp-active-blur', activeWpBlurVal);
    }
  }
  return wpActive;
}

let blurLevelRaf = 0;
let lastCommittedBlurKey = '';

export function applyBlurLevel(lvl, shouldPersist = true) {
  const noGlobalBlur = isInlineMode() || isWebAppMode() || isMobileAppMode();
  const parsed = Number(lvl);
  const level = noGlobalBlur
    ? 0
    : (Number.isFinite(parsed)
      ? clamp(Math.round(parsed), LIMITS.blurLevel.min, LIMITS.blurLevel.max)
      : DEFAULTS.blurLevel);
  state.blurLevel = level;
  const blS = $('#blur-level-slider'), blV = $('#blur-level-val');
  if (blS) {
    if (Number(blS.value) !== level) blS.value = String(level);
    blS.title = `Βαθμός Θολώματος: ${level}px${level === LIMITS.blurLevel.magnet ? ' (Μαγνήτης προεπιλογής)' : ' (μαγνήτης στο 14px)'}`;
  }
  if (blV) {
    const nextText = `${level}px`;
    if (blV.textContent !== nextText) blV.textContent = nextText;
    blV.classList.toggle('at-magnet', level === LIMITS.blurLevel.magnet);
  }
  const commitBlurFrame = (force = false) => {
    blurLevelRaf = 0;
    const blurOn = document.documentElement.getAttribute('data-blur') !== 'false';
    const wpActive = syncBlurCssVars();
    const commitKey = `${blurOn}|${state.blurLevel}|${wpActive}`;
    if (!force && commitKey === lastCommittedBlurKey) return;
    lastCommittedBlurKey = commitKey;
    if (wpActive) window.__onBlurChangedForWallpaper?.(true);
    if (!noGlobalBlur && window.parent !== window) {
      try { window.parent.postMessage({ type: 'latex-panel-blur-level', level: state.blurLevel, persist: shouldPersist }, '*'); } catch { }
    }
    syncDesktopVisualState();
  };
  if (shouldPersist || typeof requestAnimationFrame !== 'function') {
    if (blurLevelRaf) {
      try { cancelAnimationFrame(blurLevelRaf); } catch { }
      blurLevelRaf = 0;
    }
    commitBlurFrame(shouldPersist);
  } else if (!blurLevelRaf) {
    blurLevelRaf = requestAnimationFrame(() => commitBlurFrame(false));
  }
  if (!noGlobalBlur) {
    if (shouldPersist) persist(KEYS.blurLevel, level);
    else mirrorSet(KEYS.blurLevel, level);
  }
}

export function applyBlur(enabled, shouldPersist = true) {
  const noGlobalBlur = isInlineMode() || isWebAppMode() || isMobileAppMode();
  const b = noGlobalBlur ? false : (enabled !== false);
  document.documentElement.setAttribute('data-blur', b ? 'true' : 'false');
  const wpActive = syncBlurCssVars();
  if (wpActive) window.__onBlurChangedForWallpaper?.(true);
  const btn = $('#blur-toggle');
  if (btn) { btn.classList.toggle('active', b); btn.title = (b ? 'Θόλωμα (Τζαμαρία): ΕΝΕΡΓΟ' : 'Θόλωμα (Τζαμαρία): ΑΝΕΝΕΡΓΟ') + ' (Alt+B)'; }
  if (!noGlobalBlur && window.parent !== window) {
    try { window.parent.postMessage({ type: 'latex-panel-blur-enabled', enabled: b, persist: shouldPersist }, '*'); } catch { }
  }
  if (!noGlobalBlur) {
    if (shouldPersist) persist(KEYS.blurEnabled, b);
    else mirrorSet(KEYS.blurEnabled, b);
  }
  syncDesktopVisualState();
}

export function applyToolbarHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('#toolbars-container')?.classList.toggle('hidden', h);
  const btn = $('#toolbar-toggle');
  if (btn) { btn.classList.toggle('active', h); btn.title = (h ? 'Εμφάνιση εργαλειοθήκης' : 'Απόκρυψη εργαλειοθήκης') + ' (Alt+K)'; }
  if (shouldPersist) {
    persist(KEYS.toolbarHidden, h);
    postToFloatingHost({ type: 'latex-panel-toolbar-hidden', hidden: h, persist: true });
  } else {
    mirrorSet(KEYS.toolbarHidden, h);
  }
}

export function applyNotepadToolbarHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('#phpbb-toolbar')?.classList.toggle('hidden', h);
  if (h) {
    $('#phpbb-headings-menu')?.classList.remove('active');
    $('#phpbb-size-menu')?.classList.remove('active');
    $('#phpbb-color-menu')?.classList.remove('active');
  }
  const btn = $('#notepad-toolbar-toggle-btn');
  if (btn) { btn.classList.toggle('active', !h); btn.setAttribute('aria-pressed', String(!h)); btn.title = (h ? 'Εμφάνιση' : 'Απόκρυψη') + ' εργαλειοθήκης σημειωματάριου phpBB (Alt+G)'; }
  requestAnimationFrame(() => { window.__refreshNotepadCaret?.(); window.__refreshLatexCaret?.(); });
  if (shouldPersist) persist(KEYS.notepadToolbarHidden, h);
  else mirrorSet(KEYS.notepadToolbarHidden, h);
}

export function applyPreviewHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  for (const sel of ['.preview-outer', '#resizer-middle', '#notepad-preview-outer', '#notepad-resizer']) $(sel)?.classList.toggle('hidden', h);
  const btn = $('#preview-toggle');
  if (btn) { btn.classList.toggle('active', h); btn.title = (h ? 'Εμφάνιση ζωντανής προεπισκόπησης' : 'Απόκρυψη ζωντανής προεπισκόπησης') + ' (Alt+P)'; }
  if (!h) requestAnimationFrame(() => { window.__renderPreview?.(false); window.__renderHybridPreview?.(true, false); });
  if (shouldPersist) {
    persist(KEYS.previewHidden, h);
    postToFloatingHost({ type: 'latex-panel-preview-hidden', hidden: h, persist: true });
  } else {
    mirrorSet(KEYS.previewHidden, h);
  }
}

export function applyActionsHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('footer')?.classList.toggle('hidden', h);
  $('.notepad-footer')?.classList.toggle('hidden', h);
  const btn = $('#actions-toggle');
  if (btn) {
    btn.classList.toggle('active', h);
    btn.setAttribute('aria-pressed', String(h));
    btn.title = (h ? 'Εμφάνιση μπάρας ενεργειών' : 'Απόκρυψη μπάρας ενεργειών') + ' (Alt+Shift+A)';
  }
  window.__reportNaturalSize?.(60);
  if (shouldPersist) {
    persist(KEYS.actionsHidden, h);
    postToFloatingHost({ type: 'latex-panel-actions-hidden', hidden: h, persist: true });
  } else {
    mirrorSet(KEYS.actionsHidden, h);
  }
}

export function applySettingsCollapsed(collapsed, shouldPersist = true) {
  const h = collapsed !== false;
  const tg = $('#toggle-group');
  const sb = $('#settings-btn');
  if (tg) tg.classList.toggle('hidden', h);
  if (sb) {
    sb.classList.toggle('active', h);
    sb.setAttribute('aria-expanded', String(!h));
    sb.title = (h ? 'Εμφάνιση διακοπτών μορφοποίησης' : 'Απόκρυψη διακοπτών μορφοποίησης') + ' (Alt+V)';
  }
  if (shouldPersist) persist(KEYS.settingsCollapsed, h);
  else mirrorSet(KEYS.settingsCollapsed, h);
}

// Legacy no-op: WYSIWYG LEDs were removed in v3.5.0.
export function syncNavIndicators() {}
if (typeof window !== 'undefined') window.__syncNavIndicators = syncNavIndicators;

// Hard-disabled in MathGlass v3.5.0: WYSIWYG preview editing is permanently turned off.
export function applyPreviewEdit(_enabled, shouldPersist = true) {
  state.previewEditEnabled = false;
  state.intuitiveNavEnabled = false;
  state.previewNavActive = false;
  window.__setNotepadPreviewNav?.(false);
  if (shouldPersist) persist(KEYS.previewEdit, false);
  else mirrorSet(KEYS.previewEdit, false);
}
export const applyIntuitiveNav = applyPreviewEdit;

export function applyPreviewClickCursorLock() {
  state.previewClickCursorLock = false;
  document.documentElement.setAttribute('data-cursor-lock', 'false');
}

export function applyNotepadLayout(layout, shouldPersist = true) {
  const lay = ['left', 'right', 'top', 'bottom'].includes(layout) ? layout : DEFAULTS.previewLayout;
  state.previewLayout = lay;
  state.notepadLayout = (lay === 'left' || lay === 'right') ? lay : 'bottom';
  if (window.__applyPreviewLayout) {
    window.__applyPreviewLayout(lay, shouldPersist);
  } else {
    document.documentElement.setAttribute('data-preview-layout', lay);
    if (shouldPersist) persist(KEYS.previewLayout, lay);
    else mirrorSet(KEYS.previewLayout, lay);
  }
}

let busytexProgressUnsub = null;

function updateBusyTexProgressUi(prog) {
  const isBusyTex = state.mathEngine === ENGINE_BUSYTEX;
  const pct = Math.max(0, Math.min(100, Math.round(Number(prog?.percent) || 0)));
  const status = prog?.status || 'idle';
  const isError = status === 'error';
  const isActive = status === 'loading' || status === 'compiling';

  const statusText = isError
    ? 'Σφάλμα TeX'
    : (status === 'loading'
      ? `Φόρτωση ${pct}%`
      : (status === 'compiling'
        ? `Μεταγλώττιση ${pct}%`
        : (status === 'ready' ? 'BusyTeX 100%' : 'BusyTeX 0%')));

  for (const id of ['busytex-progress-pill', 'notepad-busytex-progress-pill']) {
    const pill = $(`#${id}`);
    if (!pill) continue;
    pill.classList.toggle('is-visible', isBusyTex);
    pill.classList.toggle('is-active', isActive);
    pill.classList.toggle('is-ready', status === 'ready');
    pill.classList.toggle('is-error', isError);
    const txt = pill.querySelector('.mg-bt-prog-text');
    const bar = pill.querySelector('.mg-bt-prog-fill');
    if (txt) txt.textContent = statusText;
    if (bar) bar.style.width = `${pct}%`;
    pill.title = prog?.label ? `${prog.label} (${pct}%)` : `BusyTeX (${pct}%)`;
  }

  const settingsStatus = $('#settings-busytex-progress');
  if (settingsStatus) {
    settingsStatus.classList.toggle('is-visible', isBusyTex);
    settingsStatus.classList.toggle('is-active', isActive);
    settingsStatus.classList.toggle('is-ready', status === 'ready');
    settingsStatus.classList.toggle('is-error', isError);
    const txt = settingsStatus.querySelector('.mg-bt-prog-text');
    const bar = settingsStatus.querySelector('.mg-bt-prog-fill');
    if (txt) txt.textContent = `${prog?.label || 'BusyTeX'}: ${pct}%`;
    if (bar) bar.style.width = `${pct}%`;
  }
}

export function applyExportScale(val, shouldPersist = true) {
  const num = Number(val);
  const rounded = Number.isFinite(num)
    ? Math.round(clamp(num, LIMITS.exportScale.min, LIMITS.exportScale.max) * 10000) / 10000
    : DEFAULTS.exportScale;
  state.exportScale = rounded;
  if (shouldPersist) persist(KEYS.exportScale, rounded);
  else mirrorSet(KEYS.exportScale, rounded);
}

export function applyMathEngine(engine, shouldPersist = true) {
  const eng = normalizeEngine(engine);
  const prev = state.mathEngine;
  state.mathEngine = eng;
  setEngine(eng);
  document.documentElement.setAttribute('data-math-engine', eng);

  const btnLatex = $('#math-engine-latex');
  const btnClassic = $('#math-engine-classic');
  const btnKatex = $('#math-engine-katex');
  const btnCm = $('#math-engine-cm');
  const btnBusytex = $('#math-engine-busytex');
  if (btnLatex) {
    btnLatex.classList.toggle('active', eng === 'latex');
    btnLatex.setAttribute('aria-checked', String(eng === 'latex'));
  }
  if (btnClassic) {
    btnClassic.classList.toggle('active', eng === 'classic');
    btnClassic.setAttribute('aria-checked', String(eng === 'classic'));
  }
  if (btnKatex) {
    btnKatex.classList.toggle('active', eng === 'katex');
    btnKatex.setAttribute('aria-checked', String(eng === 'katex'));
  }
  if (btnCm) {
    btnCm.classList.toggle('active', eng === 'cm');
    btnCm.setAttribute('aria-checked', String(eng === 'cm'));
  }
  if (btnBusytex) {
    btnBusytex.classList.toggle('active', eng === ENGINE_BUSYTEX);
    btnBusytex.setAttribute('aria-checked', String(eng === ENGINE_BUSYTEX));
  }

  if (eng === ENGINE_BUSYTEX) {
    if (!busytexProgressUnsub) {
      busytexProgressUnsub = subscribeBusyTexProgress(updateBusyTexProgressUi);
    } else {
      updateBusyTexProgressUi(getBusyTexProgress());
    }
    if (!isBusyTexToolbarAtlasLoaded()) {
      loadBusyTexToolbarAtlas().then(() => {
        if (state.mathEngine !== ENGINE_BUSYTEX) return;
        window.__rebuildToolbar?.();
        window.__rebuildMobileKeyboard?.();
        window.__refreshMatrixPreviews?.();
        window.__refreshSymbolSearch?.();
      }).catch(() => { });
    }
    ensureBusyTexReady().catch(() => { });
  } else {
    updateBusyTexProgressUi(getBusyTexProgress());
  }

  if (prev !== eng) {
    katexPreviewCache.clear();
    previewState.lastRenderedSrc = null;
    previewState.lastRenderedEngine = eng;
    window.__invalidateAutocompleteCatalog?.();
    window.__rebuildToolbar?.();
    window.__rebuildMobileKeyboard?.();
    window.__refreshMatrixPreviews?.();
    window.__refreshSymbolSearch?.();
    window.__renderPreview?.(false, true);
    window.__renderHybridPreview?.(true, false, true);
    window.__refreshSyntaxHighlight?.();
    window.__refreshMonotonicityPreview?.();
  }

  if (shouldPersist) {
    persist(KEYS.mathEngine, eng);
    if (!isInlineMode()) window.__syncWebBrowserPrefs?.({ [KEYS.mathEngine]: eng });
  } else {
    mirrorSet(KEYS.mathEngine, eng);
  }
}

export function applyBusyTexFallbackEngine(fallbackEngine, shouldPersist = true) {
  const fb = normalizeBusyTexFallbackEngine(fallbackEngine);
  const prev = state.busytexFallbackEngine;
  state.busytexFallbackEngine = fb;
  setBusyTexFallbackEngine(fb);

  const sel = $('#busytex-fallback-select');
  if (sel && sel.value !== fb) sel.value = fb;

  if (prev !== fb) {
    if (state.mathEngine === ENGINE_BUSYTEX) {
      window.__renderPreview?.(false, false);
      window.__renderHybridPreview?.(true, false, false);
    }
  }

  if (shouldPersist) {
    persist(KEYS.busytexFallbackEngine, fb);
    if (!isInlineMode()) window.__syncWebBrowserPrefs?.({ [KEYS.busytexFallbackEngine]: fb });
  } else {
    mirrorSet(KEYS.busytexFallbackEngine, fb);
  }
}

export function applyForumOverrideEnabled(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.forumOverrideEnabled = on;
  const btn = $('#forum-override-toggle');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on
      ? 'Απόδοση στο φόρουμ (mathematica.gr): ΕΝΕΡΓΗ'
      : 'Απόδοση στο φόρουμ (mathematica.gr): ΑΝΕΝΕΡΓΗ';
  }
  mirrorSet('mg_forum_override_enabled', on ? '1' : '0');
  if (shouldPersist) {
    persist(KEYS.forumOverrideEnabled, on);
    if (!isInlineMode()) window.__syncWebBrowserPrefs?.({ [KEYS.forumOverrideEnabled]: on });
  } else {
    mirrorSet(KEYS.forumOverrideEnabled, on);
  }
}

export function applySansFont(preset, shouldPersist = true) {
  const key = Object.prototype.hasOwnProperty.call(FONT_PRESETS.sans, preset) ? preset : 'default';
  state.sansFont = key;
  document.documentElement.style.setProperty('--sans', FONT_PRESETS.sans[key]);
  const sel = $('#sans-font-select');
  if (sel && sel.value !== key) sel.value = key;
  window.__invalidateNotepadMetricsCache?.();
  requestAnimationFrame(() => { window.__renderPreview?.(false); window.__renderHybridPreview?.(true, false); window.__refreshNotepadCaret?.(false); window.__refreshLatexCaret?.(false); });
  if (shouldPersist || preset === 'jetbrains') {
    persist(KEYS.sansFont, key);
    if (shouldPersist) postToFloatingHost({ type: 'latex-panel-fonts', sansFont: state.sansFont, monoFont: state.monoFont, persist: true });
  } else {
    mirrorSet(KEYS.sansFont, key);
  }
}

export function applyMonoFont(preset, shouldPersist = true) {
  const normalized = (preset === 'jetbrains' || preset === 'consolas') ? 'default' : preset;
  const key = Object.prototype.hasOwnProperty.call(FONT_PRESETS.mono, normalized) ? normalized : 'default';
  state.monoFont = key;
  document.documentElement.style.setProperty('--mono', FONT_PRESETS.mono[key]);
  const sel = $('#mono-font-select');
  if (sel && sel.value !== key) sel.value = key;
  window.__invalidateNotepadMetricsCache?.();
  window.__syncHighlightFont?.('latex-input');
  window.__syncHighlightFont?.('notepad-input');
  requestAnimationFrame(() => { window.__refreshNotepadCaret?.(false); window.__refreshLatexCaret?.(false); });
  if (shouldPersist || preset === 'jetbrains' || preset === 'consolas') {
    persist(KEYS.monoFont, key);
    if (shouldPersist) postToFloatingHost({ type: 'latex-panel-fonts', sansFont: state.sansFont, monoFont: state.monoFont, persist: true });
  } else {
    mirrorSet(KEYS.monoFont, key);
  }
}

export function applyWindowPreset(preset, shouldPersist = true, triggerResize = true) {
  const key = Object.prototype.hasOwnProperty.call(WINDOW_PRESETS, preset) ? preset : 'default';
  state.windowPreset = key;
  const sel = $('#window-size-select');
  if (sel && sel.value !== key) sel.value = key;
  const spec = WINDOW_PRESETS[key];
  if (triggerResize && spec) {
    if (window.mathglassDesktop?.setWindowSize) try { window.mathglassDesktop.setWindowSize(spec); } catch { }
    else if (window.parent !== window) try { window.parent.postMessage({ type: 'latex-panel-set-window-size', ...spec }, '*'); } catch { }
  }
  if (shouldPersist) persist(KEYS.windowPreset, key);
  else mirrorSet(KEYS.windowPreset, key);
}

function syncToggleButtonSet(sels, on, settingLabel, tipOn, tipOff) {
  for (const sel of sels) {
    const el = $(sel);
    if (!el) continue;
    el.classList.toggle('active', on);
    el.setAttribute('aria-pressed', String(on));
    if (el.id.endsWith('-toggle') && settingLabel) el.textContent = on ? settingLabel[0] : settingLabel[1];
    else el.title = on ? tipOn : tipOff;
  }
}

export function applyAutoBraces(_enabled, shouldPersist = true) {
  state.autoBracesEnabled = true;
  if (shouldPersist) persist(KEYS.autoBraces, true); else mirrorSet(KEYS.autoBraces, true);
}

export function applyPreviewFollow(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.previewFollowEnabled = on;
  if (on) { state.userScrolled = false; state.notepadUserScrolled = false; }
  syncToggleButtonSet(['#follow-led-btn', '#notepad-follow-led-btn'], on,
    null,
    'Παρακολούθηση Προεπισκόπησης: ΑΚΟΛΟΥΘΗΣΗ (Alt+5)', 'Παρακολούθηση Προεπισκόπησης: ΣΤΑΘΕΡΗ (Alt+5)');
  if (on && shouldPersist) {
    window.__renderPreview?.(true, true);
    window.__renderHybridPreview?.(false, true, true);
  }
  if (shouldPersist) persist(KEYS.previewFollow, on); else mirrorSet(KEYS.previewFollow, on);
}

export function applyPreviewCaret(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.previewCaretEnabled = on;
  syncToggleButtonSet(['#preview-caret-btn', '#notepad-preview-caret-btn', '#preview-caret-toggle'], on,
    ['Κέρσορας Προεπισκόπησης: ΕΜΦΑΝΗΣ', 'Κέρσορας Προεπισκόπησης: ΚΡΥΦΟΣ'],
    'Κέρσορας Προεπισκόπησης: ΕΜΦΑΝΗΣ (Alt+9)', 'Κέρσορας Προεπισκόπησης: ΚΡΥΦΟΣ (Alt+9)');
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  if (shouldPersist) persist(KEYS.previewCaret, on); else mirrorSet(KEYS.previewCaret, on);
}

export function applySlotHints(_enabled, shouldPersist = false) {
  state.slotHintsEnabled = true;
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  if (shouldPersist) persist(KEYS.slotHints, true);
  else mirrorSet(KEYS.slotHints, true);
}

export function applyUpdaterEnabled(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.updaterEnabled = on;
  const btn = $('#updater-enabled-toggle');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Αυτόματες Ενημερώσεις: ΕΝΕΡΓΕΣ' : 'Αυτόματες Ενημερώσεις: ΑΝΕΝΕΡΓΕΣ';
  }
  (shouldPersist ? persist : mirrorSet)(KEYS.updaterEnabled, on);
}

export function applyAiFeatureEnabled(enabled, shouldPersist = true) {
  const supported = isAiOcrSupported();
  const on = supported && enabled === true;
  state.aiFeatureEnabled = on;
  document.documentElement.setAttribute('data-ai-enabled', on ? 'true' : 'false');
  const toggleBtn = $('#ai-feature-toggle');
  if (toggleBtn) {
    toggleBtn.classList.toggle('active', on);
    toggleBtn.setAttribute('aria-pressed', String(on));
    toggleBtn.textContent = on ? 'Βοηθός AI (LaTeX & Επίλυση): ΕΝΕΡΓΟΣ' : 'Βοηθός AI (LaTeX & Επίλυση): ΚΡΥΦΟΣ';
  }
  for (const sel of ['#editor-ai-btn', '#notepad-ai-btn']) {
    const panelBtn = $(sel);
    if (panelBtn) {
      panelBtn.hidden = !on;
      panelBtn.classList.toggle('hidden', !on);
    }
  }
  if (!on) {
    const aiModal = $('#ai-modal');
    if (aiModal?.classList.contains('active')) aiModal.classList.remove('active');
  }
  if (supported) (shouldPersist ? persist : mirrorSet)(KEYS.aiFeatureEnabled, on);
}

export function applyOcrFeatureEnabled(enabled, shouldPersist = true) {
  const supported = isAiOcrSupported();
  const on = supported && enabled === true;
  state.ocrFeatureEnabled = on;
  document.documentElement.setAttribute('data-ocr-enabled', on ? 'true' : 'false');
  const toggleBtn = $('#ocr-feature-toggle');
  if (toggleBtn) {
    toggleBtn.classList.toggle('active', on);
    toggleBtn.setAttribute('aria-pressed', String(on));
    toggleBtn.textContent = on ? 'Σάρωση OCR (Εικόνα → LaTeX): ΕΝΕΡΓΗ' : 'Σάρωση OCR (Εικόνα → LaTeX): ΚΡΥΦΗ';
  }
  for (const sel of ['#editor-ocr-btn', '#notepad-ocr-btn']) {
    const panelBtn = $(sel);
    if (panelBtn) {
      panelBtn.hidden = !on;
      panelBtn.classList.toggle('hidden', !on);
    }
  }
  if (!on) {
    const ocrModal = $('#ocr-modal');
    if (ocrModal?.classList.contains('active')) ocrModal.classList.remove('active');
  }
  if (supported) (shouldPersist ? persist : mirrorSet)(KEYS.ocrFeatureEnabled, on);
}

export function applyVisuals() {
  try {
    document.documentElement.style.setProperty('--toolbar-scale', state.toolbarScale);
    document.documentElement.style.setProperty('--header-btn-scale', state.headerBtnScale);
    document.documentElement.style.setProperty('--preview-ctrl-scale', state.headerBtnScale);
    if (window.parent !== window) try { window.parent.postMessage({ type: 'latex-panel-header-btn-scale', scale: state.headerBtnScale }, '*'); } catch { }
    if (state.ta) { state.ta.style.fontSize = (16 * state.editorScale) + 'px'; window.__syncHighlightFont?.('latex-input'); }
    const npTa = $('#notepad-input'), npPv = $('#notepad-preview');
    if (npTa) { npTa.style.fontSize = (16 * state.editorScale).toFixed(2) + 'px'; window.__syncHighlightFont?.('notepad-input'); }
    if (npPv) npPv.style.fontSize = (16 * state.previewScale).toFixed(2) + 'px';
    if (state.preview) state.preview.style.fontSize = state.previewScale + 'em';
    for (const [id, auto] of [
      ['toolbar-auto-badge', state.toolbarScaleAuto], ['header-btn-auto-badge', state.headerBtnScaleAuto],
      ['text-size-auto-badge', state.editorScaleAuto], ['preview-size-auto-badge', state.previewScaleAuto],
    ]) { const b = $(`#${id}`); if (b) { b.classList.toggle('active', auto); b.setAttribute('aria-pressed', String(auto)); } }
    for (const [sel, val] of [
      ['#toolbar-size-label', state.toolbarScale], ['#header-btn-size-label', state.headerBtnScale],
      ['#text-size-label', state.editorScale], ['#preview-size-label', state.previewScale],
    ]) { const el = $(sel); if (el) el.value = Math.round(val * 100); }
    window.__invalidateNotepadMetricsCache?.();
    window.__refreshNotepadCaret?.();
    window.__refreshLatexCaret?.();
    window.__repositionActivePopups?.();
    syncDesktopVisualState();
  } catch { }
}

export function setSize(kind, value, isAuto) {
  const k = kind === 'notepad' ? 'editor' : (kind === 'notepadPreview' ? 'preview' : kind);
  const L = LIMITS[k], prop = SCALE_PROP[k];
  if (!L || !prop) return;
  const v = clamp(value, L.min, L.max);
  const unchanged = Math.abs(state[prop] - v) < 1e-4 && state[`${prop}Auto`] === isAuto;
  state[prop] = v;
  state[`${prop}Auto`] = isAuto;
  const mirrorKey = k === 'editor' ? 'notepad' : (k === 'preview' ? 'notepadPreview' : null);
  if (mirrorKey) {
    state[`${mirrorKey}Scale`] = v;
    state[`${mirrorKey}ScaleAuto`] = isAuto;
    persist(SCALE_KEY[mirrorKey].auto, isAuto);
    if (!isAuto) persist(SCALE_KEY[mirrorKey].scale, v);
  }
  if (!unchanged) {
    applyVisuals();
    if (k === 'preview') window.__syncPreviewCursor?.();
  }
  persist(SCALE_KEY[k].auto, isAuto);
  if (!isAuto) persist(SCALE_KEY[k].scale, v);
}
