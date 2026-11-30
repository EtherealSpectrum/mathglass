import { KEYS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex-nav.js';
import {
  undoTextarea,
  redoTextarea,
  onTextareaHistoryChange,
} from '../../core/text-history.js';
import { set } from '../../core/storage.js';
import { state } from '../settings.js';
import { ensureTextareaOffsetVisible } from '../preview.js';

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

function focusTextareaNoScroll(ta) {
  if (!ta) return;
  try {
    if (document.activeElement !== ta) {
      ta.focus({ preventScroll: true });
    }
  } catch {
    try { ta.focus(); } catch { }
  }
}

function syncCursorSideEffects(ta, pos) {
  if (!ta) return;
  const isNotepad = ta.id === 'notepad-input';
  if (isNotepad) {
    if (state.previewFollowEnabled) state.notepadUserScrolled = false;
    window.__syncNotepadCursor?.();
    window.__ensureNotepadCaretVisible?.();
    window.__refreshNotepadCaret?.(true);
    window.__updateLatexAutocompleteFor?.(ta);
    return;
  }

  try { ensureTextareaOffsetVisible(ta, pos); } catch { }
  if (state.previewFollowEnabled) state.userScrolled = false;
  window.__renderPreview?.(Boolean(state.previewFollowEnabled));
  window.__ensureLatexCaretVisible?.();
  window.__refreshLatexCaret?.(true);
  window.__updateLatexAutocompleteFor?.(ta);
}

function insertSpaceIntoTextarea(ta) {
  if (!ta) return;
  focusTextareaNoScroll(ta);
  const val = ta.value || '';
  const s = Math.max(0, Math.min(val.length, ta.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, ta.selectionEnd ?? s));
  replaceRangePreservingUndo(ta, s, en, ' ', s + 1, s + 1);

  if (ta.id === 'notepad-input') {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.(true);
    window.__refreshNotepadCounter?.();
    window.__updateLatexAutocompleteFor?.(ta);
    set(KEYS.notepadText, ta.value);
  } else {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    try { ensureTextareaOffsetVisible(ta, s + 1); } catch { }
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    window.__updateLatexAutocompleteFor?.(ta);
    set(KEYS.draft, ta.value);
  }
}

function buildUtilityBar(mode) {
  const bar = document.createElement('div');
  bar.className = 'mg-utility-bar';
  bar.id = mode === 'notepad' ? 'notepad-utility-bar' : 'editor-utility-bar';
  bar.dataset.utilityMode = mode;
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute(
    'aria-label',
    mode === 'notepad'
      ? 'Μπάρα εργαλείων σημειωματάριου (Undo, Redo, Spacebar)'
      : 'Μπάρα εργαλείων επεξεργαστή (Undo, Redo, Spacebar)'
  );

  const row = document.createElement('div');
  row.className = 'mg-spacebar-row';
  row.dataset.spacebarMode = mode;

  const historyGroup = document.createElement('div');
  historyGroup.className = 'mg-history-controls';
  historyGroup.setAttribute('role', 'group');
  historyGroup.setAttribute('aria-label', 'Αναίρεση και Επανάληψη');

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'mg-history-btn mg-history-undo';
  undoBtn.dataset.historyAction = 'undo';
  undoBtn.setAttribute('aria-label', 'Αναίρεση (Undo)');
  undoBtn.title = 'Αναίρεση (Undo)';
  undoBtn.disabled = true;
  undoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"></path></svg>';

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'mg-history-btn mg-history-redo';
  redoBtn.dataset.historyAction = 'redo';
  redoBtn.setAttribute('aria-label', 'Επανάληψη (Redo)');
  redoBtn.title = 'Επανάληψη (Redo)';
  redoBtn.disabled = true;
  redoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"></path><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"></path></svg>';

  historyGroup.append(undoBtn, redoBtn);

  const trackpad = document.createElement('div');
  trackpad.className = 'mg-spacebar-trackpad';
  trackpad.setAttribute('role', 'group');
  trackpad.setAttribute('aria-label', 'Spacebar — σύρετε οριζόντια για μετακίνηση κέρσορα');

  const leftBtn = document.createElement('button');
  leftBtn.type = 'button';
  leftBtn.className = 'mg-spacebar-nudge mg-spacebar-nudge-left';
  leftBtn.dataset.nudge = '-1';
  leftBtn.setAttribute('aria-label', 'Μετακίνηση κέρσορα αριστερά');
  leftBtn.title = 'Κέρσορας αριστερά';
  leftBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"></polyline></svg>';

  const surface = document.createElement('div');
  surface.className = 'mg-spacebar-surface';
  surface.setAttribute('role', 'button');
  surface.setAttribute('tabindex', '-1');
  surface.setAttribute('aria-label', 'Spacebar: πάτημα για κενό ή οριζόντια ολίσθηση για κέρσορα');
  surface.innerHTML = '<span class="mg-spacebar-grip" aria-hidden="true"></span><span class="mg-spacebar-label">Space · Σύρετε για κέρσορα</span>';

  const rightBtn = document.createElement('button');
  rightBtn.type = 'button';
  rightBtn.className = 'mg-spacebar-nudge mg-spacebar-nudge-right';
  rightBtn.dataset.nudge = '1';
  rightBtn.setAttribute('aria-label', 'Μετακίνηση κέρσορα δεξιά');
  rightBtn.title = 'Κέρσορας δεξιά';
  rightBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>';

  trackpad.append(leftBtn, surface, rightBtn);
  row.append(historyGroup, trackpad);
  bar.append(row);
  return { bar, row, trackpad, undoBtn, redoBtn, labelEl: surface.querySelector('.mg-spacebar-label') };
}

function wireHistoryButtons({ undoBtn, redoBtn }, getTargetTextarea, sig) {
  const ta = getTargetTextarea();
  if (!undoBtn || !redoBtn) return;

  const syncState = ({ canUndo, canRedo }) => {
    undoBtn.disabled = !canUndo;
    redoBtn.disabled = !canRedo;
    undoBtn.setAttribute('aria-disabled', String(!canUndo));
    redoBtn.setAttribute('aria-disabled', String(!canRedo));
  };

  if (ta) onTextareaHistoryChange(ta, syncState, sig);

  const preventBlur = e => { e.preventDefault(); };
  for (const btn of [undoBtn, redoBtn]) {
    on(btn, 'mousedown', preventBlur, false, sig);
    on(btn, 'pointerdown', preventBlur, false, sig);
  }

  on(undoBtn, 'click', e => {
    e.preventDefault();
    const target = getTargetTextarea();
    if (undoTextarea(target)) {
      try { navigator.vibrate?.(4); } catch { }
    }
  }, false, sig);

  on(redoBtn, 'click', e => {
    e.preventDefault();
    const target = getTargetTextarea();
    if (redoTextarea(target)) {
      try { navigator.vibrate?.(4); } catch { }
    }
  }, false, sig);
}

function wireSpacebarTrackpad({ trackpad, labelEl }, getTargetTextarea, sig) {
  let drag = null;
  const defaultLabel = 'Space · Σύρετε για κέρσορα';

  const resetVisuals = () => {
    trackpad.classList.remove('is-scrubbing', 'is-scrub-left', 'is-scrub-right');
    if (labelEl) labelEl.textContent = defaultLabel;
  };

  const applySteps = steps => {
    const ta = getTargetTextarea();
    if (!ta || steps === 0) return false;
    focusTextareaNoScroll(ta);
    const res = moveTextareaCursor(ta, steps);
    if (!res) return false;
    if (res.nextPos !== res.prevStart || res.prevStart !== res.prevEnd) {
      syncCursorSideEffects(ta, res.nextPos);
      try { navigator.vibrate?.(3); } catch { }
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
    const ta = getTargetTextarea();
    if (ta) focusTextareaNoScroll(ta);

    const nudgeEl = e.target?.closest?.('.mg-spacebar-nudge');
    const nudge = nudgeEl ? parseInt(nudgeEl.dataset.nudge || '0', 10) : 0;

    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      lastStepX: e.clientX,
      scrubbing: false,
      nudge,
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
      if (labelEl) labelEl.textContent = 'Μετακίνηση κέρσορα';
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
      if (cur.nudge === -1 || cur.nudge === 1) {
        applySteps(cur.nudge);
      } else {
        insertSpaceIntoTextarea(getTargetTextarea());
      }
    }
  };

  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endDrag, false, sig);
  on(window, 'pointercancel', endDrag, false, sig);
  on(window, 'blur', endDrag, false, sig);
}

function mountUtilityBarBefore(footerEl, barEl) {
  if (!footerEl || !barEl) return;
  if (footerEl.parentNode) {
    footerEl.parentNode.insertBefore(barEl, footerEl);
  } else {
    footerEl.insertBefore(barEl, footerEl.firstChild);
  }
}

/**
 * Mounts the separate mobile/touch Utility Bar (Undo, Redo & Spacebar Cursor Trackpad)
 * immediately above both the Editor footer and the Notepad footer so it stays visible
 * even when the main Action Bar is hidden.
 *
 * @param {AbortController} ac
 * @returns {void}
 */
export function initMobileSpacebar(ac) {
  const sig = ac.signal;
  const editorFooter = $('footer');
  const notepadFooter = $('.notepad-footer');

  if (editorFooter && !$('#editor-utility-bar') && !editorFooter.querySelector('.mg-spacebar-row')) {
    const ui = buildUtilityBar('editor');
    mountUtilityBarBefore(editorFooter, ui.bar);
    const getEditorTa = () => state.ta || $('#latex-input');
    wireHistoryButtons(ui, getEditorTa, sig);
    wireSpacebarTrackpad(ui, getEditorTa, sig);
  }

  if (notepadFooter && !$('#notepad-utility-bar') && !notepadFooter.querySelector('.mg-spacebar-row')) {
    const ui = buildUtilityBar('notepad');
    mountUtilityBarBefore(notepadFooter, ui.bar);
    const getNpTa = () => $('#notepad-input');
    wireHistoryButtons(ui, getNpTa, sig);
    wireSpacebarTrackpad(ui, getNpTa, sig);
  }
}
