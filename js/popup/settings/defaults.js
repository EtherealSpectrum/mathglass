import { KEYS, MSG, DEFAULTS } from '../../core/constants.js';
import { $, isWebAppMode } from '../../core/dom.js';
import { remove } from '../../core/storage.js';
import { computeAutoScale } from '../../core/scale.js';
import { state, SCALE_PROP, persist } from './state.js';
import {
  isInlineMode,
  applyTheme, applyTransparency, applyBlurLevel, applyBlur, applyToolbarHidden,
  applyNotepadToolbarHidden, applyPreviewHidden, applyActionsHidden, applySettingsCollapsed, applyPreviewEdit,
  applyPreviewClickCursorLock, applyNotepadLayout, applyMathEngine, applyBusyTexFallbackEngine, applyForumOverrideEnabled, applyExportScale, applySansFont,
  applyMonoFont, applyWindowPreset, applyAutoBraces, applyPreviewFollow,
  applyPreviewCaret, applySlotHints, applyUpdaterEnabled,
  applyAiFeatureEnabled, applyOcrFeatureEnabled, setSize,
} from './visuals.js';
import {
  closeMobileKeyboard,
  setMobileKeyboardEnabled,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
} from '../editor/mobile-keyboard/index.js';

/**
 * Resets all appearance, layout, font, scaling, and updater preferences to v3.5.0 defaults,
 * returning the application to Editor mode while preserving user text.
 * @returns {void}
 */
export function resetAllDefaults() {
  state.alignLeft = DEFAULTS.alignLeft;
  persist(KEYS.alignLeft, state.alignLeft);
  if (state.previewWrap) state.previewWrap.classList.toggle('align-left', state.alignLeft);
  const al = $('#preview-inline-btn');
  if (al) {
    al.classList.toggle('active', state.alignLeft);
    al.setAttribute('aria-pressed', String(state.alignLeft));
  }

  state.dataset = DEFAULTS.dataset;
  persist(KEYS.dataset, state.dataset);
  const ds = $('#toolbar-dataset-select');
  if (ds) ds.value = state.dataset;
  window.__rebuildToolbar?.();

  for (const k of [
    KEYS.previewHeight, KEYS.notepadHeight, KEYS.notepadWidth,
    KEYS.notepadBottomHeight, KEYS.geometry, KEYS.notepadAutoDollar, KEYS.inlineHeight,
  ]) remove(k);
  document.documentElement.style.removeProperty('--preview-height');
  document.documentElement.style.removeProperty('--preview-width');
  document.documentElement.style.removeProperty('--notepad-preview-width');
  document.documentElement.style.removeProperty('--notepad-bottom-height');
  const lhw = $('#latex-highlight-wrap');
  if (lhw) lhw.style.height = '';

  const inlineMode = isInlineMode();
  const isMobileApp = document.documentElement.getAttribute('data-mobile') === 'true';
  const webAppMode = isWebAppMode();
  const noTransparencyOrBlur = inlineMode || isMobileApp || webAppMode;
  window.__resetWallpaperDefaults?.();
  applyTransparency(noTransparencyOrBlur ? 0 : DEFAULTS.transparency, !noTransparencyOrBlur);
  applyBlurLevel(noTransparencyOrBlur ? 0 : DEFAULTS.blurLevel, !noTransparencyOrBlur);
  applyTheme(inlineMode ? DEFAULTS.inlineTheme : DEFAULTS.theme, true);
  applyBlur(noTransparencyOrBlur ? false : DEFAULTS.blurEnabled, !noTransparencyOrBlur);
  applyToolbarHidden(DEFAULTS.toolbarHidden, true);
  applyNotepadToolbarHidden(DEFAULTS.notepadToolbarHidden, true);
  applyPreviewHidden(DEFAULTS.previewHidden, true);
  applyActionsHidden(DEFAULTS.actionsHidden, true);
  applyPreviewEdit(false, true);
  applyPreviewClickCursorLock();
  applyNotepadLayout(DEFAULTS.previewLayout, true);
  applyBusyTexFallbackEngine(DEFAULTS.busytexFallbackEngine, true);
  applyMathEngine(DEFAULTS.mathEngine, true);
  applyForumOverrideEnabled(DEFAULTS.forumOverrideEnabled, true);
  applyExportScale(DEFAULTS.exportScale, true);
  applySansFont(DEFAULTS.sansFont, true);
  applyMonoFont(DEFAULTS.monoFont, true);
  applyAutoBraces(DEFAULTS.autoBraces, true);
  applyPreviewFollow(DEFAULTS.previewFollow, true);
  applyPreviewCaret(DEFAULTS.previewCaret, true);
  applySlotHints(DEFAULTS.slotHints, true);
  applyUpdaterEnabled(DEFAULTS.updaterEnabled, true);
  applyAiFeatureEnabled(DEFAULTS.aiFeatureEnabled, true);
  applyOcrFeatureEnabled(DEFAULTS.ocrFeatureEnabled, true);
  window.__resetAmbientMusicDefaults?.();
  setMobileKeyboardEnabled(DEFAULTS.mobileKbdEnabled, true);
  setMobileKeyboardHeight(DEFAULTS.mobileKbdHeight, true);
  setMobileKeyboardKeyScale(DEFAULTS.mobileKbdKeyScale, true);
  setMobileKeyboardLayer(DEFAULTS.mobileKbdLayer, true);
  setMobileKeyboardHaptic(DEFAULTS.mobileKbdHaptic, true);
  closeMobileKeyboard();

  if (document.documentElement.getAttribute('data-syntax') !== String(DEFAULTS.syntaxHighlight)) {
    $('#syntax-highlight-toggle')?.click();
  } else {
    persist(KEYS.syntaxHighlight, DEFAULTS.syntaxHighlight);
  }

  for (const [sel, key, defVal] of [
    ['#tex-toggle', KEYS.texWrap, DEFAULTS.texWrap],
    ['#inline-toggle', KEYS.textstyle, DEFAULTS.textstyle],
    ['#displaystyle-toggle', KEYS.displaystyle, DEFAULTS.displaystyle],
  ]) {
    const c = $(sel);
    if (c) c.checked = Boolean(defVal);
    persist(key, Boolean(defVal));
  }

  applySettingsCollapsed(DEFAULTS.settingsCollapsed, true);
  if (inlineMode && window.parent !== window) {
    try { window.parent.postMessage({ type: MSG.PANEL_ACTION, action: 'reset-inline-height' }, '*'); } catch { }
  }
  window.__reportNaturalSize?.(60);

  const scaleKinds = ['toolbar', 'preview', 'editor', 'headerBtn'];
  for (const k of scaleKinds) setSize(k, computeAutoScale(k), true);

  applyWindowPreset(DEFAULTS.windowPreset, !inlineMode, !inlineMode);
  setTimeout(() => {
    for (const k of scaleKinds) {
      if (state[`${SCALE_PROP[k]}Auto`]) setSize(k, computeAutoScale(k), true);
    }
  }, 160);

  window.__setNotepadOpen?.(false);
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  window.__refreshSyntaxHighlight?.();
  window.__refreshNotepadCaret?.();
  window.__refreshLatexCaret?.();
}
