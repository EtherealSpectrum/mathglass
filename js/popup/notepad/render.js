import { $, clamp } from '../../core/dom.js';
import { translateLatexErrorToGreek, extractLatexErrorPosition } from '../../core/errors.js';
import { renderToString as renderMathToString, getEngine } from '../../core/math-engine.js';
import { state } from '../settings.js';
import { renderPartialLatexHtml, renderLatexWithCaret } from '../preview.js';
import { npState, escHtml, getActiveCursorPos, getSelectionBounds } from './state.js';
import { tokenizeHybridLatex } from './tokenizer.js';
import { annotateTextOffsets, applyBbcodeTags, CARET_MARK, SEL_START_MARK, SEL_END_MARK } from './render-bbcode.js';
import { applyPlainSelectionHighlight, updateNotepadCursorTracking } from './cursor-sync.js';

function buildErrorHtml(rawMath, partialHtml, err, contentStart = 0, displayMode = true) {
  const leadLen = rawMath.length - rawMath.trimStart().length;
  const errText = escHtml(translateLatexErrorToGreek(err));
  const errPos = extractLatexErrorPosition(err, rawMath.slice(leadLen));
  const hasPos = errPos !== null;
  const absPos = hasPos ? clamp(contentStart + leadLen + errPos, contentStart, contentStart + rawMath.length) : contentStart;
  const errMsgHtml = hasPos
    ? `<div class="preview-error-msg is-clickable" data-err-pos="${absPos}" title="Κλικ για μετάβαση στο σημείο σφάλματος">${errText}<span class="preview-error-jump"> (κλικ για μετάβαση)</span></div>`
    : `<div class="preview-error-msg">${errText}</div>`;
  const partialBlock = partialHtml
    ? `<div class="preview-partial-wrap"><div class="preview-partial-math">${partialHtml}</div></div>`
    : '';
  const tag = displayMode ? 'div' : 'span';
  return `<${tag} class="np-math-error-block">${partialBlock}${errMsgHtml}</${tag}>`;
}

/**
 * Renders a single KaTeX math block (`$...$`, `$$...$$`, `[tex]...[/tex]`) for the Notepad preview.
 * On syntax error, emits partial highlighted rendering alongside an inline `.preview-error-msg`
 * carrying `data-err-pos` for click-to-jump navigation (matching the main Editor's error UI).
 *
 * @param {string} rawMath - Raw LaTeX expression inside delimiters.
 * @param {boolean} displayMode - Whether to render in KaTeX display mode.
 * @param {boolean} isLight - Whether light theme is active.
 * @param {number | null} [cursorOffset=null] - Local caret offset inside `rawMath`, or `null`.
 * @param {number} [contentStart=0] - Absolute start offset of `rawMath` inside the Notepad textarea.
 * @returns {string} Rendered HTML string.
 */
export function renderMathWithErrors(rawMath, displayMode, isLight, cursorOffset = null, contentStart = 0) {
  const inner = String(rawMath || '').trim();
  if (!inner) return '';

  if (typeof cursorOffset === 'number') {
    const res = renderLatexWithCaret(rawMath, cursorOffset, false, displayMode, isLight);
    if (res.ok) return res.html;
    return buildErrorHtml(rawMath, res.html, res.error, contentStart, displayMode);
  }

  const cacheKey = `${getEngine()}:${displayMode ? '1' : '0'}:${isLight ? 'L' : 'D'}:${contentStart}:${inner}`;
  const cached = npState.mathHtmlCache.get(cacheKey);
  if (typeof cached === 'string') return cached;

  let html;
  try {
    html = renderMathToString(inner, { throwOnError: true, displayMode });
  } catch (err) {
    const partial = renderPartialLatexHtml(rawMath, err, false, displayMode, isLight);
    html = buildErrorHtml(rawMath, partial, err, contentStart, displayMode);
  }
  if (npState.mathHtmlCache.size > 250) {
    npState.mathHtmlCache.delete(npState.mathHtmlCache.keys().next().value);
  }
  npState.mathHtmlCache.set(cacheKey, html);
  return html;
}

/**
 * Converts hybrid phpBB + LaTeX source text into rendered HTML for the Notepad live preview.
 *
 * @param {string} input
 * @param {boolean} isLight
 * @param {{ trackCursor?: boolean, caretOffset?: number | null, selection?: { start: number, end: number } | null }} [options]
 * @returns {string}
 */
export function renderPhpbbHtml(input, isLight, options = {}) {
  const { trackCursor = false, caretOffset = null, selection = null } = options;
  const hasSelection = Boolean(selection && selection.end > selection.start);
  const tokens = tokenizeHybridLatex(input);
  const slots = [];
  let combined = '';

  for (const tok of tokens) {
    if (tok.type === 'code') {
      const idx = slots.length;
      const trimmed = tok.content.trim();
      let codeInnerHtml = escHtml(trimmed);
      if (hasSelection && selection.start < tok.end && selection.end > tok.start) {
        const leadWs = tok.content.length - tok.content.trimStart().length;
        const cs = clamp(selection.start - (tok.start + 6) - leadWs, 0, trimmed.length);
        const ce = clamp(selection.end - (tok.start + 6) - leadWs, 0, trimmed.length);
        if (ce > cs) {
          codeInnerHtml = escHtml(trimmed.slice(0, cs)) + SEL_START_MARK + escHtml(trimmed.slice(cs, ce)) + SEL_END_MARK + escHtml(trimmed.slice(ce));
        }
      } else if (trackCursor && typeof caretOffset === 'number' && caretOffset >= tok.start && caretOffset <= tok.end) {
        const leadWs = tok.content.length - tok.content.trimStart().length;
        const innerCaret = clamp(caretOffset - (tok.start + 6) - leadWs, 0, trimmed.length);
        codeInnerHtml = escHtml(trimmed.slice(0, innerCaret)) + CARET_MARK + escHtml(trimmed.slice(innerCaret));
      }
      slots.push(`<pre class="phpbb-code" data-np-start="${tok.start}" data-np-end="${tok.end}">${codeInnerHtml}</pre>`);
      combined += `@@NP_SLOT_${idx}@@`;
    } else if (tok.type === 'text') {
      const localCaret = (!hasSelection && trackCursor && typeof caretOffset === 'number' && caretOffset >= tok.start && caretOffset <= tok.end)
        ? (caretOffset - tok.start) : null;
      const localSel = (hasSelection && selection.start < tok.end && selection.end > tok.start)
        ? { start: clamp(selection.start - tok.start, 0, tok.content.length), end: clamp(selection.end - tok.start, 0, tok.content.length) }
        : null;
      const textWithMarkers = (trackCursor || localSel) ? annotateTextOffsets(tok.content, tok.start, localCaret, localSel) : tok.content;
      combined += escHtml(textWithMarkers.replace(/\\\$/g, '$'));
    } else {
      const idx = slots.length;
      const inner = tok.content.trim();
      let rendered;
      if (inner) {
        rendered = renderMathWithErrors(tok.content, tok.display, isLight, null, tok.contentStart);
      } else {
        const showEmptyCaret = !hasSelection && trackCursor && typeof caretOffset === 'number' && caretOffset >= tok.contentStart && caretOffset <= tok.contentEnd;
        rendered = `<span class="np-math-empty-box" aria-label="Κενή εξίσωση">${showEmptyCaret ? CARET_MARK : '\u200b'}</span>`;
      }
      const attrs = `data-np-start="${tok.start}" data-np-end="${tok.end}" data-np-cstart="${tok.contentStart}" data-np-cend="${tok.contentEnd}" data-np-display="${tok.display ? '1' : '0'}"`;
      slots.push(tok.display ? `<div class="np-math-display" ${attrs}>${rendered}</div>` : `<span class="np-math-inline" ${attrs}>${rendered}</span>`);
      combined += `@@NP_SLOT_${idx}@@`;
    }
  }

  return applyBbcodeTags(combined, slots, { trackCursor, hasSelection, caretOffset });
}

/**
 * Renders the Notepad hybrid phpBB + KaTeX preview and schedules cursor/scroll tracking.
 * @param {boolean} [force=false]
 * @param {boolean} [shouldScroll=false]
 * @param {boolean} [forceScroll=false]
 * @returns {void}
 */
export function renderHybridPreview(force = false, shouldScroll = false, forceScroll = false) {
  const inputEl = $('#notepad-input');
  const previewEl = $('#notepad-preview');
  const previewWrap = $('#notepad-preview-wrap');
  if (!inputEl || !previewEl) return;

  const src = inputEl.value;
  const cursorPos = getActiveCursorPos(inputEl);
  const sel = getSelectionBounds(inputEl);
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const follow = Boolean(forceScroll) || (Boolean(shouldScroll) && Boolean(state.previewFollowEnabled) && !state.notepadUserScrolled);
  const prevWrapLeft = previewWrap ? previewWrap.scrollLeft : 0;
  const prevWrapTop = previewWrap ? previewWrap.scrollTop : 0;

  const curEngine = getEngine();
  if (npState.lastRenderedEngine !== curEngine) {
    npState.mathHtmlCache.clear();
  }
  if (!force && src === npState.lastRenderedSrc && isLight === npState.lastRenderedTheme && curEngine === npState.lastRenderedEngine && sel.start === npState.lastSelStart && sel.end === npState.lastSelEnd) {
    updateNotepadCursorTracking(follow, Boolean(forceScroll));
    return;
  }

  npState.lastRenderedSrc = src;
  npState.lastRenderedTheme = isLight;
  npState.lastRenderedEngine = curEngine;
  npState.lastSelStart = sel.start;
  npState.lastSelEnd = sel.end;
  npState.activeMathEl = null;

  const openSummaries = new Set();
  previewEl.querySelectorAll('details.phpbb-hide[open] > summary').forEach((sum, idx) => {
    openSummaries.add(`${idx}:${sum.textContent}`);
  });

  npState.progScrolling = true;
  try {
    const inReaderOnly = document.body.classList.contains('notepad-reader-mode');
    const showPreviewCaret = !inReaderOnly && state.previewCaretEnabled !== false;
    if (!src.trim()) {
      previewEl.innerHTML = '<span class="np-placeholder">Η υβριδική προεπισκόπηση (phpBB + LaTeX) θα εμφανιστεί εδώ…</span>';
    } else {
      previewEl.innerHTML = renderPhpbbHtml(src, isLight, {
        trackCursor: !sel.active && !inReaderOnly,
        caretOffset: (!inReaderOnly && !sel.active && showPreviewCaret) ? cursorPos : null,
        selection: sel.active ? { start: sel.start, end: sel.end } : null,
      });
      if (sel.active) applyPlainSelectionHighlight(previewEl);
      if (openSummaries.size) {
        previewEl.querySelectorAll('details.phpbb-hide > summary').forEach((sum, idx) => {
          if (openSummaries.has(`${idx}:${sum.textContent}`)) sum.parentElement.open = true;
        });
      }
    }
    if (previewWrap && !follow) {
      previewWrap.scrollLeft = prevWrapLeft;
      previewWrap.scrollTop = prevWrapTop;
    }
  } finally {
    if (previewWrap) npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
    requestAnimationFrame(() => { npState.progScrolling = false; });
  }

  window.__refreshNotepadCounter?.();
  requestAnimationFrame(() => updateNotepadCursorTracking(follow, Boolean(forceScroll)));
}
