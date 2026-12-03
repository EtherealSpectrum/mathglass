export {
  DONATE_URL,
  openDonatePage,
  state,
} from './state.js';

export {
  applyAdaptiveInk,
  isThemeLocked,
  syncThemeLockUi,
  applyTheme,
  snapTransparency,
  applyTransparency,
  applyBlur,
  applyToolbarHidden,
  applyNotepadToolbarHidden,
  applyPreviewHidden,
  applyActionsHidden,
  applySettingsCollapsed,
  syncNavIndicators,
  applyPreviewEdit,
  applyIntuitiveNav,
  applyPreviewClickCursorLock,
  applyNotepadLayout,
  applyMathEngine,
  applySansFont,
  applyMonoFont,
  applyWindowPreset,
  applyAutoBraces,
  applyPreviewFollow,
  applyPreviewCaret,
  applySlotHints,
  applyUpdaterEnabled,
  applyVisuals,
  setSize,
} from './visuals.js';

export {
  load,
  bindControls,
} from './controls.js';

export {
  resetAllDefaults,
} from './defaults.js';

export {
  recordEquationHistory,
  toggleFavoriteEquation,
  removeEquationFromHistory,
  clearEquationHistory,
} from './history.js';
