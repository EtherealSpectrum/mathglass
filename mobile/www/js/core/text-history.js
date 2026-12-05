// Διαχείριση ιστορικού Αναίρεσης / Επανάληψης (Undo / Redo) ανά textarea,
// αξιόπιστη και σε Android WebView / κουμπιά αφής (ανεξάρτητη από browser execCommand undo),
// με συμπεριφορά πανομοιότυπη με το Σημειωματάριο (Notepad) των Windows 11.

const MAX_HISTORY_ENTRIES = 150;
const TYPING_COALESCE_MS = 4000;
const DELETE_COALESCE_MS = 1500;
const WORD_BREAK_CHARS = /[\s\\${}^_]/;
const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

const histories = new WeakMap();

function clampPos(val, pos) {
  const len = typeof val === 'string' ? val.length : 0;
  return Math.max(0, Math.min(len, Number.isFinite(pos) ? Math.trunc(pos) : len));
}

function getSnapshot(ta, kind = 'edit') {
  const value = ta?.value || '';
  const start = clampPos(value, ta?.selectionStart ?? value.length);
  const end = Math.max(start, clampPos(value, ta?.selectionEnd ?? start));
  return { value, start, end, at: Date.now(), kind };
}

function getOrCreateHistory(ta) {
  let hist = histories.get(ta);
  if (!hist) {
    const snap = getSnapshot(ta, 'init');
    hist = {
      entries: [{
        ...snap,
        undoStart: snap.start,
        undoEnd: snap.end,
        diff: null,
        navSeq: 0,
        breakOnly: false,
        breakChar: '',
      }],
      index: 0,
      listeners: new Set(),
      onRestore: null,
      isRestoring: false,
      suppressDepth: 0,
      navSeq: 0,
      pendingBefore: null,
      captureBefore: null,
    };
    histories.set(ta, hist);
  }
  return hist;
}

function emitHistoryChange(ta, hist) {
  const detail = {
    canUndo: hist.index > 0,
    canRedo: hist.index < hist.entries.length - 1,
  };
  for (const fn of hist.listeners) {
    try { fn(detail); } catch { }
  }
}

function focusNoScroll(ta) {
  if (!ta || typeof ta.focus !== 'function') return;
  try {
    if (typeof document !== 'undefined' && document.activeElement !== ta) {
      ta.focus({ preventScroll: true });
    }
  } catch {
    try { ta.focus(); } catch { }
  }
}

function classifyInputType(inputType) {
  switch (inputType) {
    case 'insertText':
    case 'insertCompositionText':
    case 'insertLineBreak':
      return 'typing-insert';
    case 'deleteContentBackward':
    case 'deleteWordBackward':
    case 'deleteSoftLineBackward':
    case 'deleteHardLineBackward':
      return 'typing-delete-back';
    case 'deleteContentForward':
    case 'deleteWordForward':
    case 'deleteSoftLineForward':
    case 'deleteHardLineForward':
      return 'typing-delete-fwd';
    case 'insertFromPaste':
    case 'insertFromDrop':
      return 'paste';
    case 'deleteByCut':
      return 'cut';
    default:
      return 'edit';
  }
}

/**
 * Computes minimal diff `[prefixLen, bLen - suffixLen)` -> `[prefixLen, aLen - suffixLen)`
 * between `beforeValue` and `afterValue`, anchored with `maxPrefixHint` to disambiguate
 * repeated characters (e.g., inserting or deleting `'a'` inside `"aaaa"`).
 */
export function computeTextDiff(beforeValue, afterValue, maxPrefixHint = null) {
  const bStr = String(beforeValue ?? '');
  const aStr = String(afterValue ?? '');
  const bLen = bStr.length;
  const aLen = aStr.length;
  const minLen = Math.min(bLen, aLen);

  let maxPrefix = minLen;
  if (typeof maxPrefixHint === 'number' && Number.isFinite(maxPrefixHint)) {
    maxPrefix = Math.max(0, Math.min(minLen, Math.trunc(maxPrefixHint)));
  }

  let prefixLen = 0;
  while (prefixLen < maxPrefix && bStr.charCodeAt(prefixLen) === aStr.charCodeAt(prefixLen)) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    bStr.charCodeAt(bLen - 1 - suffixLen) === aStr.charCodeAt(aLen - 1 - suffixLen)
  ) {
    suffixLen += 1;
  }

  return {
    prefixLen,
    suffixLen,
    deletedLen: bLen - prefixLen - suffixLen,
    insertedLen: aLen - prefixLen - suffixLen,
  };
}

/**
 * Fallback caret calculation when an edit was recorded without a matching pre-edit snapshot.
 */
export function computeUndoSelection(beforeValue, afterValue, kind = 'edit', maxPrefixHint = null) {
  const diff = computeTextDiff(beforeValue, afterValue, maxPrefixHint);
  let pos;
  if (kind === 'typing-delete-fwd') {
    pos = diff.prefixLen;
  } else if (diff.deletedLen > 0 && diff.insertedLen === 0) {
    pos = diff.prefixLen + diff.deletedLen;
  } else if (kind === 'paste' || kind === 'typing-insert' || diff.deletedLen === 0) {
    pos = diff.prefixLen;
  } else {
    pos = diff.prefixLen + diff.deletedLen;
  }
  pos = clampPos(beforeValue, pos);
  return { start: pos, end: pos, diff };
}

function getCoalesceCharMeta(prevValue, nextSnap, kind) {
  if (kind === 'typing-insert') {
    const ch = nextSnap.value[Math.max(0, nextSnap.start - 1)] || '';
    return {
      ch,
      isBreak: WORD_BREAK_CHARS.test(ch),
      isWhitespace: /\s/.test(ch),
    };
  }
  if (kind === 'typing-delete-back' || kind === 'typing-delete-fwd') {
    const ch = prevValue[nextSnap.start] || '';
    return {
      ch,
      isBreak: WORD_BREAK_CHARS.test(ch),
      isWhitespace: /\s/.test(ch),
    };
  }
  return { ch: '', isBreak: false, isWhitespace: false };
}

function shouldCoalesceTyping(prev, nextSnap, nextKind, hist, beforeHint) {
  if (!prev || prev.kind !== nextKind) return false;
  if (hist.navSeq !== prev.navSeq) return false;
  const maxGap = nextKind === 'typing-insert' ? TYPING_COALESCE_MS : DELETE_COALESCE_MS;
  if (nextSnap.at - prev.at > maxGap) return false;
  if (prev.start !== prev.end || nextSnap.start !== nextSnap.end) return false;

  // Never coalesce if the cursor moved away from the previous edit's ending position.
  if (beforeHint && beforeHint.value === prev.value) {
    if (beforeHint.start !== prev.start || beforeHint.end !== prev.end) return false;
  }

  const lenDiff = nextSnap.value.length - prev.value.length;

  if (nextKind === 'typing-insert') {
    if (lenDiff === 0 && nextSnap.start === prev.start) {
      // IME accent / dead-key composition update at the exact same caret position.
      return !prev.breakOnly;
    }
    if (lenDiff !== 1) return false;
    if (prev.start + 1 !== nextSnap.start) return false;
    const ch = nextSnap.value[Math.max(0, nextSnap.start - 1)] || '';
    const isBreak = WORD_BREAK_CHARS.test(ch);
    if (isBreak) {
      if (ch === '\n' || ch === '\r') return false;
      // Attach trailing spaces onto the word being typed, or group consecutive spaces together.
      if (ch === ' ' || ch === '\t') {
        return !prev.breakOnly || prev.breakChar === ch;
      }
      return false;
    }
    // Start a new undo step for the next word after whitespace.
    if (prev.breakOnly && /\s/.test(prev.breakChar)) return false;
    return true;
  }

  if (nextKind === 'typing-delete-back') {
    if (lenDiff !== -1) return false;
    if (prev.start - 1 !== nextSnap.start) return false;
    const deletedCh = prev.value[nextSnap.start] || '';
    const isBreak = WORD_BREAK_CHARS.test(deletedCh);
    if (isBreak) {
      return Boolean(prev.breakOnly && deletedCh === prev.breakChar && (deletedCh === ' ' || deletedCh === '\t'));
    }
    if (prev.breakOnly && /\s/.test(prev.breakChar)) return false;
    return true;
  }

  if (nextKind === 'typing-delete-fwd') {
    if (lenDiff !== -1) return false;
    if (prev.start !== nextSnap.start) return false;
    const deletedCh = prev.value[nextSnap.start] || '';
    const isBreak = WORD_BREAK_CHARS.test(deletedCh);
    if (isBreak) {
      return Boolean(prev.breakOnly && deletedCh === prev.breakChar && (deletedCh === ' ' || deletedCh === '\t'));
    }
    if (prev.breakOnly && /\s/.test(prev.breakChar)) return false;
    return true;
  }

  return false;
}

function resolveMaxPrefixHint(prev, snap, kind, beforeHint, isCoalescing, currentEntry) {
  if (isCoalescing) {
    if (kind === 'typing-delete-back' || kind === 'typing-delete-fwd') {
      return snap.start;
    }
    if (currentEntry?.diff) {
      return currentEntry.diff.prefixLen;
    }
  }
  if (beforeHint && beforeHint.value === prev.value) {
    if (kind === 'typing-delete-back') return snap.start;
    return Math.min(beforeHint.start, snap.start);
  }
  if (kind === 'typing-delete-back' || kind === 'typing-delete-fwd' || kind === 'cut') {
    return snap.start;
  }
  if ((kind === 'typing-insert' || kind === 'paste') && snap.value.length > prev.value.length) {
    return Math.max(0, snap.start - (snap.value.length - prev.value.length));
  }
  return null;
}

/**
 * Runs a programmatic edit block while preventing duplicate `input`-event history pushes,
 * then records a single clean snapshot afterwards.
 *
 * @template T
 * @param {HTMLTextAreaElement | null} ta
 * @param {() => T} fn
 * @param {string} [kind='programmatic']
 * @returns {T}
 */
export function runWithHistoryCapture(ta, fn, kind = 'programmatic') {
  if (!ta) return fn();
  const hist = getOrCreateHistory(ta);
  const isOuter = hist.suppressDepth === 0;
  if (isOuter && !hist.isRestoring) {
    hist.captureBefore = getSnapshot(ta, kind);
  }
  hist.suppressDepth += 1;
  try {
    return fn();
  } finally {
    hist.suppressDepth = Math.max(0, hist.suppressDepth - 1);
    if (hist.suppressDepth === 0) {
      const beforeHint = hist.captureBefore;
      hist.captureBefore = null;
      if (!hist.isRestoring) {
        recordTextareaHistory(ta, kind, beforeHint);
      }
    }
  }
}

/**
 * Records the current textarea value/selection onto its Undo/Redo stack.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {string} [kind='edit']
 * @param {{ value: string, start: number, end: number } | null} [beforeHint=null]
 * @returns {boolean} True if a snapshot was recorded or coalesced.
 */
export function recordTextareaHistory(ta, kind = 'edit', beforeHint = null) {
  if (!ta) return false;
  const hist = getOrCreateHistory(ta);
  if (hist.isRestoring || hist.suppressDepth > 0) return false;

  const resolvedKind = kind === 'typing' ? 'typing-insert' : kind;
  const snap = getSnapshot(ta, resolvedKind);
  const current = hist.entries[hist.index];
  if (current && current.value === snap.value) {
    return false;
  }

  if (hist.index < hist.entries.length - 1) {
    hist.entries = hist.entries.slice(0, hist.index + 1);
  }

  const effectiveBefore = beforeHint || hist.pendingBefore;
  const canCoalesce = hist.index > 0 && shouldCoalesceTyping(current, snap, resolvedKind, hist, effectiveBefore);

  if (canCoalesce) {
    const baseEntry = hist.entries[hist.index - 1];
    const maxPrefixHint = resolveMaxPrefixHint(baseEntry, snap, resolvedKind, effectiveBefore, true, current);
    const fallback = computeUndoSelection(baseEntry.value, snap.value, resolvedKind, maxPrefixHint);
    const undoStart = typeof current.undoStart === 'number' ? current.undoStart : fallback.start;
    const undoEnd = typeof current.undoEnd === 'number' ? current.undoEnd : fallback.end;
    const meta = getCoalesceCharMeta(current.value, snap, resolvedKind);
    hist.entries[hist.index] = {
      ...snap,
      kind: resolvedKind,
      undoStart,
      undoEnd,
      diff: fallback.diff,
      navSeq: hist.navSeq,
      breakOnly: meta.isBreak && (current.breakOnly || (resolvedKind === 'typing-insert' && (meta.ch === ' ' || meta.ch === '\t'))),
      breakChar: meta.isBreak ? meta.ch : '',
    };
  } else {
    const prevEntry = current || { value: '', start: 0, end: 0 };
    const maxPrefixHint = resolveMaxPrefixHint(prevEntry, snap, resolvedKind, effectiveBefore, false, null);
    const fallback = computeUndoSelection(prevEntry.value, snap.value, resolvedKind, maxPrefixHint);
    const hasExactBefore = Boolean(effectiveBefore && effectiveBefore.value === prevEntry.value);
    const undoStart = hasExactBefore ? clampPos(prevEntry.value, effectiveBefore.start) : fallback.start;
    const undoEnd = hasExactBefore ? Math.max(undoStart, clampPos(prevEntry.value, effectiveBefore.end)) : fallback.end;
    const meta = getCoalesceCharMeta(prevEntry.value, snap, resolvedKind);
    hist.entries.push({
      ...snap,
      kind: resolvedKind,
      undoStart,
      undoEnd,
      diff: fallback.diff,
      navSeq: hist.navSeq,
      breakOnly: meta.isBreak,
      breakChar: meta.isBreak ? meta.ch : '',
    });
    if (hist.entries.length > MAX_HISTORY_ENTRIES) {
      hist.entries.shift();
    }
    hist.index = hist.entries.length - 1;
  }

  hist.pendingBefore = null;
  emitHistoryChange(ta, hist);
  return true;
}

/**
 * Resets the Undo/Redo stack baseline to the current textarea value (e.g., after async draft restore).
 *
 * @param {HTMLTextAreaElement | null} ta
 * @returns {void}
 */
export function resetTextareaHistory(ta) {
  if (!ta) return;
  const hist = getOrCreateHistory(ta);
  const snap = getSnapshot(ta, 'init');
  hist.entries = [{
    ...snap,
    undoStart: snap.start,
    undoEnd: snap.end,
    diff: null,
    navSeq: hist.navSeq,
    breakOnly: false,
    breakChar: '',
  }];
  hist.index = 0;
  hist.pendingBefore = null;
  hist.captureBefore = null;
  emitHistoryChange(ta, hist);
}

/**
 * Returns `{ canUndo, canRedo }` for the given textarea.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @returns {{ canUndo: boolean, canRedo: boolean }}
 */
export function getTextareaHistoryState(ta) {
  if (!ta) return { canUndo: false, canRedo: false };
  const hist = getOrCreateHistory(ta);
  return {
    canUndo: hist.index > 0,
    canRedo: hist.index < hist.entries.length - 1,
  };
}

/**
 * Subscribes to Undo/Redo availability changes for a textarea.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {(state: { canUndo: boolean, canRedo: boolean }) => void} cb
 * @param {AbortSignal} [signal]
 * @returns {() => void}
 */
export function onTextareaHistoryChange(ta, cb, signal) {
  if (!ta || typeof cb !== 'function') return () => {};
  const hist = getOrCreateHistory(ta);
  hist.listeners.add(cb);
  cb(getTextareaHistoryState(ta));
  const unsub = () => hist.listeners.delete(cb);
  if (signal) signal.addEventListener('abort', unsub, { once: true });
  return unsub;
}

function applyHistoryEntry(ta, hist, value, selStart, selEnd, direction) {
  hist.isRestoring = true;
  hist.pendingBefore = null;
  try {
    focusNoScroll(ta);
    ta.value = value;
    const s = clampPos(value, selStart);
    const e = Math.max(s, clampPos(value, selEnd));
    try { ta.setSelectionRange(s, e); } catch { }
    try { hist.onRestore?.({ value, start: s, end: e }, direction); } catch { }
  } finally {
    hist.isRestoring = false;
  }
  emitHistoryChange(ta, hist);
}

/**
 * Undoes the last change on `ta`.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @returns {boolean}
 */
export function undoTextarea(ta) {
  if (!ta) return false;
  const hist = getOrCreateHistory(ta);
  if (hist.index <= 0) return false;
  const undoneEntry = hist.entries[hist.index];
  hist.index -= 1;
  const targetEntry = hist.entries[hist.index];
  const restoreStart = typeof undoneEntry.undoStart === 'number' ? undoneEntry.undoStart : targetEntry.start;
  const restoreEnd = typeof undoneEntry.undoEnd === 'number' ? undoneEntry.undoEnd : restoreStart;
  hist.navSeq += 1;
  applyHistoryEntry(ta, hist, targetEntry.value, restoreStart, restoreEnd, 'undo');
  return true;
}

/**
 * Redoes the previously undone change on `ta`.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @returns {boolean}
 */
export function redoTextarea(ta) {
  if (!ta) return false;
  const hist = getOrCreateHistory(ta);
  if (hist.index >= hist.entries.length - 1) return false;
  hist.index += 1;
  const targetEntry = hist.entries[hist.index];
  hist.navSeq += 1;
  applyHistoryEntry(ta, hist, targetEntry.value, targetEntry.start, targetEntry.end, 'redo');
  return true;
}

/**
 * Binds automatic input tracking and `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` shortcuts to a textarea.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {{ onRestore?: (entry: { value: string, start: number, end: number }, dir: 'undo' | 'redo') => void, signal?: AbortSignal }} [opts]
 * @returns {void}
 */
export function bindTextareaHistory(ta, opts = {}) {
  if (!ta) return;
  const hist = getOrCreateHistory(ta);
  if (typeof opts.onRestore === 'function') hist.onRestore = opts.onRestore;

  const sig = opts.signal;

  const onBeforeInput = e => {
    if (hist.isRestoring || hist.suppressDepth > 0) return;
    if (e?.inputType === 'historyUndo') {
      e.preventDefault?.();
      undoTextarea(ta);
      return;
    }
    if (e?.inputType === 'historyRedo') {
      e.preventDefault?.();
      redoTextarea(ta);
      return;
    }
    hist.pendingBefore = getSnapshot(ta, classifyInputType(e?.inputType));
  };

  const onInput = e => {
    if (e?.__mgAutoPairHandled) {
      hist.pendingBefore = null;
      return;
    }
    if (hist.isRestoring || hist.suppressDepth > 0) {
      hist.pendingBefore = null;
      return;
    }
    const kind = classifyInputType(e?.inputType);
    const beforeHint = hist.pendingBefore;
    hist.pendingBefore = null;
    recordTextareaHistory(ta, kind, beforeHint);
  };

  const onPointerDown = () => {
    hist.navSeq += 1;
    hist.pendingBefore = null;
  };

  const onKeyDown = e => {
    if (NAV_KEYS.has(e.key)) {
      hist.navSeq += 1;
      hist.pendingBefore = null;
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.keyCode === 229) return;
    const code = e.code;
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const isUndo = (code === 'KeyZ' || key === 'z' || key === 'ζ') && !e.shiftKey;
    const isRedo = (code === 'KeyY' || key === 'y' || key === 'υ') || ((code === 'KeyZ' || key === 'z' || key === 'ζ') && e.shiftKey);
    if (isUndo) {
      e.preventDefault?.();
      undoTextarea(ta);
    } else if (isRedo) {
      e.preventDefault?.();
      redoTextarea(ta);
    }
  };

  const listenerOpts = sig ? { signal: sig } : false;
  ta.addEventListener('beforeinput', onBeforeInput, sig ? { capture: true, signal: sig } : true);
  ta.addEventListener('input', onInput, listenerOpts);
  ta.addEventListener('pointerdown', onPointerDown, sig ? { capture: true, signal: sig } : true);
  ta.addEventListener('keydown', onKeyDown, listenerOpts);

  if (typeof window !== 'undefined') {
    window.__undoTextarea = target => undoTextarea(target);
    window.__redoTextarea = target => redoTextarea(target);
    window.__resetTextareaHistory = target => resetTextareaHistory(target);
    window.__getTextareaHistoryState = target => getTextareaHistoryState(target);
    window.__onTextareaHistoryChange = (target, cb, s) => onTextareaHistoryChange(target, cb, s);
  }
}
