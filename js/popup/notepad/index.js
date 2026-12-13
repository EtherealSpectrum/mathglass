import { initNotepadInputs } from './input-handlers.js';
import { initNotepadActions } from './actions-ui.js';
import { initCaretOverlay } from './caret-overlay.js';
import { initViewMode } from './view-mode.js';
import { renderHybridPreview } from './render.js';

export {
  isNotepadOpen,
  isAutoDollarWrapEnabled,
  isWysiwygPreviewActive,
} from './state.js';

export {
  tokenizeHybridLatex,
  isCursorInsideKaTeX,
} from './tokenizer.js';

export {
  renderMathWithErrors,
  renderPhpbbHtml,
  renderHybridPreview,
} from './render.js';

export {
  resolveErrorJumpOffset,
  attachErrorJumpHandlers,
} from './error-jump.js';

export {
  setNotepadOpen,
  toggleNotepad,
} from './actions-ui.js';

/**
 * Initializes the complete Notepad subsystem (actions, inputs, caret overlay, and view modes).
 * @param {AbortController} ac
 * @returns {void}
 */
export function init(ac) {
  initCaretOverlay(ac);
  initViewMode(ac);
  initNotepadActions(ac, { renderHybridPreview });
  initNotepadInputs(ac);
}
