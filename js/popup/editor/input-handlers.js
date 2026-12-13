import { KEYS } from '../../core/constants.js';
import { $, on, rafThrottle } from '../../core/dom.js';
import {
  computeCtrlArrowTarget,
  replaceRangePreservingUndo,
  applyPlainTextPasteEvent,
} from '../../core/latex/index.js';
import { bindTextareaHistory, runWithHistoryCapture } from '../../core/text-history.js';
import { set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { isAutoDollarWrapEnabled } from '../notepad/state.js';
import { isCursorInsideKaTeX } from '../notepad/tokenizer.js';
import { wireAutocomplete, updateLatexAutocompleteFor } from './autocomplete.js';
import { ensureTextareaOffsetVisible } from '../preview/index.js';
import { previewState } from '../preview/state.js';
import { initMobileKeyboard } from './mobile-keyboard/index.js';

const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

function isEscapedAt(str, idx) {
  let b = 0;
  for (let k = idx - 1; k >= 0 && str[k] === '\\'; k--) b++;
  return (b % 2) === 1;
}

/**
 * Binds main LaTeX Editor textarea listeners (auto-braces `{}^_`, `Ctrl+Left/Right` word nav,
 * `Ctrl+Enter` insert, cursor sync, and backslash autocomplete) with WYSIWYG editing hard-disabled.
 *
 * @param {AbortController} ac
 * @returns {void}
 */
export function initEditorHandlers(ac) {
  const sig = ac.signal;
  let pendingScroll = false;
  let pendingClickFocus = null;
  let recentPointerAt = 0;
  let lastSelSig = '';
  let saveTimer = null;

  const scheduleDraftSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (state.ta) set(KEYS.draft, state.ta.value);
    }, 200);
  };
  sig?.addEventListener('abort', () => clearTimeout(saveTimer), { once: true });

  const flushPreview = rafThrottle(() => {
    const shouldScroll = pendingScroll && Boolean(state.previewFollowEnabled);
    pendingScroll = false;
    if (shouldScroll) {
      state.userScrolled = false;
      window.__renderPreview?.(true);
    } else {
      window.__syncPreviewCursor?.();
    }
  });

  on(state.ta, 'pointerdown', () => {
    recentPointerAt = performance.now();
    state.previewNavActive = false;
    window.__closeLatexAutocomplete?.();
    if (!(state.ta.value || '').trim()) window.__renderPreview?.(false);
    pendingClickFocus = document.activeElement !== state.ta
      ? { top: state.ta.scrollTop, left: state.ta.scrollLeft, at: performance.now() }
      : null;
  }, true, sig);

  let isApplyingAutoEdit = false;
  let suppressNextInputChar = '';
  let pendingBeforeInput = null;

  const afterEditorMutation = () => {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    pendingScroll = follow;
    flushPreview();
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    updateLatexAutocompleteFor(state.ta);
    scheduleDraftSave();
  };

  const classifyEditorAutoChar = (ch, val, s, en) => {
    if (!state.autoBracesEnabled) return null;
    if (ch !== '{' && ch !== '}' && ch !== '^' && ch !== '_') return null;
    const sel = val.slice(s, en);

    if (ch === '{' && !isEscapedAt(val, s)) {
      if (en > s) {
        return { kind: 'wrap', replaceStart: s, replaceEnd: en, replacement: `{${sel}}`, ns: s + 1, ne: s + 1 + sel.length };
      }
      return { kind: 'append', suffix: '}', replaceStart: s, replaceEnd: s, replacement: '{}', ns: s + 1, ne: s + 1 };
    }
    if (ch === '}' && s === en && val[s] === '}' && !isEscapedAt(val, s)) {
      return { kind: 'stepOver', nextPos: s + 1 };
    }
    if ((ch === '^' || ch === '_') && !isEscapedAt(val, s) && (sel.length > 0 || val[s] !== '{')) {
      if (en > s) {
        return { kind: 'wrap', replaceStart: s, replaceEnd: en, replacement: `${ch}{${sel}}`, ns: s + 2, ne: s + 2 + sel.length };
      }
      return { kind: 'append', suffix: '{}', replaceStart: s, replaceEnd: s, replacement: `${ch}{}`, ns: s + 2, ne: s + 2 };
    }
    return null;
  };

  const applyEditorReplaced = (action, preVal = null) => {
    isApplyingAutoEdit = true;
    try {
      if (preVal !== null) {
        runWithHistoryCapture(state.ta, () => {
          state.ta.value = preVal;
          replaceRangePreservingUndo(state.ta, action.replaceStart, action.replaceEnd, action.replacement, action.ns, action.ne);
        }, 'programmatic');
      } else {
        replaceRangePreservingUndo(state.ta, action.replaceStart, action.replaceEnd, action.replacement, action.ns, action.ne);
      }
    } finally {
      isApplyingAutoEdit = false;
    }
    afterEditorMutation();
  };

  const applyEditorSuffixInsert = (pos, suffix, caretPos) => {
    isApplyingAutoEdit = true;
    try {
      runWithHistoryCapture(state.ta, () => {
        const cur = state.ta.value || '';
        const p = Math.max(0, Math.min(cur.length, pos));
        if (typeof state.ta.setRangeText === 'function') {
          state.ta.setRangeText(suffix, p, p, 'start');
        } else {
          state.ta.value = cur.slice(0, p) + suffix + cur.slice(p);
        }
        const c = Math.max(0, Math.min((state.ta.value || '').length, caretPos));
        try { state.ta.setSelectionRange(c, c); } catch { }
      }, 'programmatic');
    } finally {
      isApplyingAutoEdit = false;
    }
    afterEditorMutation();
  };

  const editorStepOver = (nextPos, preVal = null, removeRange = null) => {
    isApplyingAutoEdit = true;
    try {
      if (removeRange) {
        if (typeof state.ta.setRangeText === 'function') {
          state.ta.setRangeText('', removeRange.start, removeRange.end, 'end');
        } else {
          const cur = state.ta.value || '';
          state.ta.value = cur.slice(0, removeRange.start) + cur.slice(removeRange.end);
        }
      } else if (preVal !== null) {
        state.ta.value = preVal;
      }
      try { state.ta.setSelectionRange(nextPos, nextPos); } catch { }
    } finally {
      isApplyingAutoEdit = false;
    }
    if (preVal !== null || removeRange) window.__refreshSyntaxHighlight?.();
    if (state.previewFollowEnabled) pendingScroll = true;
    flushPreview();
    window.__refreshLatexCaret?.(true);
  };

  const runEditorAutoChar = (ch, preSnap = null) => {
    const val = preSnap ? preSnap.value : (state.ta.value || '');
    const s = preSnap ? preSnap.s : (state.ta.selectionStart ?? val.length);
    const en = preSnap ? preSnap.en : (state.ta.selectionEnd ?? s);
    const action = classifyEditorAutoChar(ch, val, s, en);
    if (!action) return false;
    if (action.kind === 'stepOver') {
      editorStepOver(action.nextPos, preSnap ? val : null);
      return true;
    }
    applyEditorReplaced(action, preSnap ? val : null);
    return true;
  };

  on(state.ta, 'input', e => {
    const typed = typeof e?.data === 'string' ? e.data : '';
    const isImeInsert = e?.inputType === 'insertText' || e?.inputType === 'insertCompositionText';
    if (!isApplyingAutoEdit && isImeInsert && typed.length === 1) {
      if (suppressNextInputChar === typed) {
        suppressNextInputChar = '';
        e.__mgAutoPairHandled = true;
      } else if (typed === '{' || typed === '}' || typed === '^' || typed === '_') {
        const curVal = state.ta.value || '';
        const pos = state.ta.selectionStart ?? curVal.length;
        const selEnd = state.ta.selectionEnd ?? pos;
        const savedBefore = pendingBeforeInput && pendingBeforeInput.data === typed ? pendingBeforeInput : null;
        pendingBeforeInput = null;

        if (savedBefore && savedBefore.en > savedBefore.s) {
          if (runEditorAutoChar(typed, savedBefore)) {
            e.__mgAutoPairHandled = true;
            return;
          }
        } else if (pos === selEnd && pos > 0 && curVal[pos - 1] === typed) {
          const preVal = curVal.slice(0, pos - 1) + curVal.slice(pos);
          const preS = pos - 1;
          const action = classifyEditorAutoChar(typed, preVal, preS, preS);
          if (action?.kind === 'append') {
            applyEditorSuffixInsert(pos, action.suffix, action.ns);
            e.__mgAutoPairHandled = true;
            return;
          }
          if (action?.kind === 'stepOver') {
            editorStepOver(action.nextPos, null, { start: pos - 1, end: pos });
            e.__mgAutoPairHandled = true;
            return;
          }
        } else if (savedBefore && runEditorAutoChar(typed, savedBefore)) {
          e.__mgAutoPairHandled = true;
          return;
        }
      }
    }
    pendingBeforeInput = null;
    suppressNextInputChar = '';
    previewState.lastEditWasDeletion = Boolean(e?.inputType?.startsWith?.('delete'));
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    pendingScroll = follow;
    flushPreview();
    scheduleDraftSave();
  }, false, sig);

  bindTextareaHistory(state.ta, {
    signal: sig,
    onRestore: () => {
      state.previewNavActive = false;
      afterEditorMutation();
      window.__ensureLatexCaretVisible?.();
    },
  });

  const syncCursor = () => flushPreview();
  for (const ev of ['keyup', 'mouseup', 'click', 'select']) {
    on(state.ta, ev, syncCursor, false, sig);
  }
  on(state.ta, 'focus', () => {
    if (pendingClickFocus && performance.now() - pendingClickFocus.at < 250) {
      const { top, left } = pendingClickFocus;
      pendingClickFocus = null;
      if (Math.abs(state.ta.scrollTop - top) > 2 || Math.abs(state.ta.scrollLeft - left) > 2) {
        state.ta.scrollTop = top;
        state.ta.scrollLeft = left;
      }
      const pre = $('#latex-highlight');
      if (pre) { pre.scrollTop = state.ta.scrollTop; pre.scrollLeft = state.ta.scrollLeft; }
    }
    syncCursor();
  }, false, sig);

  on(state.ta, 'paste', e => {
    if (applyPlainTextPasteEvent(e, state.ta)) afterEditorMutation();
  }, false, sig);

  on(state.ta, 'beforeinput', e => {
    if (isApplyingAutoEdit) return;
    suppressNextInputChar = '';
    if (e.inputType === 'insertFromPaste') {
      if (applyPlainTextPasteEvent(e, state.ta)) afterEditorMutation();
      return;
    }
    const data = typeof e.data === 'string' ? e.data : '';
    if ((e.inputType === 'insertText' || e.inputType === 'insertCompositionText') && data.length === 1) {
      if (data === '{' || data === '}' || data === '^' || data === '_') {
        const val = state.ta.value || '';
        const s = state.ta.selectionStart ?? val.length;
        const en = state.ta.selectionEnd ?? s;
        pendingBeforeInput = { value: val, s, en, data };
        const action = classifyEditorAutoChar(data, val, s, en);
        if (e.cancelable !== false && e.inputType === 'insertText' && action && action.kind !== 'append') {
          if (action.kind === 'stepOver') editorStepOver(action.nextPos);
          else applyEditorReplaced(action);
          e.preventDefault();
          suppressNextInputChar = data;
          queueMicrotask(() => { if (suppressNextInputChar === data) suppressNextInputChar = ''; });
          pendingBeforeInput = null;
        }
        return;
      }
    }
    pendingBeforeInput = null;
  }, false, sig);

  const flushSelSideEffects = rafThrottle(() => {
    if (document.activeElement !== state.ta) return;
    const s = state.ta.selectionStart ?? 0;
    const en = state.ta.selectionEnd ?? s;
    if (performance.now() - recentPointerAt > 180 && !state.previewNavActive) {
      try { ensureTextareaOffsetVisible(state.ta, state.ta.selectionDirection === 'backward' ? s : en); } catch { }
    }
  });

  on(document, 'selectionchange', () => {
    if (document.activeElement !== state.ta) return;
    const s = state.ta.selectionStart ?? 0;
    const en = state.ta.selectionEnd ?? s;
    const sigNow = `${s}:${en}:${(state.ta.value || '').length}`;
    if (sigNow !== lastSelSig) {
      lastSelSig = sigNow;
      if (performance.now() - recentPointerAt > 180 && !state.previewNavActive && state.previewFollowEnabled) {
        state.userScrolled = false;
        pendingScroll = true;
      }
      flushSelSideEffects();
    }
    syncCursor();
  }, false, sig);

  on(state.ta, 'keydown', e => {
    if (NAV_KEYS.has(e.key)) {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
        window.__closeLatexAutocomplete?.();
      }
      if (state.previewFollowEnabled) {
        state.userScrolled = false;
        pendingScroll = true;
      }
    }
    if (e.isComposing || e.keyCode === 229) return;

    const isAltGr = e.ctrlKey && e.altKey && !e.metaKey;
    const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;

    if (state.autoBracesEnabled && (noMod || isAltGr)) {
      const val = state.ta.value || '';
      const s = state.ta.selectionStart ?? val.length;
      const en = state.ta.selectionEnd ?? s;

      if (e.key === '{' || e.key === '}' || e.key === '^' || e.key === '_') {
        if (runEditorAutoChar(e.key)) {
          e.preventDefault();
          return;
        }
      }
      if (noMod && e.key === 'Backspace' && s === en && s > 0 && val[s - 1] === '{' && val[s] === '}' && !isEscapedAt(val, s - 1)) {
        e.preventDefault();
        previewState.lastEditWasDeletion = true;
        isApplyingAutoEdit = true;
        try {
          replaceRangePreservingUndo(state.ta, s - 1, s + 1, '', s - 1, s - 1);
        } finally {
          isApplyingAutoEdit = false;
        }
        afterEditorMutation();
        return;
      }
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const caretPos = (state.ta.selectionDirection === 'backward' ? state.ta.selectionStart : state.ta.selectionEnd) ?? state.ta.value.length;
      const fullRange = [{ type: 'math', start: 0, end: state.ta.value.length, contentStart: 0, contentEnd: state.ta.value.length }];
      const target = computeCtrlArrowTarget(state.ta.value, caretPos, dir, fullRange);
      if (target !== null && target !== caretPos) {
        e.preventDefault();
        if (e.shiftKey) {
          const anchor = state.ta.selectionDirection === 'backward' ? state.ta.selectionEnd : state.ta.selectionStart;
          state.ta.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? 'backward' : 'forward');
        } else {
          state.ta.setSelectionRange(target, target);
        }
        flushPreview();
        window.__refreshLatexCaret?.(true);
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.getModifierState?.('AltGraph') && e.key === 'Enter' && !window.mathglassDesktop?.isDesktop) {
      const insBtn = $('#insert-btn');
      if (insBtn) { e.preventDefault(); insBtn.click(); }
    }
  }, false, sig);

  wireAutocomplete(state.ta, sig);
  wireAutocomplete($('#notepad-input'), sig);
  initMobileKeyboard(ac);
}

/**
 * Inserts a LaTeX snippet into whichever editor (Editor or Notepad) is currently active.
 * Auto-wraps with `$ ... $` in Notepad when cursor is outside an existing math span.
 *
 * @param {string} before - Text placed before selection/caret.
 * @param {string} after - Text placed after selection/caret.
 * @returns {{ start: number, wrappedDollar: boolean, target: HTMLTextAreaElement | null }}
 */
export function insertSnippet(before, after) {
  const inNotepad = document.body.classList.contains('notepad-open');
  const npTa = inNotepad ? $('#notepad-input') : null;
  const target = npTa || state.ta;
  if (!target) return { start: 0, wrappedDollar: false, target: null };

  try { target.focus({ preventScroll: true }); } catch { target.focus(); }
  const s = target.selectionStart ?? target.value.length;
  const e = target.selectionEnd ?? target.value.length;
  const sel = target.value.slice(s, e);

  const shouldWrapDollar = Boolean(npTa) && isAutoDollarWrapEnabled() && !isCursorInsideKaTeX(target.value, s);
  const actualBefore = shouldWrapDollar ? '$' + before : before;
  const actualAfter = shouldWrapDollar ? after + '$' : after;
  const text = actualBefore + sel + actualAfter;

  let pos = s + actualBefore.length + sel.length + (shouldWrapDollar ? actualAfter.length : 0);
  if (!sel.length && actualAfter.length) pos = s + actualBefore.length;
  replaceRangePreservingUndo(target, s, e, text, pos, pos);

  const follow = Boolean(state.previewFollowEnabled);
  if (npTa) {
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.();
    set(KEYS.notepadText, target.value);
  } else {
    window.__draftUserEdited = true;
    if (follow) state.userScrolled = false;
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, target.value);
  }
  return { start: s, wrappedDollar: shouldWrapDollar, target };
}
