import { KEYS } from '../../core/constants.js';
import { $, on, rafThrottle } from '../../core/dom.js';
import { computeCtrlArrowTarget, replaceRangePreservingUndo } from '../../core/latex-nav.js';
import { set } from '../../core/storage.js';
import { state } from '../settings.js';
import { isAutoDollarWrapEnabled } from '../notepad/state.js';
import { isCursorInsideKaTeX } from '../notepad/tokenizer.js';
import { wireAutocomplete } from './autocomplete.js';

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
  let saveTimer = null;

  const scheduleDraftSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => set(KEYS.draft, state.ta.value), 200);
  };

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
    state.previewNavActive = false;
    if (!(state.ta.value || '').trim()) window.__renderPreview?.(false);
    pendingClickFocus = document.activeElement !== state.ta
      ? { top: state.ta.scrollTop, left: state.ta.scrollLeft, at: performance.now() }
      : null;
  }, true, sig);

  on(state.ta, 'input', () => {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    pendingScroll = follow;
    flushPreview();
    scheduleDraftSave();
  }, false, sig);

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
  on(document, 'selectionchange', () => {
    if (document.activeElement === state.ta) syncCursor();
  }, false, sig);

  on(state.ta, 'keydown', e => {
    if (NAV_KEYS.has(e.key) && state.previewFollowEnabled) {
      state.userScrolled = false;
      pendingScroll = true;
    }

    const isAltGr = e.ctrlKey && e.altKey && !e.metaKey;
    const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;

    if (state.autoBracesEnabled && (noMod || isAltGr)) {
      const val = state.ta.value || '';
      const s = state.ta.selectionStart ?? val.length;
      const en = state.ta.selectionEnd ?? s;
      const sel = val.slice(s, en);

      if (e.key === '{' && !isEscapedAt(val, s)) {
        e.preventDefault();
        replaceRangePreservingUndo(state.ta, s, en, `{${sel}}`, s + 1, s + 1 + sel.length);
        window.__draftUserEdited = true;
        pendingScroll = Boolean(state.previewFollowEnabled);
        flushPreview();
        window.__refreshSyntaxHighlight?.();
        scheduleDraftSave();
        return;
      }
      if (e.key === '}' && s === en && val[s] === '}' && !isEscapedAt(val, s)) {
        e.preventDefault();
        state.ta.setSelectionRange(s + 1, s + 1);
        if (state.previewFollowEnabled) pendingScroll = true;
        flushPreview();
        return;
      }
      if (noMod && e.key === 'Backspace' && s === en && s > 0 && val[s - 1] === '{' && val[s] === '}' && !isEscapedAt(val, s - 1)) {
        e.preventDefault();
        replaceRangePreservingUndo(state.ta, s - 1, s + 1, '', s - 1, s - 1);
        window.__draftUserEdited = true;
        pendingScroll = Boolean(state.previewFollowEnabled);
        flushPreview();
        window.__refreshSyntaxHighlight?.();
        scheduleDraftSave();
        return;
      }
      if ((e.key === '^' || e.key === '_') && !isEscapedAt(val, s) && (sel.length > 0 || val[s] !== '{')) {
        e.preventDefault();
        replaceRangePreservingUndo(state.ta, s, en, `${e.key}{${sel}}`, s + 2, s + 2 + sel.length);
        window.__draftUserEdited = true;
        pendingScroll = Boolean(state.previewFollowEnabled);
        flushPreview();
        window.__refreshSyntaxHighlight?.();
        scheduleDraftSave();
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
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !window.mathglassDesktop?.isDesktop) {
      const insBtn = $('#insert-btn');
      if (insBtn) { e.preventDefault(); insBtn.click(); }
    }
  }, false, sig);

  wireAutocomplete(state.ta, sig);
  wireAutocomplete($('#notepad-input'), sig);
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

  let ok = false;
  try { ok = document.execCommand('insertText', false, text); } catch { }
  if (!ok) {
    target.setRangeText(text, s, e, 'preserve');
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }

  let pos = s + actualBefore.length + sel.length + (shouldWrapDollar ? actualAfter.length : 0);
  if (!sel.length && actualAfter.length) pos = s + actualBefore.length;
  target.setSelectionRange(pos, pos);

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
    set(KEYS.draft, target.value);
  }
  return { start: s, wrappedDollar: shouldWrapDollar, target };
}
