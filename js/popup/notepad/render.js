import { $, clamp } from '../../core/dom.js';
import { translateLatexErrorToGreek, extractLatexErrorPosition } from '../../core/errors.js';
import {
  renderToString as renderMathToString,
  getEngine,
  getBusyTexFallbackEngine,
  ENGINE_CLASSIC,
  ENGINE_BUSYTEX,
  BUSYTEX_FALLBACK_NONE,
} from '../../core/math-engine.js';
import {
  compileBusyTex,
  getCachedBusyTexResult,
  buildBusyTexHtmlMarkup,
  alignBusyTexSyncLayer,
  canKeepStaleBusyTexPreview,
  hasUnbalancedOrIncompleteTex,
} from '../../core/busytex/index.js';
import { applyLatexSelectionHighlight, applyActiveSlotHighlight, clearActiveSlotHighlight } from '../../core/latex-click/index.js';
import { state } from '../settings/index.js';
import {
  renderPartialLatexHtml,
  renderLatexWithCaret,
  markCaretElement,
  injectLatexCaret,
  buildBalancedCandidate,
} from '../preview/index.js';
import { npState, escHtml, getActiveCursorPos, getSelectionBounds } from './state.js';
import { tokenizeHybridLatex } from './tokenizer.js';
import { annotateTextOffsets, applyBbcodeTags, CARET_MARK, SEL_START_MARK, SEL_END_MARK } from './render-bbcode.js';
import { applyPlainSelectionHighlight, updateNotepadCursorTracking } from './cursor-sync.js';

let notepadBusyTexTimer = null;
let notepadBusyTexSeq = 0;
let pendingBusyTexScroll = { src: '', shouldScroll: false, forceScroll: false };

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

function markStaleBusyTexMarkup(html) {
  if (typeof html !== 'string' || !html) return html;
  if (html.includes('data-mg-busytex-stale=')) return html;
  return html.replace('<div class="mg-busytex-host"', '<div class="mg-busytex-host" data-mg-busytex-stale="1"');
}

function findMatchingBusyTexSnapshot(snapshots, inner, display) {
  if (!Array.isArray(snapshots) || !snapshots.length) return null;
  for (const snap of snapshots) {
    if (snap.used || snap.display !== Boolean(display)) continue;
    if (canKeepStaleBusyTexPreview(snap.inner, inner)) {
      snap.used = true;
      return snap.markup;
    }
  }
  return null;
}

/**
 * Renders a single math block (`$...$`, `$$...$$`, `[tex]...[/tex]`) for the Notepad preview.
 * When BusyTeX is selected, emits cached BusyTeX image+sync markup immediately or falls back to
 * the configured temporary engine / preserved previous BusyTeX block while async pdfLaTeX completes.
 *
 * @param {string} rawMath - Raw LaTeX expression inside delimiters.
 * @param {boolean} displayMode - Whether to render in display mode.
 * @param {boolean} isLight - Whether light theme is active.
 * @param {number | null} [cursorOffset=null] - Local caret offset inside `rawMath`, or `null`.
 * @param {number} [contentStart=0] - Absolute start offset of `rawMath` inside the Notepad textarea.
 * @param {string | null} [staleSnapshotHtml=null] - Preserved BusyTeX host markup if within edit bounds.
 * @returns {string} Rendered HTML string.
 */
export function renderMathWithErrors(rawMath, displayMode, isLight, cursorOffset = null, contentStart = 0, staleSnapshotHtml = null) {
  const inner = String(rawMath || '').trim();
  if (!inner) return '';

  const engine = getEngine();
  const fbEngine = engine === ENGINE_BUSYTEX ? getBusyTexFallbackEngine() : engine;

  if (typeof cursorOffset === 'number') {
    if (engine === ENGINE_BUSYTEX && fbEngine === BUSYTEX_FALLBACK_NONE) {
      return staleSnapshotHtml || '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
    }
    const res = renderLatexWithCaret(rawMath, cursorOffset, false, displayMode, isLight, engine === ENGINE_BUSYTEX ? fbEngine : engine);
    if (res.ok) return res.html;
    if (engine === ENGINE_BUSYTEX) {
      return staleSnapshotHtml || res.html || '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
    }
    return buildErrorHtml(rawMath, res.html, res.error, contentStart, displayMode);
  }

  if (engine === ENGINE_BUSYTEX) {
    const btCached = getCachedBusyTexResult(inner, { displayMode });
    if (btCached && btCached.ok && btCached.dataUrl) {
      let syncHtml = '';
      try {
        syncHtml = renderMathToString(inner, { engine: ENGINE_CLASSIC, throwOnError: true, displayMode });
      } catch { }
      return buildBusyTexHtmlMarkup(btCached, displayMode, false, syncHtml, inner);
    }
    if (fbEngine === BUSYTEX_FALLBACK_NONE) {
      return staleSnapshotHtml || '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
    }
    try {
      return renderMathToString(inner, { engine: fbEngine, throwOnError: true, displayMode });
    } catch (err) {
      if (staleSnapshotHtml) return staleSnapshotHtml;
      const partial = renderPartialLatexHtml(rawMath, err, false, displayMode, isLight, null, fbEngine);
      return partial || '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
    }
  }

  const cacheKey = `${engine}:${displayMode ? '1' : '0'}:${isLight ? 'L' : 'D'}:${contentStart}:${inner}`;
  const cached = npState.mathHtmlCache.get(cacheKey);
  if (typeof cached === 'string') return cached;

  let html;
  try {
    html = renderMathToString(inner, { engine, throwOnError: true, displayMode });
  } catch (err) {
    const partial = renderPartialLatexHtml(rawMath, err, false, displayMode, isLight, null, engine);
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
 * @param {{ trackCursor?: boolean, caretOffset?: number | null, selection?: { start: number, end: number } | null, busytexSnapshots?: Array<{ inner: string, display: boolean, markup: string, used: boolean }> | null }} [options]
 * @returns {string}
 */
export function renderPhpbbHtml(input, isLight, options = {}) {
  const { trackCursor = false, caretOffset = null, selection = null, busytexSnapshots = null } = options;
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
        const staleMarkup = busytexSnapshots ? findMatchingBusyTexSnapshot(busytexSnapshots, inner, tok.display) : null;
        rendered = renderMathWithErrors(tok.content, tok.display, isLight, null, tok.contentStart, staleMarkup);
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

function scheduleNotepadBusyTexUpgrade(previewEl, inputEl, src, isLight, isDeletion = false, shouldScroll = false, forceScroll = false) {
  if (notepadBusyTexTimer !== null) {
    clearTimeout(notepadBusyTexTimer);
    notepadBusyTexTimer = null;
  }
  const blocks = Array.from(
    previewEl.querySelectorAll('.np-math-display[data-np-cstart], .np-math-inline[data-np-cstart]')
  ).filter(b => (!b.querySelector('.mg-busytex-host') || Boolean(b.querySelector('.mg-busytex-host[data-mg-busytex-stale="1"]'))) && !b.querySelector('.np-math-empty-box'));

  if (!blocks.length) {
    if (pendingBusyTexScroll.src === src) {
      pendingBusyTexScroll = { src: '', shouldScroll: false, forceScroll: false };
    }
    return;
  }

  const hasIncomplete = isDeletion && blocks.some(block => {
    const cs = Number(block.getAttribute('data-np-cstart'));
    const ce = Number(block.getAttribute('data-np-cend'));
    return hasUnbalancedOrIncompleteTex(src.slice(cs, ce));
  });
  const delay = isDeletion ? (hasIncomplete ? 340 : 65) : 140;

  const seq = ++notepadBusyTexSeq;
  notepadBusyTexTimer = setTimeout(async () => {
    notepadBusyTexTimer = null;
    let anyUpdated = false;
    for (const block of blocks) {
      if (seq !== notepadBusyTexSeq || getEngine() !== ENGINE_BUSYTEX) return;
      if (!previewEl.isConnected || !block.isConnected || inputEl.value !== src) return;

      const cs = Number(block.getAttribute('data-np-cstart'));
      const ce = Number(block.getAttribute('data-np-cend'));
      const disp = block.getAttribute('data-np-display') === '1';
      const rawMath = src.slice(cs, ce);
      const inner = rawMath.trim();
      if (!inner) continue;

      try {
        const btRes = await compileBusyTex(inner, {
          displayMode: disp,
          shouldAbort: () => seq !== notepadBusyTexSeq || getEngine() !== ENGINE_BUSYTEX,
        });
        if (seq !== notepadBusyTexSeq || getEngine() !== ENGINE_BUSYTEX) return;
        if (!previewEl.isConnected || !block.isConnected || inputEl.value !== src) return;

        let cleanSyncHtml = '';
        try {
          cleanSyncHtml = renderMathToString(inner, { engine: ENGINE_CLASSIC, throwOnError: true, displayMode: disp });
        } catch { }
        const cleanMarkup = buildBusyTexHtmlMarkup(btRes, disp, false, cleanSyncHtml, inner);
        npState.cleanMathHtmlMap.set(block, cleanMarkup);

        const inReaderOnly = document.body.classList.contains('notepad-reader-mode');
        const curPos = getActiveCursorPos(inputEl);
        const curSel = getSelectionBounds(inputEl);
        const showCaret = !inReaderOnly && state.previewCaretEnabled !== false;
        const previewWrap = $('#notepad-preview-wrap');
        const prevWrapLeft = previewWrap ? previewWrap.scrollLeft : 0;
        const prevWrapTop = previewWrap ? previewWrap.scrollTop : 0;
        const followNow = !inReaderOnly && (Boolean(forceScroll) || (Boolean(shouldScroll) && Boolean(state.previewFollowEnabled) && !state.notepadUserScrolled));

        npState.progScrolling = true;
        try {
          if (!curSel.active && !inReaderOnly && curPos >= cs && curPos <= ce && (block === npState.activeMathEl || !npState.activeMathEl)) {
            const caretRes = renderLatexWithCaret(rawMath, showCaret ? (curPos - cs) : null, false, disp, isLight, ENGINE_CLASSIC);
            const activeSync = caretRes.ok ? caretRes.html : cleanSyncHtml;
            block.innerHTML = buildBusyTexHtmlMarkup(btRes, disp, false, activeSync, inner);
            block.classList.add('np-math-active');
            npState.activeMathEl = block;
            const host = block.querySelector('.mg-busytex-host');
            alignBusyTexSyncLayer(host);
            const syncLayer = host?.querySelector('.mg-busytex-sync-layer');
            if (syncLayer) {
              if (showCaret) markCaretElement(syncLayer);
              if (state.slotHintsEnabled !== false) {
                applyActiveSlotHighlight(rawMath, curPos - cs, syncLayer, {
                  displayMode: disp,
                  alignLeft: false,
                  buildBalancedCandidate,
                  injectLatexCaret,
                });
              } else {
                clearActiveSlotHighlight(syncLayer);
              }
            }
          } else {
            block.innerHTML = cleanMarkup;
            const host = block.querySelector('.mg-busytex-host');
            alignBusyTexSyncLayer(host);
            if (curSel.active && curSel.start < ce && curSel.end > cs) {
              const tokStart = Number(block.getAttribute('data-np-start'));
              const tokEnd = Number(block.getAttribute('data-np-end'));
              if ((curSel.start <= tokStart && curSel.end >= tokEnd) || (curSel.start <= cs && curSel.end >= ce && ce > cs)) {
                block.classList.add('mg-np-math-selected');
              } else {
                const targetSel = host?.querySelector('.mg-busytex-sync-layer') || block;
                applyLatexSelectionHighlight(rawMath, Math.max(0, curSel.start - cs), Math.min(ce - cs, curSel.end - cs), targetSel, {
                  displayMode: disp,
                  alignLeft: false,
                  buildBalancedCandidate,
                });
              }
            }
          }
          if (previewWrap && !followNow) {
            previewWrap.scrollLeft = prevWrapLeft;
            previewWrap.scrollTop = prevWrapTop;
          }
        } finally {
          if (previewWrap) npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
          requestAnimationFrame(() => { npState.progScrolling = false; });
        }
        anyUpdated = true;
      } catch (err) {
        if (err?.mgAborted) return;
        if (seq !== notepadBusyTexSeq || getEngine() !== ENGINE_BUSYTEX) return;
        if (!previewEl.isConnected || !block.isConnected || inputEl.value !== src) return;
        const fbEngine = getBusyTexFallbackEngine();
        const partial = fbEngine === BUSYTEX_FALLBACK_NONE
          ? null
          : renderPartialLatexHtml(rawMath, err, false, disp, isLight, null, fbEngine);
        const errMarkup = buildErrorHtml(rawMath, partial, err, cs, disp);
        const previewWrap = $('#notepad-preview-wrap');
        const prevWrapLeft = previewWrap ? previewWrap.scrollLeft : 0;
        const prevWrapTop = previewWrap ? previewWrap.scrollTop : 0;
        const followNow = !document.body.classList.contains('notepad-reader-mode') &&
          (Boolean(forceScroll) || (Boolean(shouldScroll) && Boolean(state.previewFollowEnabled) && !state.notepadUserScrolled));

        npState.progScrolling = true;
        try {
          block.innerHTML = errMarkup;
          npState.cleanMathHtmlMap.set(block, errMarkup);
          if (previewWrap && !followNow) {
            previewWrap.scrollLeft = prevWrapLeft;
            previewWrap.scrollTop = prevWrapTop;
          }
        } finally {
          if (previewWrap) npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
          requestAnimationFrame(() => { npState.progScrolling = false; });
        }
        anyUpdated = true;
      }
    }

    if (pendingBusyTexScroll.src === src) {
      pendingBusyTexScroll = { src: '', shouldScroll: false, forceScroll: false };
    }

    if (anyUpdated && seq === notepadBusyTexSeq && getEngine() === ENGINE_BUSYTEX) {
      const followAfter = !document.body.classList.contains('notepad-reader-mode') &&
        (Boolean(forceScroll) || (Boolean(shouldScroll) && Boolean(state.previewFollowEnabled) && !state.notepadUserScrolled));
      if (followAfter) {
        requestAnimationFrame(() => {
          if (seq !== notepadBusyTexSeq || getEngine() !== ENGINE_BUSYTEX) return;
          if (!previewEl.isConnected || inputEl.value !== src) return;
          const stillFollow = !document.body.classList.contains('notepad-reader-mode') &&
            (Boolean(forceScroll) || (Boolean(state.previewFollowEnabled) && !state.notepadUserScrolled));
          if (stillFollow) {
            updateNotepadCursorTracking(true, Boolean(forceScroll));
          }
        });
      }
    }
  }, delay);
}

/**
 * Renders the Notepad hybrid phpBB + LaTeX preview and schedules cursor/scroll tracking.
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
  const curFallback = curEngine === ENGINE_BUSYTEX ? getBusyTexFallbackEngine() : null;
  if (curEngine === ENGINE_BUSYTEX) {
    if (src !== pendingBusyTexScroll.src) {
      pendingBusyTexScroll = { src, shouldScroll: Boolean(shouldScroll), forceScroll: Boolean(forceScroll) };
    } else {
      pendingBusyTexScroll.shouldScroll = pendingBusyTexScroll.shouldScroll || Boolean(shouldScroll);
      pendingBusyTexScroll.forceScroll = pendingBusyTexScroll.forceScroll || Boolean(forceScroll);
    }
  } else {
    pendingBusyTexScroll = { src: '', shouldScroll: false, forceScroll: false };
  }

  if (npState.lastRenderedEngine !== curEngine || npState.lastRenderedBusyTexFallback !== curFallback) {
    npState.mathHtmlCache.clear();
  }
  if (!force && src === npState.lastRenderedSrc && isLight === npState.lastRenderedTheme && curEngine === npState.lastRenderedEngine && curFallback === npState.lastRenderedBusyTexFallback && sel.start === npState.lastSelStart && sel.end === npState.lastSelEnd) {
    updateNotepadCursorTracking(follow, Boolean(forceScroll));
    return;
  }

  let busytexSnapshots = null;
  if (curEngine === ENGINE_BUSYTEX && npState.lastRenderedEngine === ENGINE_BUSYTEX && isLight === npState.lastRenderedTheme && src.trim()) {
    const collected = [];
    previewEl.querySelectorAll('.np-math-display, .np-math-inline').forEach(block => {
      const host = block.querySelector('.mg-busytex-host[data-busytex-src]');
      if (host && host.querySelector('.mg-busytex-img')) {
        const cleanBase = npState.cleanMathHtmlMap.get(block) || block.innerHTML;
        collected.push({
          inner: host.getAttribute('data-busytex-src') || '',
          display: block.getAttribute('data-np-display') === '1',
          markup: markStaleBusyTexMarkup(cleanBase),
          used: false,
        });
      }
    });
    if (collected.length > 0) busytexSnapshots = collected;
  }

  if (notepadBusyTexTimer !== null) {
    clearTimeout(notepadBusyTexTimer);
    notepadBusyTexTimer = null;
  }

  const isDeletion = Boolean(npState.lastEditWasDeletion);
  npState.lastEditWasDeletion = false;

  npState.lastRenderedSrc = src;
  npState.lastRenderedTheme = isLight;
  npState.lastRenderedEngine = curEngine;
  npState.lastRenderedBusyTexFallback = curFallback;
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
      notepadBusyTexSeq++;
      pendingBusyTexScroll = { src: '', shouldScroll: false, forceScroll: false };
      previewEl.innerHTML = '<span class="np-placeholder">Η υβριδική προεπισκόπηση (phpBB + LaTeX) θα εμφανιστεί εδώ…</span>';
    } else {
      previewEl.innerHTML = renderPhpbbHtml(src, isLight, {
        trackCursor: !sel.active && !inReaderOnly,
        caretOffset: (!inReaderOnly && !sel.active && showPreviewCaret) ? cursorPos : null,
        selection: sel.active ? { start: sel.start, end: sel.end } : null,
        busytexSnapshots,
      });
      if (curEngine === ENGINE_BUSYTEX) {
        previewEl.querySelectorAll('.mg-busytex-host').forEach(alignBusyTexSyncLayer);
      }
      if (sel.active) applyPlainSelectionHighlight(previewEl);
      if (openSummaries.size) {
        previewEl.querySelectorAll('details.phpbb-hide > summary').forEach((sum, idx) => {
          if (openSummaries.has(`${idx}:${sum.textContent}`)) sum.parentElement.open = true;
        });
      }
      if (curEngine === ENGINE_BUSYTEX) {
        scheduleNotepadBusyTexUpgrade(
          previewEl,
          inputEl,
          src,
          isLight,
          isDeletion,
          pendingBusyTexScroll.shouldScroll,
          pendingBusyTexScroll.forceScroll
        );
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
