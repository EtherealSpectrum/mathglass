// Αντικατάσταση κειμένου με διατήρηση του undo stack του browser και εγγύηση αυτούσιας επικόλλησης.
import { runWithHistoryCapture } from '../text-history.js';

/**
 * Extracts raw plain-text clipboard content without interpreting escape sequences or stripping backslashes.
 * Strips only Unicode object-replacement characters (`\uFFF0-\uFFF5`).
 *
 * @param {DataTransfer | null | undefined} dataTransfer
 * @returns {string | null}
 */
export function extractPlainClipboardText(dataTransfer) {
  if (!dataTransfer || typeof dataTransfer.getData !== 'function') return null;
  let plain = dataTransfer.getData('text/plain');
  if (typeof plain !== 'string' || !plain) {
    const legacy = dataTransfer.getData('text');
    if (typeof legacy === 'string' && legacy) plain = legacy;
  }
  if (typeof plain !== 'string' || !plain) return null;
  return plain.replace(/[\uFFF0-\uFFF5]/g, '').replace(/\r\n?/g, '\n');
}

/**
 * Replaces `[start, end]` in a textarea while preserving native undo when possible,
 * verifying exact verbatim insertion and falling back cleanly to `setRangeText` if needed.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {number} start
 * @param {number} end
 * @param {string} text
 * @param {number} [newSelStart]
 * @param {number} [newSelEnd]
 * @param {string} [historyKind='programmatic']
 * @returns {boolean}
 */
export function replaceRangePreservingUndo(ta, start, end, text, newSelStart, newSelEnd, historyKind = 'programmatic') {
  if (!ta) return false;
  return runWithHistoryCapture(ta, () => {
    const beforeVal = ta.value || '';
    const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
    const s0 = Math.max(0, Math.min(beforeVal.length, Number.isFinite(start) ? start : beforeVal.length));
    const e0 = Math.max(s0, Math.min(beforeVal.length, Number.isFinite(end) ? end : s0));
    const expectedValue = beforeVal.slice(0, s0) + normalized + beforeVal.slice(e0);

    try { ta.setSelectionRange(s0, e0); } catch { }
    let ok = false;
    if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
      try { ok = document.execCommand('insertText', false, normalized); } catch { ok = false; }
    }

    if (!ok || ta.value !== expectedValue) {
      if (ta.value !== beforeVal) ta.value = beforeVal;
      if (typeof ta.setRangeText === 'function') {
        ta.setRangeText(normalized, s0, e0, 'preserve');
      }
      if (ta.value !== expectedValue) {
        ta.value = expectedValue;
      }
      if (typeof Event === 'function' && typeof ta.dispatchEvent === 'function') {
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    const s = typeof newSelStart === 'number' ? newSelStart : s0 + normalized.length;
    const e = typeof newSelEnd === 'number' ? newSelEnd : s;
    try { ta.setSelectionRange(s, e); } catch { }
    return true;
  }, historyKind);
}

/**
 * Intercepts a ClipboardEvent or InputEvent (`insertFromPaste`) and inserts plain clipboard text verbatim,
 * guaranteeing that LaTeX backslashes and escape sequences (`\t`, `\d`, `\f`, `\p`, `\s`) are never stripped.
 *
 * @param {ClipboardEvent | InputEvent | null | undefined} e
 * @param {HTMLTextAreaElement | null} ta
 * @returns {boolean}
 */
export function applyPlainTextPasteEvent(e, ta) {
  if (!e || !ta) return false;
  const dt = e.clipboardData || e.dataTransfer;
  const plain = extractPlainClipboardText(dt);
  if (typeof plain !== 'string' || !plain) return false;

  e.preventDefault?.();
  const val = ta.value || '';
  const s = Math.max(0, Math.min(val.length, ta.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, ta.selectionEnd ?? s));
  replaceRangePreservingUndo(ta, s, en, plain, s + plain.length, s + plain.length, 'paste');
  return true;
}