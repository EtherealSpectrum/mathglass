import { KEYS } from '../../../core/constants.js';
import { computeTabJumpTarget, replaceRangePreservingUndo } from '../../../core/latex/index.js';
import { set } from '../../../core/storage.js';
import { state } from '../../settings/state.js';
import { focusTextareaNoScroll } from '../mobile-spacebar.js';
import { kbdState, pulseHaptic, getActiveEditable } from './state.js';

export function dispatchKeyDown(el, key) {
  if (!el || typeof el.dispatchEvent !== 'function') return false;
  try {
    const evt = typeof KeyboardEvent === 'function'
      ? new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      : { type: 'keydown', key, bubbles: true, cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    const notCanceled = el.dispatchEvent(evt);
    return !notCanceled || Boolean(evt.defaultPrevented);
  } catch {
    return false;
  }
}

export function dispatchInputEvent(el, inputType, data) {
  if (!el || typeof el.dispatchEvent !== 'function') return;
  try {
    const evt = typeof InputEvent === 'function'
      ? new InputEvent('input', { bubbles: true, inputType, data })
      : Object.assign(new Event('input', { bubbles: true }), { inputType, data });
    el.dispatchEvent(evt);
  } catch {
    try {
      const fallback = typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input' };
      fallback.inputType = inputType;
      fallback.data = data;
      el.dispatchEvent(fallback);
    } catch { }
  }
}

export function syncTargetAfterSimpleEdit(el) {
  if (!el) return;
  if (el.id === 'latex-input') {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, el.value);
  } else if (el.id === 'notepad-input') {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.(true);
    window.__refreshNotepadCounter?.();
    set(KEYS.notepadText, el.value);
  }
  kbdState.historyBridge?.sync?.();
}

export function insertCharacter(ch) {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if (ch === '\n') {
    if (dispatchKeyDown(target, 'Enter')) return true;
  } else if (dispatchKeyDown(target, ch)) {
    return true;
  }

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));

  if (typeof target.setRangeText === 'function') {
    target.setRangeText(ch, s, en, 'end');
  } else {
    target.value = val.slice(0, s) + ch + val.slice(en);
  }
  const nextPos = s + ch.length;
  try { target.setSelectionRange(nextPos, nextPos); } catch { }

  dispatchInputEvent(target, 'insertText', ch);
  syncTargetAfterSimpleEdit(target);
  return true;
}

export function insertSnippetKey(before, after = '') {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if ((target.id === 'latex-input' || target.id === 'notepad-input') && typeof window.__insertSnippet === 'function') {
    if ((target.id === 'notepad-input') === Boolean(document.body?.classList?.contains('notepad-open'))) {
      window.__insertSnippet(before, after);
      window.__closeLatexAutocomplete?.();
      kbdState.historyBridge?.sync?.();
      return true;
    }
  }

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  const sel = val.slice(s, en);
  const text = `${before}${sel}${after}`;
  const pos = !sel.length && after.length ? s + before.length : s + text.length;
  replaceRangePreservingUndo(target, s, en, text, pos, pos);
  syncTargetAfterSimpleEdit(target);
  return true;
}

export function performBackspace() {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if (dispatchKeyDown(target, 'Backspace')) return true;

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  if (s === 0 && en === 0) return false;

  let delStart = s;
  const delEnd = en;
  if (s === en) {
    delStart = s - 1;
    if (delStart > 0) {
      const low = val.charCodeAt(delStart);
      const high = val.charCodeAt(delStart - 1);
      if (low >= 0xDC00 && low <= 0xDFFF && high >= 0xD800 && high <= 0xDBFF) {
        delStart -= 1;
      }
    }
  }

  if (typeof target.setRangeText === 'function') {
    target.setRangeText('', delStart, delEnd, 'start');
  } else {
    target.value = val.slice(0, delStart) + val.slice(delEnd);
  }
  try { target.setSelectionRange(delStart, delStart); } catch { }
  dispatchInputEvent(target, 'deleteContentBackward', null);
  syncTargetAfterSimpleEdit(target);
  return true;
}

export function performSlotJump() {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);
  if (window.__isLatexAutocompleteOpen?.() && dispatchKeyDown(target, 'Tab')) return true;

  const val = target.value || '';
  const pos = target.selectionEnd ?? val.length;
  const next = computeTabJumpTarget(val, pos, 1);
  if (typeof next === 'number') {
    try { target.setSelectionRange(next, next); } catch { }
    window.__closeLatexAutocomplete?.();
    if (target.id === 'notepad-input') {
      window.__syncNotepadCursor?.();
      window.__refreshNotepadCaret?.(true);
    } else if (target.id === 'latex-input') {
      window.__renderPreview?.(Boolean(state.previewFollowEnabled));
      window.__refreshLatexCaret?.(true);
    }
    return true;
  }
  return false;
}

export function pasteClipboardText(clipText) {
  const clean = typeof clipText === 'string' ? clipText.replace(/[\uFFF0-\uFFF5]/g, '').replace(/\r\n?/g, '\n') : '';
  if (!clean) return false;
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);
  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  replaceRangePreservingUndo(target, s, en, clean, s + clean.length, s + clean.length, 'paste');
  syncTargetAfterSimpleEdit(target);
  pulseHaptic(4);
  kbdState.onCloseClipboard?.();
  return true;
}
