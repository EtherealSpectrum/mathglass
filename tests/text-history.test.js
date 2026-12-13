import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  bindTextareaHistory,
  undoTextarea,
  redoTextarea,
  resetTextareaHistory,
  runWithHistoryCapture,
  computeTextDiff,
  computeUndoSelection,
} from '../js/core/text-history.js';
import { replaceRangePreservingUndo, applyPlainTextPasteEvent } from '../js/core/latex/replace-undo.js';

function createMockTextarea(initialValue = '', selStart = initialValue.length, selEnd = selStart) {
  const listeners = new Map();
  const ta = {
    value: initialValue,
    selectionStart: selStart,
    selectionEnd: selEnd,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    setSelectionRange(s, e) {
      this.selectionStart = Math.max(0, Math.min(this.value.length, s));
      this.selectionEnd = Math.max(this.selectionStart, Math.min(this.value.length, e));
    },
    setRangeText(replacement, start, end, mode = 'preserve') {
      const before = this.value.slice(0, start);
      const after = this.value.slice(end);
      this.value = before + replacement + after;
      if (mode === 'start') this.setSelectionRange(start, start);
      else if (mode === 'end') this.setSelectionRange(start + replacement.length, start + replacement.length);
    },
    focus() {},
    dispatchEvent(ev) {
      const list = listeners.get(ev.type) || [];
      for (const fn of list) fn(ev);
    },
    emit(type, ev = {}) {
      const event = { type, preventDefault() {}, ...ev };
      this.dispatchEvent(event);
      return event;
    },
  };
  return ta;
}

function simulateUserType(ta, text) {
  for (const ch of text) {
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    ta.emit('beforeinput', { inputType: 'insertText', data: ch });
    ta.value = ta.value.slice(0, s) + ch + ta.value.slice(e);
    ta.setSelectionRange(s + ch.length, s + ch.length);
    ta.emit('input', { inputType: 'insertText', data: ch });
  }
}

function simulateBackspace(ta, count = 1) {
  for (let i = 0; i < count; i++) {
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    ta.emit('beforeinput', { inputType: 'deleteContentBackward' });
    if (e > s) {
      ta.value = ta.value.slice(0, s) + ta.value.slice(e);
      ta.setSelectionRange(s, s);
    } else if (s > 0) {
      ta.value = ta.value.slice(0, s - 1) + ta.value.slice(s);
      ta.setSelectionRange(s - 1, s - 1);
    }
    ta.emit('input', { inputType: 'deleteContentBackward' });
  }
}

function simulateForwardDelete(ta, count = 1) {
  for (let i = 0; i < count; i++) {
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    ta.emit('beforeinput', { inputType: 'deleteContentForward' });
    if (e > s) {
      ta.value = ta.value.slice(0, s) + ta.value.slice(e);
      ta.setSelectionRange(s, s);
    } else if (s < ta.value.length) {
      ta.value = ta.value.slice(0, s) + ta.value.slice(s + 1);
      ta.setSelectionRange(s, s);
    }
    ta.emit('input', { inputType: 'deleteContentForward' });
  }
}

function pressCtrlZ(ta, shiftKey = false) {
  let prevented = false;
  ta.emit('keydown', {
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey,
    isComposing: false,
    code: 'KeyZ',
    key: 'z',
    preventDefault() { prevented = true; },
  });
  return prevented;
}

test('Ctrl+Z after deleting text matches Windows 11 Notepad for Backspace, Delete, and selection delete', () => {
  const ta = createMockTextarea('hello world', 11, 11);
  bindTextareaHistory(ta);

  // Single-char Backspace at end places cursor right after the restored char
  simulateBackspace(ta, 1);
  assert.equal(ta.value, 'hello worl');
  assert.equal(ta.selectionStart, 10);
  assert.equal(pressCtrlZ(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 11);
  assert.equal(ta.selectionEnd, 11);

  // Multi-char Backspace ("world") restores "world" and puts cursor at end (11)
  ta.emit('pointerdown');
  ta.setSelectionRange(11, 11);
  simulateBackspace(ta, 5);
  assert.equal(ta.value, 'hello ');
  assert.equal(ta.selectionStart, 6);

  // Move cursor elsewhere with arrow keys (must not affect undo target)
  ta.emit('keydown', { key: 'ArrowLeft' });
  ta.setSelectionRange(0, 0);

  assert.equal(pressCtrlZ(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 11);
  assert.equal(ta.selectionEnd, 11);

  // Forward Delete from before "world" (index 6) restores text and keeps cursor at 6
  ta.emit('pointerdown');
  ta.setSelectionRange(6, 6);
  simulateForwardDelete(ta, 5);
  assert.equal(ta.value, 'hello ');
  assert.equal(ta.selectionStart, 6);

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 6);
  assert.equal(ta.selectionEnd, 6);

  // Selection delete ("hello" 0..5) restores text and selection 0..5
  ta.emit('pointerdown');
  ta.setSelectionRange(0, 5);
  simulateForwardDelete(ta, 1);
  assert.equal(ta.value, ' world');
  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 0);
  assert.equal(ta.selectionEnd, 5);
});

test('Ctrl+Z after typing erases typed word/run and returns cursor to where typing began', () => {
  const ta = createMockTextarea('alpha beta', 10, 10);
  bindTextareaHistory(ta);

  // Click at index 6 (before "beta") and type "gamma"
  ta.emit('pointerdown');
  ta.setSelectionRange(6, 6);
  simulateUserType(ta, 'gamma');
  assert.equal(ta.value, 'alpha gammabeta');
  assert.equal(ta.selectionStart, 11);

  // Move cursor to end with arrow keys
  ta.emit('keydown', { key: 'End' });
  ta.setSelectionRange(15, 15);

  // Undo should erase "gamma" and place cursor at 6 (not 10 and not 15)
  assert.equal(pressCtrlZ(ta), true);
  assert.equal(ta.value, 'alpha beta');
  assert.equal(ta.selectionStart, 6);
  assert.equal(ta.selectionEnd, 6);

  // Redo should restore "gamma" and move cursor to 11
  assert.equal(redoTextarea(ta), true);
  assert.equal(ta.value, 'alpha gammabeta');
  assert.equal(ta.selectionStart, 11);

  // Typing "hello world" undoes word-by-word: "world", then "hello "
  const ta2 = createMockTextarea('', 0, 0);
  bindTextareaHistory(ta2);
  simulateUserType(ta2, 'hello world');
  assert.equal(ta2.value, 'hello world');
  assert.equal(undoTextarea(ta2), true);
  assert.equal(ta2.value, 'hello ');
  assert.equal(ta2.selectionStart, 6);
  assert.equal(undoTextarea(ta2), true);
  assert.equal(ta2.value, '');
  assert.equal(ta2.selectionStart, 0);
});

test('Ctrl+Z after paste removes pasted text and restores caret or selection', () => {
  const ta = createMockTextarea('hello world', 11, 11);
  bindTextareaHistory(ta);

  // Click at index 0 and paste "NEW "
  ta.emit('pointerdown');
  ta.setSelectionRange(0, 0);
  const pasted = applyPlainTextPasteEvent({
    clipboardData: { getData: type => (type === 'text/plain' ? 'NEW ' : '') },
    preventDefault() {},
  }, ta);
  assert.equal(pasted, true);
  assert.equal(ta.value, 'NEW hello world');
  assert.equal(ta.selectionStart, 4);

  // Move cursor elsewhere
  ta.emit('pointerdown');
  ta.setSelectionRange(15, 15);

  assert.equal(pressCtrlZ(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 0);
  assert.equal(ta.selectionEnd, 0);

  // Paste over selection ("world" 6..11 -> "mars") restores "world" selected (6..11)
  ta.emit('pointerdown');
  ta.setSelectionRange(6, 11);
  replaceRangePreservingUndo(ta, 6, 11, 'mars', 10, 10, 'paste');
  assert.equal(ta.value, 'hello mars');

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'hello world');
  assert.equal(ta.selectionStart, 6);
  assert.equal(ta.selectionEnd, 11);
});

test('Cursor-only movement is ignored by Ctrl+Z and prevents unintended coalescing across moves', () => {
  const ta = createMockTextarea('abc', 3, 3);
  bindTextareaHistory(ta);

  simulateUserType(ta, 'd');
  assert.equal(ta.value, 'abcd');

  // Arrow moves alone do not create undo entries
  ta.emit('keydown', { key: 'ArrowLeft' });
  ta.setSelectionRange(3, 3);
  ta.emit('keydown', { key: 'ArrowRight' });
  ta.setSelectionRange(4, 4);

  // Typing 'e' after cursor navigation starts a distinct undo step
  simulateUserType(ta, 'e');
  assert.equal(ta.value, 'abcde');

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'abcd');
  assert.equal(ta.selectionStart, 4);

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'abc');
  assert.equal(ta.selectionStart, 3);

  // Further Ctrl+Z when no edits remain returns false and leaves cursor untouched
  ta.setSelectionRange(1, 1);
  assert.equal(undoTextarea(ta), false);
  assert.equal(ta.selectionStart, 1);
});

test('Typing followed by immediate backspace does not coalesce insertion and deletion', () => {
  const ta = createMockTextarea('', 0, 0);
  bindTextareaHistory(ta);

  simulateUserType(ta, 'abc');
  assert.equal(ta.value, 'abc');
  simulateBackspace(ta, 1);
  assert.equal(ta.value, 'ab');

  // First Ctrl+Z restores 'c' with cursor at 3 (after 'c')
  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'abc');
  assert.equal(ta.selectionStart, 3);

  // Second Ctrl+Z removes 'abc' with cursor at 0
  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, '');
  assert.equal(ta.selectionStart, 0);
});

test('Repeated character edits disambiguate cursor position accurately', () => {
  const ta = createMockTextarea('aaaa', 4, 4);
  bindTextareaHistory(ta);

  ta.emit('pointerdown');
  ta.setSelectionRange(1, 1);
  simulateUserType(ta, 'aa');
  assert.equal(ta.value, 'aaaaaa');
  assert.equal(ta.selectionStart, 3);

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'aaaa');
  assert.equal(ta.selectionStart, 1);

  ta.emit('pointerdown');
  ta.setSelectionRange(1, 1);
  simulateForwardDelete(ta, 2);
  assert.equal(ta.value, 'aa');

  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'aaaa');
  assert.equal(ta.selectionStart, 1);

  ta.emit('pointerdown');
  ta.setSelectionRange(2, 2);
  simulateBackspace(ta, 1);
  assert.equal(ta.value, 'aaa');
  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'aaaa');
  assert.equal(ta.selectionStart, 2);

  ta.setSelectionRange(4, 4);
  resetTextareaHistory(ta);
  runWithHistoryCapture(ta, () => {
    ta.value = '';
    ta.setSelectionRange(0, 0);
  }, 'programmatic');
  assert.equal(undoTextarea(ta), true);
  assert.equal(ta.value, 'aaaa');
  assert.equal(ta.selectionStart, 4);

  const d = computeTextDiff('aaaa', 'aaaaa', 1);
  assert.equal(d.prefixLen, 1);
  assert.equal(d.suffixLen, 3);
  const u = computeUndoSelection('aaaa', 'aaaaa', 'typing-insert', 1);
  assert.equal(u.start, 1);
});

test('Desktop and mobile bundles stay synced with updated text-history modules', () => {
  const files = [
    'js/core/text-history.js',
    'js/core/latex/replace-undo.js',
    'js/popup/editor/clipboard/storage.js',
    'js/popup/editor/clipboard/dom.js',
    'js/popup/editor/clipboard/index.js',
    'js/popup/editor/mobile-keyboard/constants.js',
    'js/popup/editor/mobile-keyboard/state.js',
    'js/popup/editor/mobile-keyboard/edit-actions.js',
    'js/popup/editor/mobile-keyboard/prefs.js',
    'js/popup/editor/mobile-keyboard/dom-builder.js',
    'js/popup/editor/mobile-keyboard/touch-controller.js',
    'js/popup/editor/mobile-keyboard/index.js',
    'js/popup/editor/mobile-spacebar.js',
    'js/popup/editor/input-handlers.js',
    'js/popup/notepad/input-handlers.js',
    'js/popup/shortcuts/dispatch.js',
  ];
  const root = process.cwd();
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    const desk = fs.readFileSync(path.join(root, 'desktop/.bundle/web', rel), 'utf8');
    const mob = fs.readFileSync(path.join(root, 'mobile/www', rel), 'utf8');
    assert.equal(desk, src, `Desktop bundle mismatch for ${rel}`);
    assert.equal(mob, src, `Mobile bundle mismatch for ${rel}`);
  }
});
