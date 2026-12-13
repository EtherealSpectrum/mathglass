/**
 * Shared runtime state and cursor/selection helpers for the hybrid Notepad module.
 */

export const npState = {
  notepadOpen: false,
  lastProgWrap: { left: -1, top: -1 },
  lastProgMath: { el: null, left: -1 },
  progScrolling: false,
  lastCursorPos: -1,
  lastSelStart: -1,
  lastSelEnd: -1,
  lastRenderedSrc: null,
  lastRenderedTheme: null,
  lastRenderedEngine: null,
  lastRenderedBusyTexFallback: null,
  activeMathEl: null,
  cleanMathHtmlMap: new WeakMap(),
  mathHtmlCache: new Map(),
  hybridTokenCache: new Map(),
  lastEditWasDeletion: false,
};

/**
 * Returns whether the Notepad view is currently open.
 * @returns {boolean}
 */
export function isNotepadOpen() {
  return npState.notepadOpen;
}

/**
 * Returns whether typing LaTeX toolbar snippets in Notepad auto-wraps with `$ ... $`.
 * @returns {boolean}
 */
export function isAutoDollarWrapEnabled() {
  return true;
}

/**
 * WYSIWYG preview editing was permanently removed in MathGlass v3.5.0.
 * Always returns `false`.
 * @returns {boolean}
 */
export function isWysiwygPreviewActive() {
  return false;
}

/**
 * Returns the active caret offset accounting for selection direction.
 * @param {HTMLTextAreaElement | null} ta
 * @returns {number}
 */
export function getActiveCursorPos(ta) {
  if (!ta) return 0;
  return (ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd) ?? ta.value.length;
}

/**
 * Returns normalized `[start, end]` selection bounds for a textarea.
 * @param {HTMLTextAreaElement | null} ta
 * @returns {{ start: number, end: number, active: boolean }}
 */
export function getSelectionBounds(ta) {
  if (!ta) return { start: 0, end: 0, active: false };
  const s = ta.selectionStart ?? 0;
  const e = ta.selectionEnd ?? 0;
  const start = Math.min(s, e);
  const end = Math.max(s, e);
  return { start, end, active: end > start };
}

/**
 * Escapes HTML special characters for safe DOM insertion.
 * @param {string} s
 * @returns {string}
 */
export function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Checks whether the character at `idx` is escaped by an odd number of preceding backslashes.
 * @param {string} str
 * @param {number} idx
 * @returns {boolean}
 */
export function isEscapedAt(str, idx) {
  let b = 0;
  for (let k = idx - 1; k >= 0 && str[k] === '\\'; k--) b++;
  return (b % 2) === 1;
}
