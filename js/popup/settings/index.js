export {
  DONATE_URL,
  openDonatePage,
  state,
} from './state.js';

export {
  applyAdaptiveInk,
  setWallpaperAdaptiveState,
  isThemeLocked,
  isTransparencyThemeLocked,
  isWallpaperThemeLocked,
  syncThemeLockUi,
  applyTheme,
  snapTransparency,
  applyTransparency,
  snapBlurLevel,
  applyBlurLevel,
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
  applyBusyTexFallbackEngine,
  applyForumOverrideEnabled,
  applySansFont,
  applyMonoFont,
  applyWindowPreset,
  applyAutoBraces,
  applyPreviewFollow,
  applyPreviewCaret,
  applySlotHints,
  applyUpdaterEnabled,
  applyAiFeatureEnabled,
  applyOcrFeatureEnabled,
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

export {
  SETTINGS_EXPORT_FORMAT,
  SETTINGS_EXPORT_VERSION,
  EXPORTABLE_PREF_NAMES,
  EXPORTABLE_SETTING_KEYS,
  parseAndValidateSettingsPayload,
  buildSettingsExportPayload,
  exportSettingsJsonFile,
  applyImportedSettings,
} from './transfer.js';
