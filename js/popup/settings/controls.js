import { KEYS, LIMITS, DEFAULTS, normalizeDatasetKey } from '../../core/constants.js';
import { $, on, clamp, isAiOcrSupported, isWebAppMode } from '../../core/dom.js';
import { get, mirrorGet, onChanged } from '../../core/storage.js';
import { computeAutoScale } from '../../core/scale.js';
import { state, SCALE_PROP, persist, openDonatePage, loadScalesFromSnapshot } from './state.js';
import {
  isInlineMode,
  isThemeLocked, syncThemeLockUi, applyTheme, snapTransparency, applyTransparency, snapBlurLevel, applyBlurLevel, applyBlur,
  applyToolbarHidden, applyNotepadToolbarHidden, applyPreviewHidden, applyActionsHidden, applySettingsCollapsed,
  applyPreviewEdit, applyPreviewClickCursorLock, applyNotepadLayout,
  applyMathEngine, applyBusyTexFallbackEngine, applyForumOverrideEnabled, applyExportScale, applySansFont, applyMonoFont, applyWindowPreset, applyAutoBraces,
  applyPreviewFollow, applyPreviewCaret, applySlotHints,
  applyUpdaterEnabled, applyAiFeatureEnabled, applyOcrFeatureEnabled, setSize,
} from './visuals.js';
import {
  MOBILE_KBD_LAYERS,
  applyMobileKeyboardPrefs,
  setMobileKeyboardEnabled,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
} from '../editor/mobile-keyboard/index.js';
import { resetAllDefaults } from './defaults.js';
import {
  exportSettingsJsonFile,
  parseAndValidateSettingsPayload,
  applyImportedSettings,
} from './transfer.js';

/**
 * Loads all user preferences from chrome/local storage into reactive state and applies UI effects.
 * @returns {Promise<void>}
 */
export async function load() {
  try {
    const r = await get(Object.values(KEYS));
    state.alignLeft = r[KEYS.alignLeft] ?? mirrorGet(KEYS.alignLeft, 'bool') ?? DEFAULTS.alignLeft;
    const savedDataset = r[KEYS.dataset] ?? mirrorGet(KEYS.dataset);
    state.dataset = normalizeDatasetKey(savedDataset ?? DEFAULTS.dataset);
    const dsSel = $('#toolbar-dataset-select');
    if (dsSel) dsSel.value = state.dataset;
    if (savedDataset !== undefined && (r[KEYS.dataset] === undefined || mirrorGet(KEYS.dataset) !== state.dataset)) {
      persist(KEYS.dataset, state.dataset);
    }
    const isMobileApp = document.documentElement.getAttribute('data-mobile') === 'true';
    const inlineMode = isInlineMode();
    const webAppMode = isWebAppMode();
    let initialEngine = r[KEYS.mathEngine] ?? mirrorGet(KEYS.mathEngine);
    let initialBusyTexFallback = r[KEYS.busytexFallbackEngine] ?? mirrorGet(KEYS.busytexFallbackEngine);
    let initialForumOverride = r[KEYS.forumOverrideEnabled] ?? mirrorGet(KEYS.forumOverrideEnabled, 'bool');
    if (!inlineMode && typeof window !== 'undefined') {
      try {
        if (window.mathglassDesktop?.getSharedPrefs) {
          const shared = await window.mathglassDesktop.getSharedPrefs([KEYS.mathEngine, KEYS.busytexFallbackEngine, KEYS.forumOverrideEnabled]);
          if (shared && typeof shared[KEYS.mathEngine] === 'string') {
            initialEngine = shared[KEYS.mathEngine];
          } else if (initialEngine) {
            window.mathglassDesktop.syncSharedPrefs?.({ [KEYS.mathEngine]: initialEngine });
          }
          if (shared && typeof shared[KEYS.busytexFallbackEngine] === 'string') {
            initialBusyTexFallback = shared[KEYS.busytexFallbackEngine];
          } else if (initialBusyTexFallback) {
            window.mathglassDesktop.syncSharedPrefs?.({ [KEYS.busytexFallbackEngine]: initialBusyTexFallback });
          }
          if (shared && typeof shared[KEYS.forumOverrideEnabled] === 'boolean') {
            initialForumOverride = shared[KEYS.forumOverrideEnabled];
          } else if (typeof initialForumOverride === 'boolean') {
            window.mathglassDesktop.syncSharedPrefs?.({ [KEYS.forumOverrideEnabled]: initialForumOverride });
          }
        } else if (window.MathGlassAndroid?.inlineStorageGet) {
          const rawShared = window.MathGlassAndroid.inlineStorageGet(JSON.stringify([KEYS.mathEngine, KEYS.busytexFallbackEngine, KEYS.forumOverrideEnabled]));
          const shared = JSON.parse(rawShared || '{}');
          if (shared && typeof shared[KEYS.mathEngine] === 'string') {
            initialEngine = shared[KEYS.mathEngine];
          } else if (initialEngine) {
            window.MathGlassAndroid.inlineStorageSet?.(JSON.stringify({ [KEYS.mathEngine]: initialEngine }));
          }
          if (shared && typeof shared[KEYS.busytexFallbackEngine] === 'string') {
            initialBusyTexFallback = shared[KEYS.busytexFallbackEngine];
          } else if (initialBusyTexFallback) {
            window.MathGlassAndroid.inlineStorageSet?.(JSON.stringify({ [KEYS.busytexFallbackEngine]: initialBusyTexFallback }));
          }
          if (shared && typeof shared[KEYS.forumOverrideEnabled] === 'boolean') {
            initialForumOverride = shared[KEYS.forumOverrideEnabled];
          } else if (typeof initialForumOverride === 'boolean') {
            window.MathGlassAndroid.inlineStorageSet?.(JSON.stringify({ [KEYS.forumOverrideEnabled]: initialForumOverride }));
          }
        }
      } catch { }
    }
    applyBusyTexFallbackEngine(initialBusyTexFallback ?? DEFAULTS.busytexFallbackEngine, false);
    applyMathEngine(initialEngine ?? DEFAULTS.mathEngine, false);
    applyForumOverrideEnabled(initialForumOverride ?? DEFAULTS.forumOverrideEnabled, false);
    const savedExportScale = r[KEYS.exportScale] ?? mirrorGet(KEYS.exportScale, 'num');
    applyExportScale(typeof savedExportScale === 'number' ? savedExportScale : DEFAULTS.exportScale, false);
    state.firstRun = r[KEYS.firstRun] ?? mirrorGet(KEYS.firstRun, 'bool') ?? DEFAULTS.firstRun;
    state.recent = Array.isArray(r[KEYS.recent]) ? r[KEYS.recent] : (mirrorGet(KEYS.recent, 'json') || []);
    const rawEqHist = r[KEYS.equationHistory] ?? mirrorGet(KEYS.equationHistory, 'json');
    state.equationHistory = Array.isArray(rawEqHist) ? rawEqHist.filter(x => typeof x === 'string' && x.trim()) : [];
    const rawEqFavs = r[KEYS.favoriteEquations] ?? mirrorGet(KEYS.favoriteEquations, 'json');
    state.favoriteEquations = Array.isArray(rawEqFavs) ? rawEqFavs.filter(x => typeof x === 'string' && x.trim()) : [];
    const initialTheme = inlineMode
      ? (r[KEYS.inlineTheme] ?? mirrorGet(KEYS.inlineTheme) ?? DEFAULTS.inlineTheme)
      : (r[KEYS.theme] ?? mirrorGet(KEYS.theme) ?? DEFAULTS.theme);
    if (!inlineMode) {
      state.manualTheme = initialTheme === 'light' ? 'light' : 'dark';
    }
    applyTheme(initialTheme, false);
    applyTransparency((isMobileApp || inlineMode || webAppMode) ? 0 : (r[KEYS.transparency] ?? mirrorGet(KEYS.transparency, 'num') ?? DEFAULTS.transparency), false);
    applyBlurLevel((isMobileApp || inlineMode || webAppMode) ? 0 : (r[KEYS.blurLevel] ?? mirrorGet(KEYS.blurLevel, 'num') ?? DEFAULTS.blurLevel), false);
    applyBlur((isMobileApp || inlineMode || webAppMode) ? false : (r[KEYS.blurEnabled] ?? mirrorGet(KEYS.blurEnabled, 'bool') ?? DEFAULTS.blurEnabled), false);
    applyToolbarHidden(r[KEYS.toolbarHidden] ?? mirrorGet(KEYS.toolbarHidden, 'bool') ?? DEFAULTS.toolbarHidden, false);
    applyNotepadToolbarHidden(r[KEYS.notepadToolbarHidden] ?? mirrorGet(KEYS.notepadToolbarHidden, 'bool') ?? DEFAULTS.notepadToolbarHidden, false);
    applyPreviewHidden(r[KEYS.previewHidden] ?? mirrorGet(KEYS.previewHidden, 'bool') ?? DEFAULTS.previewHidden, false);
    applyActionsHidden(r[KEYS.actionsHidden] ?? mirrorGet(KEYS.actionsHidden, 'bool') ?? DEFAULTS.actionsHidden, false);
    applySettingsCollapsed(r[KEYS.settingsCollapsed] ?? mirrorGet(KEYS.settingsCollapsed, 'bool') ?? DEFAULTS.settingsCollapsed, false);
    applyPreviewEdit(false, false);
    applyPreviewClickCursorLock();
    applyNotepadLayout(r[KEYS.previewLayout] ?? r[KEYS.notepadLayout] ?? mirrorGet(KEYS.previewLayout) ?? mirrorGet(KEYS.notepadLayout) ?? DEFAULTS.previewLayout, false);
    applySansFont(r[KEYS.sansFont] ?? mirrorGet(KEYS.sansFont) ?? DEFAULTS.sansFont, false);
    applyMonoFont(r[KEYS.monoFont] ?? mirrorGet(KEYS.monoFont) ?? DEFAULTS.monoFont, false);
    applyWindowPreset(r[KEYS.windowPreset] ?? mirrorGet(KEYS.windowPreset) ?? DEFAULTS.windowPreset, false, false);
    applyAutoBraces(true, false);
    applyPreviewFollow(r[KEYS.previewFollow] ?? mirrorGet(KEYS.previewFollow, 'bool') ?? DEFAULTS.previewFollow, false);
    applyPreviewCaret(r[KEYS.previewCaret] ?? mirrorGet(KEYS.previewCaret, 'bool') ?? DEFAULTS.previewCaret, false);
    applySlotHints(true, false);
    applyUpdaterEnabled(r[KEYS.updaterEnabled] ?? mirrorGet(KEYS.updaterEnabled, 'bool') ?? DEFAULTS.updaterEnabled, false);
    if (isAiOcrSupported()) {
      applyAiFeatureEnabled(r[KEYS.aiFeatureEnabled] ?? mirrorGet(KEYS.aiFeatureEnabled, 'bool') ?? DEFAULTS.aiFeatureEnabled, false);
      applyOcrFeatureEnabled(r[KEYS.ocrFeatureEnabled] ?? mirrorGet(KEYS.ocrFeatureEnabled, 'bool') ?? DEFAULTS.ocrFeatureEnabled, false);
    } else {
      applyAiFeatureEnabled(false, false);
      applyOcrFeatureEnabled(false, false);
    }

    loadScalesFromSnapshot(r, (kind, val, auto) => {
      const prop = SCALE_PROP[kind];
      state[prop] = val;
      state[`${prop}Auto`] = auto;
    });

    const kbdEn = r[KEYS.mobileKbdEnabled] ?? mirrorGet(KEYS.mobileKbdEnabled, 'bool');
    state.mobileKbdEnabled = kbdEn === undefined ? DEFAULTS.mobileKbdEnabled : Boolean(kbdEn);
    const kbdH = r[KEYS.mobileKbdHeight] ?? mirrorGet(KEYS.mobileKbdHeight, 'num');
    state.mobileKbdHeight = typeof kbdH === 'number'
      ? clamp(Math.round(kbdH), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max)
      : DEFAULTS.mobileKbdHeight;
    const kbdScale = r[KEYS.mobileKbdKeyScale] ?? mirrorGet(KEYS.mobileKbdKeyScale, 'num');
    state.mobileKbdKeyScale = typeof kbdScale === 'number'
      ? clamp(kbdScale, LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max)
      : DEFAULTS.mobileKbdKeyScale;
    const kbdLayer = r[KEYS.mobileKbdLayer] ?? mirrorGet(KEYS.mobileKbdLayer);
    state.mobileKbdLayer = MOBILE_KBD_LAYERS.includes(kbdLayer) ? kbdLayer : DEFAULTS.mobileKbdLayer;
    const kbdHaptic = r[KEYS.mobileKbdHaptic] ?? mirrorGet(KEYS.mobileKbdHaptic, 'bool');
    state.mobileKbdHaptic = kbdHaptic === undefined ? DEFAULTS.mobileKbdHaptic : Boolean(kbdHaptic);
    applyMobileKeyboardPrefs();
  } catch (e) {
    console.warn('[settings.load] Failed:', e);
  }
}

/**
 * Binds all Settings panel controls, scale steppers, theme/transparency controls, updater controls, and storage listeners.
 * @param {AbortController} ac
 * @returns {void}
 */
export function bindControls(ac) {
  const sig = ac.signal;
  const step = (kind, dir) => setSize(kind, state[SCALE_PROP[kind]] + dir * LIMITS[kind].step, false);

  for (const [sel, kind, dir] of [
    ['#toolbar-size-down', 'toolbar', -1], ['#toolbar-size-up', 'toolbar', 1],
    ['#header-btn-size-down', 'headerBtn', -1], ['#header-btn-size-up', 'headerBtn', 1],
    ['#text-size-down', 'editor', -1], ['#text-size-up', 'editor', 1],
    ['#preview-size-down', 'preview', -1], ['#preview-size-up', 'preview', 1],
  ]) on($(sel), 'click', () => step(kind, dir), false, sig);

  for (const [sel, kind] of [
    ['#toolbar-size-label', 'toolbar'],
    ['#header-btn-size-label', 'headerBtn'],
    ['#text-size-label', 'editor'],
    ['#preview-size-label', 'preview'],
  ]) {
    const i = $(sel);
    if (!i) continue;
    on(i, 'change', () => { const v = parseInt(i.value, 10); if (!Number.isNaN(v)) setSize(kind, v / 100, false); }, false, sig);
    on(i, 'keydown', e => { if (e.key === 'Enter') i.blur(); }, false, sig);
  }

  for (const [sel, kind] of [
    ['#toolbar-auto-badge', 'toolbar'],
    ['#header-btn-auto-badge', 'headerBtn'],
    ['#text-size-auto-badge', 'editor'],
    ['#preview-size-auto-badge', 'preview'],
  ]) {
    on($(sel), 'click', () => {
      const prop = SCALE_PROP[kind];
      setSize(kind, state[`${prop}Auto`] ? state[prop] : computeAutoScale(kind), !state[`${prop}Auto`]);
    }, false, sig);
  }

  on($('#theme-toggle'), 'click', () => {
    if (isThemeLocked()) return;
    applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light', true);
  }, false, sig);
  on($('#blur-toggle'), 'click', () => {
    const next = document.documentElement.getAttribute('data-blur') === 'false';
    const hasCustomWallpaper = document.documentElement.getAttribute('data-custom-wallpaper') === 'true';
    if (next && !hasCustomWallpaper && parseInt($('#transparency-slider')?.value || '0', 10) === 0) applyTransparency(40, true);
    if (next && Number(state.blurLevel) === 0) applyBlurLevel(DEFAULTS.blurLevel, true);
    applyBlur(next, true);
  }, false, sig);

  const blS = $('#blur-level-slider');
  if (blS) {
    const releaseBlurDrag = () => {
      if (!document.documentElement.hasAttribute('data-blur-dragging')) return;
      document.documentElement.removeAttribute('data-blur-dragging');
      window.__onBlurChangedForWallpaper?.();
    };
    const startBlurDrag = () => {
      document.documentElement.setAttribute('data-blur-dragging', 'true');
      for (const ev of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
        window.addEventListener(ev, releaseBlurDrag, { once: true, capture: true });
      }
    };
    on(blS, 'pointerdown', startBlurDrag, false, sig);
    on(blS, 'mousedown', startBlurDrag, false, sig);
    on(blS, 'input', () => {
      const sn = snapBlurLevel(blS.value);
      blS.value = String(sn);
      if (sn > 0 && document.documentElement.getAttribute('data-blur') === 'false') {
        applyBlur(true, false);
      }
      applyBlurLevel(sn, false);
    }, false, sig);
    on(blS, 'change', () => {
      releaseBlurDrag();
      const sn = snapBlurLevel(blS.value);
      blS.value = String(sn);
      if (sn > 0 && document.documentElement.getAttribute('data-blur') === 'false') {
        applyBlur(true, true);
      }
      applyBlurLevel(sn, true);
    }, false, sig);
    on(blS, 'keydown', e => {
      releaseBlurDrag();
      if (parseInt(blS.value || '0', 10) === LIMITS.blurLevel.magnet) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); applyBlurLevel(LIMITS.blurLevel.magnet + 3, true); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); applyBlurLevel(LIMITS.blurLevel.magnet - 3, true); }
      }
    }, false, sig);
    sig.addEventListener('abort', releaseBlurDrag, { once: true });
  }

  const trT = $('#transparency-toggle'), trS = $('#transparency-slider');
  if (trT && trS) {
    const releaseDrag = () => {
      if (!state.transparencyDragActive) return;
      state.transparencyDragActive = false;
      syncThemeLockUi(isThemeLocked(), false);
    };
    const startDrag = () => {
      state.transparencyDragActive = true;
      for (const ev of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
        window.addEventListener(ev, releaseDrag, { once: true, capture: true });
      }
    };
    on(trT, 'click', () => {
      state.transparencyDragActive = false;
      applyTransparency(parseInt(trS.value || '0', 10) > 0 ? 0 : DEFAULTS.transparency, true);
    }, false, sig);
    on(trS, 'pointerdown', startDrag, false, sig);
    on(trS, 'mousedown', startDrag, false, sig);
    on(trS, 'input', () => { const sn = snapTransparency(trS.value); trS.value = String(sn); applyTransparency(sn, false); }, false, sig);
    on(trS, 'change', () => {
      state.transparencyDragActive = false;
      const sn = snapTransparency(trS.value);
      trS.value = String(sn);
      applyTransparency(sn, true);
    }, false, sig);
    on(trS, 'keydown', e => {
      state.transparencyDragActive = false;
      if (parseInt(trS.value || '0', 10) === 90) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); applyTransparency(100, true); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); applyTransparency(85, true); }
      }
    }, false, sig);
    sig.addEventListener('abort', releaseDrag, { once: true });
  }

  on($('#toolbar-toggle'), 'click', () => applyToolbarHidden(!$('#toolbars-container')?.classList.contains('hidden'), true), false, sig);
  on($('#actions-toggle'), 'click', () => applyActionsHidden(!$('footer')?.classList.contains('hidden'), true), false, sig);
  on($('#notepad-toolbar-toggle-btn'), 'click', () => applyNotepadToolbarHidden(!$('#phpbb-toolbar')?.classList.contains('hidden'), true), false, sig);
  on($('#preview-toggle'), 'click', () => applyPreviewHidden(!$('.preview-outer')?.classList.contains('hidden'), true), false, sig);
  on($('#sans-font-select'), 'change', e => applySansFont(e.target.value, true), false, sig);
  on($('#mono-font-select'), 'change', e => applyMonoFont(e.target.value, true), false, sig);
  on($('#window-size-select'), 'change', e => applyWindowPreset(e.target.value, true, true), false, sig);
  for (const [sel, eng] of [['#math-engine-latex', 'latex'], ['#math-engine-classic', 'classic'], ['#math-engine-katex', 'katex'], ['#math-engine-cm', 'cm'], ['#math-engine-busytex', 'busytex']]) {
    const el = $(sel);
    if (!el) continue;
    on(el, 'click', e => {
      e.stopPropagation();
      applyMathEngine(eng, true);
    }, false, sig);
  }
  on($('#busytex-fallback-select'), 'change', e => {
    e.stopPropagation();
    applyBusyTexFallbackEngine(e.target.value, true);
  }, false, sig);
  on($('#forum-override-toggle'), 'click', e => {
    e.stopPropagation();
    applyForumOverrideEnabled(!state.forumOverrideEnabled, true);
  }, false, sig);

  for (const [sels, getCur, fn] of [
    [['#follow-led-btn', '#notepad-follow-led-btn'], () => state.previewFollowEnabled, applyPreviewFollow],
    [['#preview-caret-toggle'], () => state.previewCaretEnabled, applyPreviewCaret],
  ]) {
    for (const sel of sels) {
      const el = $(sel); if (!el) continue;
      on(el, 'mousedown', e => e.preventDefault(), false, sig);
      on(el, 'click', e => { e.stopPropagation(); fn(!getCur(), true); window.__focusActiveEditor?.(); }, false, sig);
    }
  }

  on($('#updater-enabled-toggle'), 'click', e => {
    e.stopPropagation();
    applyUpdaterEnabled(!state.updaterEnabled, true);
  }, false, sig);
  on($('#updater-check-now-btn'), 'click', e => {
    e.stopPropagation();
    window.__checkForUpdatesNow?.();
  }, false, sig);

  if (isAiOcrSupported()) {
    on($('#ai-feature-toggle'), 'click', e => {
      e.stopPropagation();
      applyAiFeatureEnabled(!state.aiFeatureEnabled, true);
    }, false, sig);
    on($('#ocr-feature-toggle'), 'click', e => {
      e.stopPropagation();
      applyOcrFeatureEnabled(!state.ocrFeatureEnabled, true);
    }, false, sig);

    const infoBtn = $('#ai-ocr-info-btn');
    const infoPanel = $('#ai-ocr-info-panel');
    const moreBtn = $('#ai-ocr-more-btn');
    const moreDetails = $('#ai-ocr-more-details');
    if (infoBtn && infoPanel) {
      on(infoBtn, 'click', e => {
        e.stopPropagation();
        const willOpen = infoPanel.hidden;
        infoPanel.hidden = !willOpen;
        infoBtn.classList.toggle('active', willOpen);
        infoBtn.setAttribute('aria-expanded', String(willOpen));
        if (willOpen) {
          try { infoPanel.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { }
        }
      }, false, sig);
    }
    if (moreBtn && moreDetails) {
      on(moreBtn, 'click', e => {
        e.stopPropagation();
        const willExpand = moreDetails.hidden;
        moreDetails.hidden = !willExpand;
        moreBtn.setAttribute('aria-expanded', String(willExpand));
        moreBtn.textContent = willExpand ? 'Λιγότερα ▴' : 'Δείτε πιο αναλυτικά ▾';
        if (willExpand) {
          try { moreDetails.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { }
        }
      }, false, sig);
    }
    if (infoPanel) {
      infoPanel.querySelectorAll('a.settings-info-link').forEach(link => {
        on(link, 'click', e => {
          const rawHref = link.getAttribute('href') || '';
          if (window.mathglassDesktop?.openExternal && /^https?:\/\//i.test(rawHref) && link.href) {
            e.preventDefault();
            window.mathglassDesktop.openExternal(link.href);
          }
        }, false, sig);
      });
    }
  }

  if ($('#mobile-kbd-settings')) {
    on($('#mobile-kbd-enabled-toggle'), 'click', e => {
      e.stopPropagation();
      setMobileKeyboardEnabled(state.mobileKbdEnabled === false, true);
    }, false, sig);
    on($('#mobile-kbd-haptic-toggle'), 'click', e => {
      e.stopPropagation();
      setMobileKeyboardHaptic(state.mobileKbdHaptic === false, true);
    }, false, sig);
    on($('#mobile-kbd-size-down'), 'click', () => {
      setMobileKeyboardKeyScale((Number(state.mobileKbdKeyScale) || DEFAULTS.mobileKbdKeyScale) - LIMITS.mobileKbdKeyScale.step, true);
    }, false, sig);
    on($('#mobile-kbd-size-up'), 'click', () => {
      setMobileKeyboardKeyScale((Number(state.mobileKbdKeyScale) || DEFAULTS.mobileKbdKeyScale) + LIMITS.mobileKbdKeyScale.step, true);
    }, false, sig);
    const kbdSizeInput = $('#mobile-kbd-size-label');
    if (kbdSizeInput) {
      on(kbdSizeInput, 'change', () => {
        const v = parseInt(kbdSizeInput.value, 10);
        if (!Number.isNaN(v)) setMobileKeyboardKeyScale(v / 100, true);
      }, false, sig);
      on(kbdSizeInput, 'keydown', e => { if (e.key === 'Enter') kbdSizeInput.blur(); }, false, sig);
    }
    const kbdHeightSlider = $('#mobile-kbd-height-slider');
    if (kbdHeightSlider) {
      on(kbdHeightSlider, 'input', () => setMobileKeyboardHeight(Number(kbdHeightSlider.value), false), false, sig);
      on(kbdHeightSlider, 'change', () => setMobileKeyboardHeight(Number(kbdHeightSlider.value), true), false, sig);
    }
  }

  const unsub = onChanged(c => {
    const inlineMode = isInlineMode();
    if (inlineMode) {
      if (c[KEYS.inlineTheme]) {
        const nextTheme = c[KEYS.inlineTheme].newValue === 'light' ? 'light' : 'dark';
        state.manualTheme = nextTheme;
        applyTheme(nextTheme, false);
      }
    } else {
      if (c[KEYS.theme]) {
        const nextTheme = c[KEYS.theme].newValue === 'light' ? 'light' : 'dark';
        state.manualTheme = nextTheme;
        if (!isThemeLocked()) applyTheme(nextTheme, false);
      }
      if (!isWebAppMode() && !isMobileApp) {
        if (c[KEYS.transparency]) applyTransparency(c[KEYS.transparency].newValue, false);
        if (c[KEYS.blurLevel]) applyBlurLevel(c[KEYS.blurLevel].newValue, false);
        if (c[KEYS.blurEnabled]) applyBlur(c[KEYS.blurEnabled].newValue, false);
      }
    }
    if (c[KEYS.toolbarHidden]) applyToolbarHidden(c[KEYS.toolbarHidden].newValue, false);
    if (c[KEYS.notepadToolbarHidden]) applyNotepadToolbarHidden(c[KEYS.notepadToolbarHidden].newValue, false);
    if (c[KEYS.previewHidden]) applyPreviewHidden(c[KEYS.previewHidden].newValue, false);
    if (c[KEYS.actionsHidden]) applyActionsHidden(c[KEYS.actionsHidden].newValue, false);
    if (c[KEYS.settingsCollapsed]) applySettingsCollapsed(c[KEYS.settingsCollapsed].newValue, false);
    if (c[KEYS.previewLayout]) applyNotepadLayout(c[KEYS.previewLayout].newValue, false);
    if (c[KEYS.sansFont]) applySansFont(c[KEYS.sansFont].newValue, false);
    if (c[KEYS.monoFont]) applyMonoFont(c[KEYS.monoFont].newValue, false);
    if (!inlineMode && c[KEYS.windowPreset]) applyWindowPreset(c[KEYS.windowPreset].newValue, false, false);
    if (c[KEYS.previewFollow]) applyPreviewFollow(c[KEYS.previewFollow].newValue, false);
    if (c[KEYS.previewCaret]) applyPreviewCaret(c[KEYS.previewCaret].newValue, false);
    if (c[KEYS.updaterEnabled]) applyUpdaterEnabled(c[KEYS.updaterEnabled].newValue, false);
    if (isAiOcrSupported()) {
      if (c[KEYS.aiFeatureEnabled]) applyAiFeatureEnabled(c[KEYS.aiFeatureEnabled].newValue, false);
      if (c[KEYS.ocrFeatureEnabled]) applyOcrFeatureEnabled(c[KEYS.ocrFeatureEnabled].newValue, false);
    }
    if (c[KEYS.mobileKbdEnabled]) setMobileKeyboardEnabled(c[KEYS.mobileKbdEnabled].newValue, false);
    if (c[KEYS.mobileKbdHeight]) setMobileKeyboardHeight(c[KEYS.mobileKbdHeight].newValue, false);
    if (c[KEYS.mobileKbdKeyScale]) setMobileKeyboardKeyScale(c[KEYS.mobileKbdKeyScale].newValue, false);
    if (c[KEYS.mobileKbdLayer]) setMobileKeyboardLayer(c[KEYS.mobileKbdLayer].newValue, false);
    if (c[KEYS.mobileKbdHaptic]) setMobileKeyboardHaptic(c[KEYS.mobileKbdHaptic].newValue, false);
    if (c[KEYS.mathEngine]) applyMathEngine(c[KEYS.mathEngine].newValue, false);
    if (c[KEYS.busytexFallbackEngine]) applyBusyTexFallbackEngine(c[KEYS.busytexFallbackEngine].newValue, false);
    if (c[KEYS.forumOverrideEnabled]) applyForumOverrideEnabled(c[KEYS.forumOverrideEnabled].newValue, false);
    if (c[KEYS.exportScale]) applyExportScale(c[KEYS.exportScale].newValue, false);
    if (c[KEYS.dataset]) {
      const nextDataset = normalizeDatasetKey(c[KEYS.dataset].newValue ?? DEFAULTS.dataset);
      if (state.dataset !== nextDataset) {
        state.dataset = nextDataset;
        const dsSel = $('#toolbar-dataset-select');
        if (dsSel) dsSel.value = nextDataset;
        window.__rebuildToolbar?.();
      }
    }
    if (c[KEYS.equationHistory] && Array.isArray(c[KEYS.equationHistory].newValue)) state.equationHistory = c[KEYS.equationHistory].newValue;
    if (c[KEYS.favoriteEquations] && Array.isArray(c[KEYS.favoriteEquations].newValue)) state.favoriteEquations = c[KEYS.favoriteEquations].newValue;
  });
  sig.addEventListener('abort', unsub, { once: true });

  if (typeof window !== 'undefined') {
    if (window.mathglassDesktop?.onSharedPrefsChanged) {
      const unsubDesktop = window.mathglassDesktop.onSharedPrefsChanged(patch => {
        if (patch && typeof patch[KEYS.mathEngine] === 'string') {
          applyMathEngine(patch[KEYS.mathEngine], false);
        }
        if (patch && typeof patch[KEYS.busytexFallbackEngine] === 'string') {
          applyBusyTexFallbackEngine(patch[KEYS.busytexFallbackEngine], false);
        }
        if (patch && typeof patch[KEYS.forumOverrideEnabled] === 'boolean') {
          applyForumOverrideEnabled(patch[KEYS.forumOverrideEnabled], false);
        }
      });
      sig.addEventListener('abort', unsubDesktop, { once: true });
    }
    window.__mathglassOnSharedEngineChanged = nextEng => {
      if (typeof nextEng === 'string') applyMathEngine(nextEng, false);
    };
    window.__mathglassOnSharedBusytexFallbackChanged = nextFb => {
      if (typeof nextFb === 'string') applyBusyTexFallbackEngine(nextFb, false);
    };
    window.__mathglassOnSharedForumOverrideChanged = nextEnabled => {
      if (typeof nextEnabled === 'boolean') applyForumOverrideEnabled(nextEnabled, false);
    };
    sig.addEventListener('abort', () => {
      if (window.__mathglassOnSharedEngineChanged) delete window.__mathglassOnSharedEngineChanged;
      if (window.__mathglassOnSharedBusytexFallbackChanged) delete window.__mathglassOnSharedBusytexFallbackChanged;
      if (window.__mathglassOnSharedForumOverrideChanged) delete window.__mathglassOnSharedForumOverrideChanged;
    }, { once: true });
  }

  const al = $('#preview-inline-btn');
  const applyAlign = () => {
    if (state.previewWrap) state.previewWrap.classList.toggle('align-left', state.alignLeft);
    if (al) { al.classList.toggle('active', state.alignLeft); al.setAttribute('aria-pressed', String(state.alignLeft)); }
  };
  applyAlign();
  on(al, 'click', () => { state.alignLeft = !state.alignLeft; persist(KEYS.alignLeft, state.alignLeft); applyAlign(); window.__renderPreview?.(false); }, false, sig);

  for (const [sel, key] of [['#tex-toggle', KEYS.texWrap], ['#inline-toggle', KEYS.textstyle], ['#displaystyle-toggle', KEYS.displaystyle]]) {
    const c = $(sel); if (c) on(c, 'change', () => persist(key, c.checked), false, sig);
  }
  const sb = $('#settings-btn'), tg = $('#toggle-group');
  on(sb, 'click', () => {
    if (!tg || !sb) return;
    const nextCollapsed = !tg.classList.contains('hidden');
    applySettingsCollapsed(nextCollapsed, true);
    window.__reportNaturalSize?.(400);
  }, false, sig);

  const resetBtn = $('#reset-defaults-btn');
  if (resetBtn) {
    let resetConfirmTimer = null, resetDoneTimer = null;
    const clearResetBtnState = () => {
      clearTimeout(resetConfirmTimer); clearTimeout(resetDoneTimer);
      resetBtn.dataset.confirm = ''; resetBtn.classList.remove('confirming', 'done');
      resetBtn.textContent = 'Επαναφορά Προεπιλογών';
    };
    on(resetBtn, 'click', e => {
      e.stopPropagation();
      if (resetBtn.dataset.confirm !== '1') {
        clearTimeout(resetDoneTimer); resetBtn.classList.remove('done'); resetBtn.dataset.confirm = '1';
        resetBtn.classList.add('confirming'); resetBtn.textContent = 'Σίγουρα επαναφορά;';
        resetConfirmTimer = setTimeout(clearResetBtnState, 3500);
        return;
      }
      clearTimeout(resetConfirmTimer); clearTimeout(resetDoneTimer);
      resetBtn.dataset.confirm = ''; resetBtn.classList.remove('confirming');
      resetAllDefaults();
      resetBtn.classList.add('done'); resetBtn.textContent = 'Επαναφέρθηκαν ✓';
      resetDoneTimer = setTimeout(clearResetBtnState, 2000);
    }, false, sig);
  }
  let transferStatusTimer = null;
  const setTransferStatus = (msg, tone = 'ok') => {
    clearTimeout(transferStatusTimer);
    const el = $('#settings-transfer-status');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
    el.classList.remove('is-ok', 'is-warn', 'is-error');
    if (msg) {
      el.classList.add(tone === 'error' ? 'is-error' : (tone === 'warn' ? 'is-warn' : 'is-ok'));
      transferStatusTimer = setTimeout(() => {
        el.textContent = '';
        el.hidden = true;
        el.classList.remove('is-ok', 'is-warn', 'is-error');
      }, 4500);
    }
  };
  sig.addEventListener('abort', () => clearTimeout(transferStatusTimer), { once: true });

  on($('#settings-export-json-btn'), 'click', async e => {
    e.stopPropagation();
    try {
      await exportSettingsJsonFile();
      setTransferStatus('Εξήχθησαν οι ρυθμίσεις (.json) ✓', 'ok');
    } catch {
      setTransferStatus('Αποτυχία εξαγωγής ρυθμίσεων.', 'error');
    }
  }, false, sig);

  const importInput = $('#settings-import-file-input');
  on($('#settings-import-json-btn'), 'click', e => {
    e.stopPropagation();
    importInput?.click();
  }, false, sig);

  if (importInput) {
    on(importInput, 'change', async () => {
      const file = importInput.files?.[0];
      importInput.value = '';
      if (!file) return;
      try {
        const rawText = await file.text();
        const parsed = parseAndValidateSettingsPayload(rawText);
        if (!parsed.ok) {
          setTransferStatus(parsed.error, 'error');
          return;
        }
        const { appliedCount, warnings } = applyImportedSettings(parsed.settings);
        if (warnings.length > 0) {
          setTransferStatus(`Εφαρμόστηκαν (${appliedCount}) · ${warnings[0]}`, 'warn');
        } else {
          setTransferStatus(`Εισήχθησαν & εφαρμόστηκαν (${appliedCount}) ✓`, 'ok');
        }
      } catch {
        setTransferStatus('Αποτυχία ανάγνωσης του αρχείου JSON.', 'error');
      }
    }, false, sig);
  }

  on($('#settings-donate-copy'), 'click', e => { e.stopPropagation(); openDonatePage(); }, false, sig);
}
