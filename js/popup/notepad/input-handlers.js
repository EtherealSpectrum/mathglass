import { KEYS } from '../../core/constants.js';
import { $, on, rafThrottle } from '../../core/dom.js';
import { set } from '../../core/storage.js';
import {
  computeCtrlArrowTarget,
  extractAllMathRangesForNav,
  replaceRangePreservingUndo,
} from '../../core/latex-nav.js';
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
  let renderDebounceTimer = null;
  let saveTimer = null;

  const scheduleSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => set(KEYS.notepadText, ta.value), 200);
  };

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

  on(ta, 'input', e => {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    pendingScroll = follow;
    scheduleHybridRender(false, typeof e?.data === 'string' ? e.data.slice(-1) : '');
    scheduleSave();
  }, false, sig);

  on(ta, 'keydown', e => {
    if (NAV_KEYS.has(e.key) && state.previewFollowEnabled) {
      state.notepadUserScrolled = false;
      pendingNavScroll = true;
    }

    const val = ta.value || '';
    const s = ta.selectionStart ?? val.length;
    const en = ta.selectionEnd ?? s;
    const selText = val.slice(s, en);
    const caretPos = getActiveCursorPos(ta);
    const isAltGr = e.ctrlKey && e.altKey && !e.metaKey;
    const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;

    if (e.key === '$' && (noMod || isAltGr) && !isEscapedAt(val, s) && !findCodeTokenAt(val, s)) {
      const mathAtS = findMathTokenAt(val, s);
      if (s === en && mathAtS) {
        if (mathAtS.emptyInline && s === mathAtS.contentStart) {
          e.preventDefault();
          replaceRangePreservingUndo(ta, mathAtS.start, mathAtS.end, '$$$$', mathAtS.start + 2, mathAtS.start + 2);
          applyEditChange(true);
          return;
        }
        if (val[s] === '$') {
          e.preventDefault();
          const step = (mathAtS.closeDelim === '$$' && val[s + 1] === '$') ? 2 : 1;
          ta.setSelectionRange(s + step, s + step);
          if (state.previewFollowEnabled) { state.notepadUserScrolled = false; pendingNavScroll = true; }
          npState.lastCursorPos = -1;
          syncCursorMove();
          window.__refreshNotepadCaret?.();
          return;
        }
      } else if (!mathAtS) {
        e.preventDefault();
        if (en > s) {
          const delim = (selText.includes('\n') || /\\begin\{|\\\\/.test(selText)) ? '$$' : '$';
          replaceRangePreservingUndo(ta, s, en, `${delim}${selText}${delim}`, s + delim.length, s + delim.length + selText.length);
        } else {
          replaceRangePreservingUndo(ta, s, s, '$$', s + 1, s + 1);
        }
        applyEditChange(true);
        return;
      }
    }

    if (noMod && (e.key === 'Backspace' || e.key === 'Delete')) {
      const delMath = findMathTokenForRange(val, s, en);
      if (delMath) {
        if (!delMath.content.trim() && s >= delMath.contentStart && en <= delMath.contentEnd) {
          e.preventDefault();
          replaceRangePreservingUndo(ta, delMath.start, delMath.end, '', delMath.start, delMath.start);
          applyEditChange(true);
          return;
        }
        const delS = en > s ? s : (e.key === 'Backspace' ? s - 1 : s);
        const delE = en > s ? en : (e.key === 'Backspace' ? s : s + 1);
        if (delS >= delMath.contentStart && delE <= delMath.contentEnd && delE > delS) {
          const rem = (val.slice(delMath.contentStart, delS) + val.slice(delE, delMath.contentEnd)).trim();
          if (!rem) {
            e.preventDefault();
            replaceRangePreservingUndo(ta, delMath.start, delMath.end, '', delMath.start, delMath.start);
            applyEditChange(true);
            return;
          }
        }
      }
    }

    const inMath = isCursorInsideKaTeX(val, caretPos);
    if (state.autoBracesEnabled && inMath && (noMod || isAltGr)) {
      if ((e.key === '^' || e.key === '_') && !isEscapedAt(val, s) && (selText.length > 0 || val[s] !== '{')) {
        e.preventDefault();
        replaceRangePreservingUndo(ta, s, en, `${e.key}{${selText}}`, s + 2, s + 2 + selText.length);
        applyEditChange(false);
        return;
      }
      if (e.key === '{' && !isEscapedAt(val, s)) {
        e.preventDefault();
        replaceRangePreservingUndo(ta, s, en, `{${selText}}`, s + 1, s + 1 + selText.length);
        applyEditChange(false);
        return;
      }
      if (e.key === '}' && s === en && val[s] === '}' && !isEscapedAt(val, s)) {
        e.preventDefault();
        ta.setSelectionRange(s + 1, s + 1);
        if (state.previewFollowEnabled) { state.notepadUserScrolled = false; pendingNavScroll = true; }
        npState.lastCursorPos = -1;
        syncCursorMove();
        window.__refreshNotepadCaret?.();
        return;
      }
      if (noMod && e.key === 'Backspace' && s === en && s > 0 && val[s - 1] === '{' && val[s] === '}' && !isEscapedAt(val, s - 1)) {
        e.preventDefault();
        replaceRangePreservingUndo(ta, s - 1, s + 1, '', s - 1, s - 1);
        applyEditChange(false);
        return;
      }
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
    const plain = e.clipboardData?.getData('text/plain');
    if (typeof plain !== 'string' || !plain) return;
    const cleaned = plain.replace(/[\uFFF0-\uFFF5]/g, '');
    if (cleaned === plain) return;
    e.preventDefault();
    const s = ta.selectionStart ?? ta.value.length;
    const en = ta.selectionEnd ?? s;
    replaceRangePreservingUndo(ta, s, en, cleaned, s + cleaned.length, s + cleaned.length);
    applyEditChange(true);
  }, false, sig);

  for (const ev of ['keyup', 'mouseup', 'click', 'select', 'focus']) on(ta, ev, syncCursorMove, false, sig);
  on(document, 'selectionchange', () => { if (document.activeElement === ta) syncCursorMove(); }, false, sig);
  on(window, 'pagehide', () => set(KEYS.notepadText, ta.value), false, sig);

  bindNotepadPreviewPane(previewWrap, previewEl, ta, sig);
}
