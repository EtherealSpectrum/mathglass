import { KEYS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import {
  undoTextarea,
  redoTextarea,
  onTextareaHistoryChange,
  getTextareaHistoryState,
} from '../../core/text-history.js';
import { set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { ensureTextareaOffsetVisible } from '../preview/index.js';

const SWIPE_SLOP_PX = 6;
const STEP_PX_BASE = 10;
const STEP_PX_FAST = 7;
const ACCEL_THRESHOLD_PX = 28;

/**
 * Steps a cursor index forward or backward by `delta` Unicode characters,
 * keeping UTF-16 surrogate pairs intact and clamping to `[0, text.length]`.
 *
 * @param {string} text
 * @param {number} pos
 * @param {number} delta
 * @returns {number}
 */
export function stepCursorIndex(text, pos, delta) {
  const str = typeof text === 'string' ? text : '';
  let idx = Math.max(0, Math.min(str.length, Number.isFinite(pos) ? Math.trunc(pos) : 0));
  const steps = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  if (steps === 0 || str.length === 0) return idx;

  if (steps > 0) {
    for (let i = 0; i < steps && idx < str.length; i++) {
      const code = str.charCodeAt(idx);
      if (code >= 0xD800 && code <= 0xDBFF && idx + 1 < str.length) {
        const low = str.charCodeAt(idx + 1);
        if (low >= 0xDC00 && low <= 0xDFFF) {
          idx += 2;
          continue;
        }
      }
      idx += 1;
    }
    return idx;
  }

  for (let i = 0; i < -steps && idx > 0; i++) {
    const code = str.charCodeAt(idx - 1);
    if (code >= 0xDC00 && code <= 0xDFFF && idx >= 2) {
      const high = str.charCodeAt(idx - 2);
      if (high >= 0xD800 && high <= 0xDBFF) {
        idx -= 2;
        continue;
      }
    }
    idx -= 1;
  }
  return idx;
}

/**
 * Converts a horizontal drag distance in pixels into integer cursor steps.
 * Uses fine spacing for slow precision drags and faster spacing for quick sweeps.
 *
 * @param {number} dxPx
 * @param {number} [stepPxBase=10]
 * @param {number} [accelThreshold=28]
 * @param {number} [stepPxFast=7]
 * @returns {number}
 */
export function computeSwipeSteps(
  dxPx,
  stepPxBase = STEP_PX_BASE,
  accelThreshold = ACCEL_THRESHOLD_PX,
  stepPxFast = STEP_PX_FAST
) {
  if (!Number.isFinite(dxPx) || dxPx === 0) return 0;
  const stepPx = Math.abs(dxPx) > accelThreshold ? stepPxFast : stepPxBase;
  const steps = Math.trunc(dxPx / Math.max(1, stepPx));
  return steps === 0 ? 0 : steps;
}

/**
 * Moves a textarea's caret by `delta` characters. When text is selected, the first
 * step collapses cleanly to the corresponding selection edge.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {number} delta
 * @returns {{ prevStart: number, prevEnd: number, nextPos: number } | null}
 */
export function moveTextareaCursor(ta, delta) {
  if (!ta) return null;
  const val = ta.value || '';
  const prevStart = Math.max(0, Math.min(val.length, ta.selectionStart ?? val.length));
  const prevEnd = Math.max(prevStart, Math.min(val.length, ta.selectionEnd ?? prevStart));
  const steps = Number.isFinite(delta) ? Math.trunc(delta) : 0;

  let nextPos = prevEnd;
  if (steps !== 0) {
    if (prevStart !== prevEnd) {
      const edge = steps < 0 ? prevStart : prevEnd;
      const remaining = steps < 0 ? steps + 1 : steps - 1;
      nextPos = remaining === 0 ? edge : stepCursorIndex(val, edge, remaining);
    } else {
      nextPos = stepCursorIndex(val, prevEnd, steps);
    }
  }

  try { ta.setSelectionRange(nextPos, nextPos); } catch { }
  return { prevStart, prevEnd, nextPos };
}

export function focusTextareaNoScroll(ta) {
  if (!ta) return;
  try {
    if (typeof document !== 'undefined' && document.activeElement !== ta) {
      ta.focus?.({ preventScroll: true });
    }
  } catch {
    try { ta.focus?.(); } catch { }
  }
}

export function syncCursorSideEffects(ta, pos) {
  if (!ta) return;
  window.__closeLatexAutocomplete?.();
  const isNotepad = ta.id === 'notepad-input';
  if (isNotepad) {
    if (state.previewFollowEnabled) state.notepadUserScrolled = false;
    window.__syncNotepadCursor?.();
    window.__ensureNotepadCaretVisible?.();
    window.__refreshNotepadCaret?.(true);
    return;
  }

  try { ensureTextareaOffsetVisible(ta, pos); } catch { }
  if (state.previewFollowEnabled) state.userScrolled = false;
  window.__renderPreview?.(Boolean(state.previewFollowEnabled));
  window.__ensureLatexCaretVisible?.();
  window.__refreshLatexCaret?.(true);
}

export function insertSpaceIntoTextarea(ta) {
  if (!ta) return;
  focusTextareaNoScroll(ta);
  const val = ta.value || '';
  const s = Math.max(0, Math.min(val.length, ta.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, ta.selectionEnd ?? s));
  replaceRangePreservingUndo(ta, s, en, ' ', s + 1, s + 1, 'typing-insert');

  if (ta.id === 'notepad-input') {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.(true);
    window.__refreshNotepadCounter?.();
    window.__closeLatexAutocomplete?.();
    set(KEYS.notepadText, ta.value);
  } else if (ta.id === 'latex-input') {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    try { ensureTextareaOffsetVisible(ta, s + 1); } catch { }
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    window.__closeLatexAutocomplete?.();
    set(KEYS.draft, ta.value);
  }
}

/**
 * Binds integrated Undo / Redo buttons inside `#mg-mobile-keyboard`'s bottom row
 * to track whichever editable textarea (`#latex-input`, `#notepad-input`, etc.) is active.
 *
 * @param {{ undoBtn: HTMLButtonElement | null, redoBtn: HTMLButtonElement | null }} btns
 * @param {() => HTMLTextAreaElement | null} getTargetTextarea
 * @param {AbortSignal} sig
 * @returns {{ sync: () => void }}
 */
export function bindIntegratedHistory({ undoBtn, redoBtn }, getTargetTextarea, sig) {
  if (!undoBtn || !redoBtn) return { sync: () => {} };
  const subscribed = new WeakSet();

  const applySync = () => {
    const target = getTargetTextarea();
    const { canUndo, canRedo } = target
      ? getTextareaHistoryState(target)
      : { canUndo: false, canRedo: false };
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;
    undoBtn.hidden = !canUndo;
    redoBtn.hidden = !canRedo;
    if (canUndo) undoBtn.removeAttribute?.('hidden');
    else undoBtn.setAttribute?.('hidden', '');
    if (canRedo) redoBtn.removeAttribute?.('hidden');
    else redoBtn.setAttribute?.('hidden', '');
    undoBtn.setAttribute('aria-disabled', String(!canUndo));
    redoBtn.setAttribute('aria-disabled', String(!canRedo));
    undoBtn.setAttribute('aria-hidden', String(!canUndo));
    redoBtn.setAttribute('aria-hidden', String(!canRedo));
  };

  const subscribeTa = ta => {
    if (!ta || subscribed.has(ta)) return;
    subscribed.add(ta);
    onTextareaHistoryChange(ta, applySync, sig);
  };

  subscribeTa(state.ta || $('#latex-input'));
  subscribeTa($('#notepad-input'));
  subscribeTa(getTargetTextarea());
  applySync();

  if (typeof document?.addEventListener === 'function') {
    on(document, 'focusin', e => {
      const t = e.target;
      if (t && t.tagName === 'TEXTAREA') {
        subscribeTa(t);
        applySync();
      }
    }, true, sig);
  }
  on(window, 'notepad:state', applySync, false, sig);

  const preventBlur = e => { e.preventDefault(); };
  for (const btn of [undoBtn, redoBtn]) {
    on(btn, 'mousedown', preventBlur, false, sig);
    on(btn, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const target = getTargetTextarea();
      if (!target) return;
      const action = btn.dataset.historyAction;
      const changed = action === 'redo' ? redoTextarea(target) : undoTextarea(target);
      if (changed) {
        if (state.mobileKbdHaptic !== false) {
          try { navigator.vibrate?.(4); } catch { }
        }
        applySync();
      }
    }, { passive: false }, sig);
  }

  return { sync: applySync };
}

/**
 * Turns `#mg-mobile-keyboard`'s central Spacebar into an integrated swipe-cursor trackpad:
 * horizontal drag scrubs the textarea cursor cleanly without inserting spaces; tap inserts `' '`.
 *
 * @param {HTMLElement | null} trackpad
 * @param {() => HTMLTextAreaElement | null} getTargetTextarea
 * @param {AbortSignal} sig
 * @param {{ labelEl?: HTMLElement | null, getIdleLabel?: () => string }} [opts]
 * @returns {void}
 */
export function bindSpacebarTrackpad(trackpad, getTargetTextarea, sig, opts = {}) {
  if (!trackpad) return;
  let drag = null;
  const labelEl = opts.labelEl || trackpad.querySelector?.('.mg-spacebar-label') || null;
  const hasArrowIcon = Boolean(
    opts.hasArrowIcon ||
    labelEl?.classList?.contains?.('mg-spacebar-arrows') ||
    labelEl?.querySelector?.('svg')
  );
  const getIdleLabel = typeof opts.getIdleLabel === 'function' ? opts.getIdleLabel : () => '';

  const resetVisuals = () => {
    trackpad.classList.remove('is-scrubbing', 'is-scrub-left', 'is-scrub-right');
    if (labelEl && !hasArrowIcon) labelEl.textContent = getIdleLabel();
  };

  const applySteps = steps => {
    const ta = getTargetTextarea();
    if (!ta || steps === 0) return false;
    focusTextareaNoScroll(ta);
    const res = moveTextareaCursor(ta, steps);
    if (!res) return false;
    if (res.nextPos !== res.prevStart || res.prevStart !== res.prevEnd) {
      syncCursorSideEffects(ta, res.nextPos);
      if (state.mobileKbdHaptic !== false) {
        try { navigator.vibrate?.(3); } catch { }
      }
      return true;
    }
    return false;
  };

  on(trackpad, 'mousedown', e => {
    e.preventDefault();
  }, false, sig);

  on(trackpad, 'pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const ta = getTargetTextarea();
    if (ta) focusTextareaNoScroll(ta);

    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      lastStepX: e.clientX,
      scrubbing: false,
    };
    try { trackpad.setPointerCapture(e.pointerId); } catch { }
  }, { passive: false }, sig);

  const onMove = e => {
    if (!drag) return;
    if (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;

    const dxTotal = e.clientX - drag.startX;
    if (!drag.scrubbing) {
      if (Math.abs(dxTotal) < SWIPE_SLOP_PX) return;
      drag.scrubbing = true;
      drag.lastStepX = drag.startX + Math.sign(dxTotal) * 2;
      trackpad.classList.add('is-scrubbing');
      if (labelEl && !hasArrowIcon) labelEl.textContent = '‹  ›';
    }

    const dx = e.clientX - drag.lastStepX;
    const steps = computeSwipeSteps(dx);
    if (steps !== 0) {
      const stepPx = Math.abs(dx) > ACCEL_THRESHOLD_PX ? STEP_PX_FAST : STEP_PX_BASE;
      drag.lastStepX += steps * stepPx;
      trackpad.classList.toggle('is-scrub-left', steps < 0);
      trackpad.classList.toggle('is-scrub-right', steps > 0);
      applySteps(steps);
    }
  };

  const endDrag = e => {
    if (!drag) return;
    if (e?.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const cur = drag;
    drag = null;
    try { trackpad.releasePointerCapture(e?.pointerId ?? cur.pointerId); } catch { }
    resetVisuals();

    if (e?.type === 'pointerup' && !cur.scrubbing) {
      if (state.mobileKbdHaptic !== false) {
        try { navigator.vibrate?.(4); } catch { }
      }
      insertSpaceIntoTextarea(getTargetTextarea());
    }
  };

  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endDrag, false, sig);
  on(window, 'pointercancel', endDrag, false, sig);
  on(window, 'blur', endDrag, false, sig);
}

/**
 * Legacy entry-point compatibility helper (utility bars have been retired into `#mg-mobile-keyboard`).
 * @returns {void}
 */
export function initMobileSpacebar() {}
