import { on, clamp } from '../../core/dom.js';

/**
 * Computes a clamped source offset inside the Notepad textarea for an error jump element.
 *
 * @param {string} rawVal - Full notepad textarea text.
 * @param {string | number} errPos - Target character offset from `data-err-pos`.
 * @returns {number} Clamped offset within `[0, rawVal.length]`.
 */
export function resolveErrorJumpOffset(rawVal, errPos) {
  const len = String(rawVal || '').length;
  const parsed = Number.parseInt(String(errPos ?? '0'), 10);
  return clamp(Number.isNaN(parsed) ? 0 : parsed, 0, len);
}

/**
 * Attaches click-to-jump handlers on inline `.preview-error-msg[data-err-pos]` elements inside the
 * Notepad live preview so clicking a LaTeX error moves the editor caret to the exact fault location.
 *
 * @param {HTMLElement | null} previewWrap - Scrollable notepad preview container.
 * @param {HTMLTextAreaElement | null} ta - Notepad source textarea.
 * @param {(jumpPos: number) => void} [onJump] - Optional post-jump callback (e.g. caret/scroll sync).
 * @param {AbortSignal} [sig] - Optional abort signal for listener cleanup.
 * @returns {() => void} Cleanup callback.
 */
export function attachErrorJumpHandlers(previewWrap, ta, onJump, sig) {
  if (!previewWrap || !ta) return () => { };

  const preventFocusJump = e => {
    if (e.target?.closest?.('.preview-error-msg[data-err-pos]')) e.preventDefault();
  };

  const handler = e => {
    const errEl = e.target?.closest?.('.preview-error-msg[data-err-pos]');
    if (!errEl || !previewWrap.contains(errEl)) return;

    const jumpPos = resolveErrorJumpOffset(ta.value || '', errEl.dataset.errPos);
    const wasReader = document.body.classList.contains('notepad-reader-mode');
    if (wasReader) {
      window.__setNotepadViewMode?.('split', { silentFocus: true });
    }

    const performJump = () => {
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      ta.setSelectionRange(jumpPos, jumpPos);
      window.__ensureNotepadCaretVisible?.({ center: true });
      window.__refreshNotepadCaret?.(true);
      onJump?.(jumpPos);
    };

    if (wasReader) {
      requestAnimationFrame(() => requestAnimationFrame(performJump));
    } else {
      performJump();
      requestAnimationFrame(() => window.__ensureNotepadCaretVisible?.({ center: true }));
    }
  };

  on(previewWrap, 'mousedown', preventFocusJump, false, sig);
  on(previewWrap, 'click', handler, false, sig);
  return () => {
    previewWrap.removeEventListener('mousedown', preventFocusJump, false);
    previewWrap.removeEventListener('click', handler, false);
  };
}
