import { KEYS } from '../../core/constants.js';
import { $, on, rafThrottle } from '../../core/dom.js';
import { set } from '../../core/storage.js';
import {
  computeCtrlArrowTarget,
  extractAllMathRangesForNav,
  replaceRangePreservingUndo,
  applyPlainTextPasteEvent,
} from '../../core/latex-nav.js';
import { bindTextareaHistory, runWithHistoryCapture } from '../../core/text-history.js';
import { state } from '../settings.js';
import { npState, getActiveCursorPos, getSelectionBounds, isEscapedAt } from './state.js';
import { tokenizeHybridLatex, isCursorInsideKaTeX, findMathTokenAt, findMathTokenForRange, findCodeTokenAt } from './tokenizer.js';
import { renderHybridPreview } from './render.js';
import { findMatchedMathBlock, updateNotepadCursorTracking } from './cursor-sync.js';
import { bindNotepadPreviewPane } from './preview-pane.js';

const NAV_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * Initializes keyboard editing helpers (`$$` auto-wrap, `{}`/`^`/`_` auto-braces, `Ctrl+←/→` word nav),
 * read-only preview clipboard copy, error click-to-jump handlers, and scroll sync in the Notepad.
 *
 * @param {AbortController} ac
 * @returns {void}
 */
export function initNotepadInputs(ac) {
  const sig = ac.signal;
  const ta = $('#notepad-input');
  const previewWrap = $('#notepad-preview-wrap');
  const previewEl = $('#notepad-preview');
  if (!ta) return;

  let pendingScroll = false;
  let pendingNavScroll = false;
  let recentPointerAt = 0;
  let lastSelSig = '';
  let renderDebounceTimer = null;
  let saveTimer = null;

  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => set(KEYS.notepadText, ta.value), 200);
  };
  sig?.addEventListener('abort', () => {
    clearTimeout(saveTimer);
    clearTimeout(renderDebounceTimer);
  }, { once: true });

  const flushRenderNow = () => {
    clearTimeout(renderDebounceTimer);
    renderDebounceTimer = null;
    const shouldScroll = pendingScroll && Boolean(state.previewFollowEnabled);
    pendingScroll = false;
    renderHybridPreview(false, shouldScroll);
  };
  const rafRender = rafThrottle(flushRenderNow);
  const scheduleHybridRender = (immediate = false, forceChar = '') => {
    if (immediate || forceChar === '$' || forceChar === '}' || forceChar === '\n' || forceChar === ' ' || (ta.value || '').length <= 1800) {
      rafRender();
      return;
    }
    clearTimeout(renderDebounceTimer);
    renderDebounceTimer = setTimeout(flushRenderNow, 55);
  };

  const applyEditChange = (immediate = false, followOverride) => {
    const follow = typeof followOverride === 'boolean' ? followOverride : Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    pendingScroll = follow;
    scheduleHybridRender(immediate);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.();
    scheduleSave();
  };

  const syncCursorMove = rafThrottle(() => {
    if (pendingScroll) return;
    const shouldScrollReader = pendingNavScroll && Boolean(state.previewFollowEnabled);
    pendingNavScroll = false;
    const pos = getActiveCursorPos(ta);
    const sel = getSelectionBounds(ta);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const srcSame = ta.value === npState.lastRenderedSrc && isLight === npState.lastRenderedTheme;
    const selSame = sel.start === npState.lastSelStart && sel.end === npState.lastSelEnd;
    if (srcSame && selSame && pos === npState.lastCursorPos) return;

    if (srcSame && sel.active) {
      const blocks = previewEl ? previewEl.querySelectorAll('.np-math-display[data-np-cstart][data-np-cend], .np-math-inline[data-np-cstart][data-np-cend]') : [];
      let prevMathBlock = null, nextMathBlock = null;
      for (const b of blocks) {
        const cs = Number(b.getAttribute('data-np-cstart')), ce = Number(b.getAttribute('data-np-cend'));
        if (npState.lastSelEnd > npState.lastSelStart && npState.lastSelStart >= cs && npState.lastSelEnd <= ce) prevMathBlock = b;
        if (sel.start >= cs && sel.end <= ce) nextMathBlock = b;
      }
      const hadPlainSel = npState.lastSelEnd > npState.lastSelStart && !prevMathBlock;
      if (nextMathBlock && !hadPlainSel && (prevMathBlock === nextMathBlock || npState.lastSelStart === npState.lastSelEnd)) {
        updateNotepadCursorTracking(shouldScrollReader);
        return;
      }
    }

    if (srcSame && !sel.active && npState.lastSelEnd <= npState.lastSelStart) {
      const matchedMath = previewEl ? findMatchedMathBlock(previewEl, pos) : null;
      const prevWasMath = Boolean(npState.activeMathEl && npState.activeMathEl.isConnected);
      if (matchedMath) { updateNotepadCursorTracking(shouldScrollReader); return; }
      if (prevWasMath) { renderHybridPreview(true, shouldScrollReader); return; }
    }
    renderHybridPreview(true, shouldScrollReader);
  });

  let isApplyingAutoEdit = false;
  let suppressNextInputChar = '';
  let pendingBeforeInput = null;

  const runNotepadAutoChar = (ch, preSnap = null) => {
    if (ch !== '$' && ch !== '{' && ch !== '}' && ch !== '^' && ch !== '_') return false;
    const val = preSnap ? preSnap.value : (ta.value || '');
    const s = preSnap ? preSnap.s : (ta.selectionStart ?? val.length);
    const en = preSnap ? preSnap.en : (ta.selectionEnd ?? s);
    const selText = val.slice(s, en);
    const caretPos = preSnap ? en : getActiveCursorPos(ta);

    const applyReplaced = (start, end, replacement, ns, ne, immediate = false) => {
      isApplyingAutoEdit = true;
      try {
        if (preSnap) {
          runWithHistoryCapture(ta, () => {
            ta.value = val;
            replaceRangePreservingUndo(ta, start, end, replacement, ns, ne);
          }, 'programmatic');
        } else {
          replaceRangePreservingUndo(ta, start, end, replacement, ns, ne);
        }
      } finally {
        isApplyingAutoEdit = false;
      }
      applyEditChange(immediate);
    };

    const stepOver = nextPos => {
      isApplyingAutoEdit = true;
      try {
        if (preSnap) ta.value = val;
        ta.setSelectionRange(nextPos, nextPos);
      } finally {
        isApplyingAutoEdit = false;
      }
      if (state.previewFollowEnabled) { state.notepadUserScrolled = false; pendingNavScroll = true; }
      npState.lastCursorPos = -1;
      syncCursorMove();
      if (preSnap) window.__refreshSyntaxHighlight?.();
      window.__refreshNotepadCaret?.();
    };

    if (ch === '$' && !isEscapedAt(val, s) && !findCodeTokenAt(val, s)) {
      const mathAtS = findMathTokenAt(val, s);
      if (s === en && mathAtS) {
        if (mathAtS.emptyInline && s === mathAtS.contentStart) {
          applyReplaced(mathAtS.start, mathAtS.end, '$$$$', mathAtS.start + 2, mathAtS.start + 2, true);
          return true;
        }
        if (val[s] === '$') {
          const step = (mathAtS.closeDelim === '$$' && val[s + 1] === '$') ? 2 : 1;
          stepOver(s + step);
          return true;
        }
      } else if (!mathAtS) {
        if (en > s) {
          const delim = (selText.includes('\n') || /\\begin\{|\\\\/.test(selText)) ? '$$' : '$';
          applyReplaced(s, en, `${delim}${selText}${delim}`, s + delim.length, s + delim.length + selText.length, true);
        } else {
          applyReplaced(s, s, '$$', s + 1, s + 1, true);
        }
        return true;
      }
      return false;
    }

    const inMath = isCursorInsideKaTeX(val, caretPos);
    if (state.autoBracesEnabled && inMath) {
      if ((ch === '^' || ch === '_') && !isEscapedAt(val, s) && (selText.length > 0 || val[s] !== '{')) {
        applyReplaced(s, en, `${ch}{${selText}}`, s + 2, s + 2 + selText.length, false);
        return true;
      }
      if (ch === '{' && !isEscapedAt(val, s)) {
        applyReplaced(s, en, `{${selText}}`, s + 1, s + 1 + selText.length, false);
        return true;
      }
      if (ch === '}' && s === en && val[s] === '}' && !isEscapedAt(val, s)) {
        stepOver(s + 1);
        return true;
      }
    }
    return false;
  };

  on(ta, 'input', e => {
    const typed = typeof e?.data === 'string' ? e.data : '';
    const isImeInsert = e?.inputType === 'insertText' || e?.inputType === 'insertCompositionText';
    if (!isApplyingAutoEdit && isImeInsert && typed.length === 1) {
      if (suppressNextInputChar === typed) {
        suppressNextInputChar = '';
        e.__mgAutoPairHandled = true;
      } else if (typed === '$' || typed === '{' || typed === '}' || typed === '^' || typed === '_') {
        const curVal = ta.value || '';
        const pos = ta.selectionStart ?? curVal.length;
        const snap = pendingBeforeInput && pendingBeforeInput.data === typed
          ? pendingBeforeInput
          : (pos > 0 && curVal[pos - 1] === typed
            ? { value: curVal.slice(0, pos - 1) + curVal.slice(pos), s: pos - 1, en: pos - 1 }
            : null);
        pendingBeforeInput = null;
        if (snap && runNotepadAutoChar(typed, snap)) {
          e.__mgAutoPairHandled = true;
          return;
        }
      }
    }
    pendingBeforeInput = null;
    suppressNextInputChar = '';
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    pendingScroll = follow;
    scheduleHybridRender(false, typeof e?.data === 'string' ? e.data.slice(-1) : '');
    scheduleSave();
  }, false, sig);

  bindTextareaHistory(ta, {
    signal: sig,
    onRestore: () => {
      applyEditChange(true);
    },
  });

  on(ta, 'keydown', e => {
    if (NAV_KEYS.has(e.key) && state.previewFollowEnabled) {
      state.notepadUserScrolled = false;
      pendingNavScroll = true;
    }
    if (e.isComposing || e.keyCode === 229) return;

    const val = ta.value || '';
    const s = ta.selectionStart ?? val.length;
    const en = ta.selectionEnd ?? s;
    const caretPos = getActiveCursorPos(ta);
    const isAltGr = e.ctrlKey && e.altKey && !e.metaKey;
    const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;

    if ((noMod || isAltGr) && (e.key === '$' || e.key === '{' || e.key === '}' || e.key === '^' || e.key === '_')) {
      if (runNotepadAutoChar(e.key)) {
        e.preventDefault();
        return;
      }
    }

    if (noMod && (e.key === 'Backspace' || e.key === 'Delete')) {
      const delMath = findMathTokenForRange(val, s, en);
      if (delMath) {
        if (!delMath.content.trim() && s >= delMath.contentStart && en <= delMath.contentEnd) {
          e.preventDefault();
          isApplyingAutoEdit = true;
          try { replaceRangePreservingUndo(ta, delMath.start, delMath.end, '', delMath.start, delMath.start); } finally { isApplyingAutoEdit = false; }
          applyEditChange(true);
          return;
        }
        const delS = en > s ? s : (e.key === 'Backspace' ? s - 1 : s);
        const delE = en > s ? en : (e.key === 'Backspace' ? s : s + 1);
        if (delS >= delMath.contentStart && delE <= delMath.contentEnd && delE > delS) {
          const rem = (val.slice(delMath.contentStart, delS) + val.slice(delE, delMath.contentEnd)).trim();
          if (!rem) {
            e.preventDefault();
            isApplyingAutoEdit = true;
            try { replaceRangePreservingUndo(ta, delMath.start, delMath.end, '', delMath.start, delMath.start); } finally { isApplyingAutoEdit = false; }
            applyEditChange(true);
            return;
          }
        }
      }
    }

    const inMath = isCursorInsideKaTeX(val, caretPos);
    if (state.autoBracesEnabled && inMath && noMod && e.key === 'Backspace' && s === en && s > 0 && val[s - 1] === '{' && val[s] === '}' && !isEscapedAt(val, s - 1)) {
      e.preventDefault();
      isApplyingAutoEdit = true;
      try { replaceRangePreservingUndo(ta, s - 1, s + 1, '', s - 1, s - 1); } finally { isApplyingAutoEdit = false; }
      applyEditChange(false);
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const curPos = getActiveCursorPos(ta);
      const mathRanges = extractAllMathRangesForNav(tokenizeHybridLatex(ta.value));
      const target = computeCtrlArrowTarget(ta.value, curPos, dir, mathRanges);
      if (target !== null && target !== curPos) {
        e.preventDefault();
        if (e.shiftKey) {
          const anchor = ta.selectionDirection === 'backward' ? ta.selectionEnd : ta.selectionStart;
          ta.setSelectionRange(Math.min(anchor, target), Math.max(anchor, target), target < anchor ? 'backward' : 'forward');
        } else {
          ta.setSelectionRange(target, target);
        }
        npState.lastCursorPos = -1;
        syncCursorMove();
        window.__ensureNotepadCaretVisible?.();
        window.__refreshNotepadCaret?.();
      }
    }
  }, false, sig);

  on(ta, 'paste', e => {
    if (applyPlainTextPasteEvent(e, ta)) applyEditChange(true);
  }, false, sig);

  on(ta, 'beforeinput', e => {
    if (isApplyingAutoEdit) return;
    if (e.inputType === 'insertFromPaste') {
      if (applyPlainTextPasteEvent(e, ta)) applyEditChange(true);
      return;
    }
    const data = typeof e.data === 'string' ? e.data : '';
    if ((e.inputType === 'insertText' || e.inputType === 'insertCompositionText') && data.length === 1) {
      if (data === '$' || data === '{' || data === '}' || data === '^' || data === '_') {
        const val = ta.value || '';
        const s = ta.selectionStart ?? val.length;
        const en = ta.selectionEnd ?? s;
        pendingBeforeInput = { value: val, s, en, data };
        if (e.cancelable !== false && e.inputType === 'insertText' && runNotepadAutoChar(data)) {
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

  on(ta, 'pointerdown', () => {
    recentPointerAt = performance.now();
  }, true, sig);

  const flushNpSelSideEffects = rafThrottle(() => {
    if (document.activeElement !== ta) return;
    if (performance.now() - recentPointerAt > 180) {
      window.__ensureNotepadCaretVisible?.();
    }
    window.__updateLatexAutocompleteFor?.(ta);
  });

  for (const ev of ['keyup', 'mouseup', 'click', 'select', 'focus']) on(ta, ev, syncCursorMove, false, sig);
  on(document, 'selectionchange', () => {
    if (document.activeElement !== ta) return;
    const s = ta.selectionStart ?? 0;
    const en = ta.selectionEnd ?? s;
    const sigNow = `${s}:${en}:${(ta.value || '').length}`;
    if (sigNow !== lastSelSig) {
      lastSelSig = sigNow;
      if (performance.now() - recentPointerAt > 180 && state.previewFollowEnabled) {
        state.notepadUserScrolled = false;
        pendingNavScroll = true;
      }
      flushNpSelSideEffects();
    }
    syncCursorMove();
  }, false, sig);
  on(window, 'pagehide', () => set(KEYS.notepadText, ta.value), false, sig);

  if (typeof window !== 'undefined') {
    window.__syncNotepadCursor = () => {
      if (state.previewFollowEnabled) {
        state.notepadUserScrolled = false;
        pendingNavScroll = true;
      }
      npState.lastCursorPos = -1;
      syncCursorMove();
    };
  }

  bindNotepadPreviewPane(previewWrap, previewEl, ta, sig);
}
