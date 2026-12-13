/**
 * Barrel exports for the modular LaTeX Editor subsystem.
 */
export {
  protectSpecialTokens,
  restoreSpecialTokens,
  collapseHorizontalSpaces,
  trimTrailingSpaces,
  normalizeBraceInnerSpacing,
  normalizeOperatorSpacing,
  normalizeCommaSpacing,
  normalizeScriptSpacing,
  normalizeDoubleBackslash,
  formatEnvironments,
} from './formatter-rules.js';
export { formatLatexSource, formatNotepadMathBlocks, formatActiveDocument } from './formatter.js';
export { LATEX_AC_ITEMS, getAcRecentList, recordAcRecent, getAutocompleteCatalog, invalidateAutocompleteCatalog } from './autocomplete-data.js';
export { closeLatexAutocomplete, acceptLatexAutocomplete, updateLatexAutocompleteFor, wireAutocomplete } from './autocomplete.js';
export { initEditorHandlers as init, insertSnippet } from './input-handlers.js';
export {
  initMobileSpacebar,
  stepCursorIndex,
  computeSwipeSteps,
  moveTextareaCursor,
} from './mobile-spacebar.js';
export {
  MOBILE_KBD_LAYERS,
  initMobileKeyboard,
  openMobileKeyboard,
  closeMobileKeyboard,
  toggleMobileKeyboard,
  isMobileKeyboardOpen,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
  setMobileKeyboardEnabled,
  applyMobileKeyboardPrefs,
} from './mobile-keyboard/index.js';
