// Διαχείριση ιστορικού Αναίρεσης / Επανάληψης (Undo / Redo) ανά textarea,
// αξιόπιστη και σε Android WebView / κουμπιά αφής (ανεξάρτητη από browser execCommand undo).

const MAX_HISTORY_ENTRIES = 150;
const TYPING_COALESCE_MS = 650;
const WORD_BREAK_CHARS = /[\s\\${}^_]/;

const histories = new WeakMap();

function getSnapshot(ta, kind = 'edit') {
  const value = ta?.value || '';
  const start = Math.max(0, Math.min(value.length, ta?.selectionStart ?? value.length));
  const end = Math.max(start, Math.min(value.length, ta?.selectionEnd ?? start));
  return { value, start, end, at: Date.now(), kind };
}

function getOrCreateHistory(ta) {
  let hist = histories.get(ta);
  if (!hist) {
    hist = {
      entries: [getSnapshot(ta, 'init')],
      index: 0,
      listeners: new Set(),
      onRestore: null,
      isRestoring: false,
      suppressDepth: 0,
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

function shouldCoalesceTyping(prev, next) {
  if (!prev || prev.kind !== 'typing' || next.kind !== 'typing') return false;
  if (next.at - prev.at > TYPING_COALESCE_MS) return false;
  const lenDiff = next.value.length - prev.value.length;
  if (Math.abs(lenDiff) !== 1) return false;

  if (lenDiff === 1) {
    const ch = next.value[Math.max(0, next.start - 1)] || '';
    if (WORD_BREAK_CHARS.test(ch)) return false;
    return prev.start + 1 === next.start && prev.start === prev.end && next.start === next.end;
  }

  // Single-char backspace or delete
  const deletedIdx = next.start;
  const deletedCh = prev.value[deletedIdx] || '';
  if (WORD_BREAK_CHARS.test(deletedCh)) return false;
  return (prev.start - 1 === next.start || prev.start === next.start) && prev.start === prev.end && next.start === next.end;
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
  hist.suppressDepth += 1;
  try {
    return fn();
  } finally {
    hist.suppressDepth = Math.max(0, hist.suppressDepth - 1);
    if (hist.suppressDepth === 0 && !hist.isRestoring) {
      recordTextareaHistory(ta, kind);
    }
  }
}

/**
 * Records the current textarea value/selection onto its Undo/Redo stack.
 *
 * @param {HTMLTextAreaElement | null} ta
 * @param {string} [kind='edit']
 * @returns {boolean} True if a snapshot was recorded or coalesced.
 */
export function recordTextareaHistory(ta, kind = 'edit') {
  if (!ta) return false;
  const hist = getOrCreateHistory(ta);
  if (hist.isRestoring || hist.suppressDepth > 0) return false;

  const snap = getSnapshot(ta, kind);
  const current = hist.entries[hist.index];
  if (current && current.value === snap.value) {
    return false;
  }

  if (hist.index < hist.entries.length - 1) {
    hist.entries = hist.entries.slice(0, hist.index + 1);
  }

  if (shouldCoalesceTyping(current, snap) && hist.index > 0) {
    hist.entries[hist.index] = snap;
  } else {
    hist.entries.push(snap);
    if (hist.entries.length > MAX_HISTORY_ENTRIES) {
      hist.entries.shift();
    }
    hist.index = hist.entries.length - 1;
  }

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
  hist.entries = [getSnapshot(ta, 'init')];
  hist.index = 0;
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

function applyHistoryEntry(ta, hist, entry, direction) {
  hist.isRestoring = true;
  try {
    focusNoScroll(ta);
    ta.value = entry.value;
    try { ta.setSelectionRange(entry.start, entry.end); } catch { }
    try { hist.onRestore?.(entry, direction); } catch { }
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
  hist.index -= 1;
  applyHistoryEntry(ta, hist, hist.entries[hist.index], 'undo');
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
  applyHistoryEntry(ta, hist, hist.entries[hist.index], 'redo');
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
  const onInput = e => {
    if (e?.__mgAutoPairHandled) return;
    if (hist.isRestoring || hist.suppressDepth > 0) return;
    const isTyping = e?.inputType === 'insertText' || e?.inputType === 'deleteContentBackward' || e?.inputType === 'deleteContentForward';
    recordTextareaHistory(ta, isTyping ? 'typing' : 'edit');
  };

  const onKeyDown = e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.keyCode === 229) return;
    const code = e.code;
    const key = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const isUndo = (code === 'KeyZ' || key === 'z') && !e.shiftKey;
    const isRedo = (code === 'KeyY' || key === 'y') || ((code === 'KeyZ' || key === 'z') && e.shiftKey);
    if (isUndo) {
      e.preventDefault?.();
      undoTextarea(ta);
    } else if (isRedo) {
      e.preventDefault?.();
      redoTextarea(ta);
    }
  };

  ta.addEventListener('input', onInput, sig ? { signal: sig } : false);
  ta.addEventListener('keydown', onKeyDown, sig ? { signal: sig } : false);

  if (typeof window !== 'undefined') {
    window.__undoTextarea = target => undoTextarea(target);
    window.__redoTextarea = target => redoTextarea(target);
    window.__resetTextareaHistory = target => resetTextareaHistory(target);
    window.__getTextareaHistoryState = target => getTextareaHistoryState(target);
    window.__onTextareaHistoryChange = (target, cb, s) => onTextareaHistoryChange(target, cb, s);
  }
}
