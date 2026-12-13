// renderLatexWithCaret + render (κύριο rendering) με πλήρη υποστήριξη BusyTeX + interactive overlays.
import { clamp } from '../../core/dom.js';
import { translateLatexErrorToGreek, extractLatexErrorPosition } from '../../core/errors.js';
import {
  renderToString as renderMathToString,
  getEngine,
  getBusyTexFallbackEngine,
  ENGINE_CLASSIC,
  ENGINE_BUSYTEX,
  BUSYTEX_FALLBACK_NONE,
} from '../../core/math-engine.js';
import { hasTikzPicture } from '../../core/tikz/index.js';
import {
  compileBusyTex,
  getCachedBusyTexResult,
  buildBusyTexHtmlMarkup,
  alignBusyTexSyncLayer,
  canKeepStaleBusyTexPreview,
  hasUnbalancedOrIncompleteTex,
} from '../../core/busytex/index.js';
import {
  applyLatexSelectionHighlight,
  clearActiveSlotHighlight,
  applyActiveSlotHighlight,
} from '../../core/latex-click/index.js';
import { state } from '../settings/index.js';
import { previewState, KATEX_CACHE_MAX, katexPreviewCache } from './state.js';
import {
  injectLatexCaret,
  markCaretElement,
  getActiveCursorPos,
  getSelectionBounds,
} from './caret.js';
import { buildBalancedCandidate } from './balanced.js';
import { renderPartialLatexHtml } from './partial.js';
import { scrollToCursor, measureMinHeight } from './scroll.js';

export function renderLatexWithCaret(rawMath, cursorOffset, alignLeft, displayMode = true, isLight = false, engineOverride = null) {
  const leadLen = rawMath.length - rawMath.trimStart().length;
  const trimmed = rawMath.trim();
  if (!trimmed) return { html: '', ok: true, error: null };

  let targetEngine = engineOverride || getEngine();
  if (targetEngine === ENGINE_BUSYTEX) {
    const fb = getBusyTexFallbackEngine();
    targetEngine = fb === BUSYTEX_FALLBACK_NONE ? ENGINE_CLASSIC : fb;
  }

  if (typeof cursorOffset !== 'number' || hasTikzPicture(trimmed)) {
    const cacheKey = `${targetEngine}:${displayMode ? 1 : 0}:${alignLeft ? 1 : 0}:${isLight ? 1 : 0}:${trimmed}`;
    if (katexPreviewCache.has(cacheKey)) {
      const hit = katexPreviewCache.get(cacheKey);
      katexPreviewCache.delete(cacheKey);
      katexPreviewCache.set(cacheKey, hit);
      return hit;
    }
    let result;
    try {
      const html = renderMathToString(trimmed, {
        engine: targetEngine,
        throwOnError: true,
        displayMode,
        fleqn: alignLeft,
      });
      result = { html, ok: true, error: null };
    } catch (err) {
      result = {
        html: renderPartialLatexHtml(rawMath, err, alignLeft, displayMode, isLight, null, targetEngine),
        ok: false,
        error: err,
      };
    }
    if (katexPreviewCache.size >= KATEX_CACHE_MAX) {
      katexPreviewCache.delete(katexPreviewCache.keys().next().value);
    }
    katexPreviewCache.set(cacheKey, result);
    return result;
  }

  const localPos = clamp(cursorOffset - leadLen, 0, trimmed.length);
  const withCaret = injectLatexCaret(trimmed, localPos);

  try {
    const html = renderMathToString(withCaret, {
      engine: targetEngine,
      throwOnError: true,
      displayMode,
      fleqn: alignLeft,
    });
    return { html, ok: true, error: null };
  } catch {
    try {
      const html = renderMathToString(trimmed, {
        engine: targetEngine,
        throwOnError: true,
        displayMode,
        fleqn: alignLeft,
      });
      return { html, ok: true, error: null };
    } catch (err) {
      return {
        html: renderPartialLatexHtml(rawMath, err, alignLeft, displayMode, isLight, cursorOffset, targetEngine),
        ok: false,
        error: err,
      };
    }
  }
}

export function applyPreviewOverlays(raw, cursorPos, sel, inReaderOnly) {
  if (!state.preview) return;
  const targetRoot =
    state.preview.querySelector('.mg-busytex-sync-layer') ||
    state.preview.querySelector('.preview-partial-math') ||
    state.preview;

  if (sel.active) {
    clearActiveSlotHighlight(targetRoot);
    applyLatexSelectionHighlight(raw, sel.start, sel.end, targetRoot, {
      displayMode: true,
      alignLeft: state.alignLeft,
      buildBalancedCandidate,
    });
  } else if (inReaderOnly) {
    clearActiveSlotHighlight(targetRoot);
  } else {
    if (state.previewCaretEnabled !== false) {
      markCaretElement(targetRoot);
    }
    if (state.slotHintsEnabled !== false) {
      applyActiveSlotHighlight(raw, cursorPos, targetRoot, {
        displayMode: true,
        alignLeft: state.alignLeft,
        buildBalancedCandidate,
        injectLatexCaret,
      });
    } else {
      clearActiveSlotHighlight(targetRoot);
    }
  }
}

function renderPreviewError(raw, error, partialHtml) {
  if (!state.preview || !state.previewWrap) return;
  state.previewWrap.classList.add('error');
  state.preview.innerHTML = '';

  if (partialHtml) {
    const partialWrap = document.createElement('div');
    partialWrap.className = 'preview-partial-wrap';
    const mathDiv = document.createElement('div');
    mathDiv.className = 'preview-partial-math';
    mathDiv.innerHTML = partialHtml;
    partialWrap.appendChild(mathDiv);
    state.preview.appendChild(partialWrap);
  }

  const errDiv = document.createElement('div');
  errDiv.className = 'preview-error-msg';
  errDiv.textContent = translateLatexErrorToGreek(error);
  const leadLen = raw.length - raw.trimStart().length;
  const errPos = extractLatexErrorPosition(error, raw.slice(leadLen));
  if (errPos !== null) {
    errDiv.dataset.errPos = String(clamp(leadLen + errPos, 0, raw.length));
    errDiv.classList.add('is-clickable');
    errDiv.title = 'Κλικ για μετάβαση στο σημείο σφάλματος';
    const hint = document.createElement('span');
    hint.className = 'preview-error-jump';
    hint.textContent = ' (κλικ για μετάβαση)';
    errDiv.appendChild(hint);
  }
  state.preview.appendChild(errDiv);
}

function scheduleBusyTexPreviewCompile(rawSnapshot, srcSnapshot, alignSnapshot, shouldScroll, forceScroll, isDeletion = false) {
  if (previewState.busytexCompileTimer !== null) {
    clearTimeout(previewState.busytexCompileTimer);
    previewState.busytexCompileTimer = null;
  }
  const seq = ++previewState.busytexSeq;
  let delay = previewState.lastRenderedEngine === ENGINE_BUSYTEX ? 150 : 20;
  if (previewState.lastRenderedEngine === ENGINE_BUSYTEX && isDeletion) {
    delay = hasUnbalancedOrIncompleteTex(srcSnapshot) ? 340 : 70;
  }

  previewState.busytexCompileTimer = setTimeout(async () => {
    previewState.busytexCompileTimer = null;
    if (seq !== previewState.busytexSeq) return;
    if (getEngine() !== ENGINE_BUSYTEX) return;
    if (!state.ta || !state.preview || !state.previewWrap) return;
    if (state.ta.value.trim() !== srcSnapshot) return;

    try {
      const btResult = await compileBusyTex(srcSnapshot, {
        displayMode: true,
        fleqn: alignSnapshot,
        shouldAbort: () => seq !== previewState.busytexSeq || getEngine() !== ENGINE_BUSYTEX,
      });
      if (seq !== previewState.busytexSeq || getEngine() !== ENGINE_BUSYTEX) return;
      if (!state.ta || !state.preview || !state.previewWrap) return;
      if (state.ta.value.trim() !== srcSnapshot || state.alignLeft !== alignSnapshot) return;

      const curRaw = state.ta.value;
      const curCursor = getActiveCursorPos(state.ta);
      const curSel = getSelectionBounds(state.ta);
      const curIsLight = document.documentElement.getAttribute('data-theme') === 'light';
      const inReaderOnly = Boolean(
        document.body?.classList?.contains?.('notepad-reader-mode') ||
        document.body?.classList?.contains?.('editor-reader-mode')
      );
      const showCaret = !curSel.active && !inReaderOnly && state.previewCaretEnabled !== false;
      const syncRes = renderLatexWithCaret(curRaw, showCaret ? curCursor : null, alignSnapshot, true, curIsLight, ENGINE_CLASSIC);
      const syncHtml = syncRes.ok ? syncRes.html : '';

      const follow = Boolean(shouldScroll) && (Boolean(forceScroll) || (Boolean(state.previewFollowEnabled) && !state.userScrolled));
      const prevLeft = state.previewWrap.scrollLeft;
      const prevTop = state.previewWrap.scrollTop;

      previewState.progScrolling = true;
      try {
        state.previewWrap.classList.remove('error', 'is-busytex-updating');
        state.preview.innerHTML = buildBusyTexHtmlMarkup(btResult, true, alignSnapshot, syncHtml, srcSnapshot);
        previewState.lastBusyTexCompiledSrc = srcSnapshot;
        previewState.lastBusyTexCompiledAlign = alignSnapshot;
        previewState.lastBusyTexCompiledTheme = curIsLight;
        const host = state.preview.querySelector('.mg-busytex-host');
        alignBusyTexSyncLayer(host);
        applyPreviewOverlays(curRaw, curCursor, curSel, inReaderOnly);
        if (!follow) {
          state.previewWrap.scrollLeft = prevLeft;
          state.previewWrap.scrollTop = prevTop;
        }
      } finally {
        previewState.lastProg = { left: state.previewWrap.scrollLeft, top: state.previewWrap.scrollTop };
        requestAnimationFrame(() => { previewState.progScrolling = false; });
      }

      previewState.lastCursorPos = curCursor;
      previewState.lastSelStart = curSel.start;
      previewState.lastSelEnd = curSel.end;
      previewState.lastWasSelection = curSel.active;

      measureMinHeight();
      if (follow) requestAnimationFrame(() => scrollToCursor(Boolean(forceScroll)));
    } catch (err) {
      if (err?.mgAborted) return;
      if (seq !== previewState.busytexSeq || getEngine() !== ENGINE_BUSYTEX) return;
      if (!state.ta || !state.preview || !state.previewWrap) return;
      if (state.ta.value.trim() !== srcSnapshot || state.alignLeft !== alignSnapshot) return;

      const curRaw = state.ta.value;
      const curCursor = getActiveCursorPos(state.ta);
      const curSel = getSelectionBounds(state.ta);
      const curIsLight = document.documentElement.getAttribute('data-theme') === 'light';
      const inReaderOnly = Boolean(
        document.body?.classList?.contains?.('notepad-reader-mode') ||
        document.body?.classList?.contains?.('editor-reader-mode')
      );
      const showCaret = !curSel.active && !inReaderOnly && state.previewCaretEnabled !== false;
      const fbEngine = getBusyTexFallbackEngine();
      const partialHtml = fbEngine === BUSYTEX_FALLBACK_NONE
        ? null
        : renderPartialLatexHtml(curRaw, err, alignSnapshot, true, curIsLight, showCaret ? curCursor : null, fbEngine);

      previewState.lastBusyTexCompiledSrc = null;
      previewState.progScrolling = true;
      try {
        state.previewWrap.classList.remove('is-busytex-updating');
        renderPreviewError(curRaw, err, partialHtml);
        if (partialHtml) {
          applyPreviewOverlays(curRaw, curCursor, curSel, inReaderOnly);
        }
      } finally {
        previewState.lastProg = { left: state.previewWrap.scrollLeft, top: state.previewWrap.scrollTop };
        requestAnimationFrame(() => { previewState.progScrolling = false; });
      }
      measureMinHeight();
    }
  }, delay);
}

export function render(shouldScroll = false, forceScroll = false) {
  if (!state.ta || !state.preview || !state.previewWrap) return;
  const raw = state.ta.value;
  const src = raw.trim();
  const engine = getEngine();
  const cursorPos = getActiveCursorPos(state.ta);
  const sel = getSelectionBounds(state.ta);
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const follow = Boolean(shouldScroll) && (Boolean(forceScroll) || (Boolean(state.previewFollowEnabled) && !state.userScrolled));
  const prevScrollLeft = state.previewWrap.scrollLeft;
  const prevScrollTop = state.previewWrap.scrollTop;
  const prevEngine = previewState.lastRenderedEngine;

  if (previewState.busytexCompileTimer !== null) {
    clearTimeout(previewState.busytexCompileTimer);
    previewState.busytexCompileTimer = null;
  }

  const isDeletion = Boolean(previewState.lastEditWasDeletion);
  previewState.lastEditWasDeletion = false;

  previewState.lastRenderedSrc = raw;
  previewState.lastRenderedAlign = state.alignLeft;
  previewState.lastRenderedTheme = isLight;
  previewState.lastRenderedEngine = engine;
  previewState.lastCursorPos = cursorPos;
  previewState.lastSelStart = sel.start;
  previewState.lastSelEnd = sel.end;
  previewState.lastWasSelection = sel.active;

  previewState.progScrolling = true;
  try {
    if (!src) {
      previewState.busytexSeq++;
      previewState.lastBusyTexCompiledSrc = null;
      state.previewWrap.classList.remove('error', 'is-busytex-updating');
      state.preview.innerHTML = '<span class="placeholder">Η προεπισκόπηση θα εμφανιστεί εδώ…</span>';
    } else {
      const inReaderOnly = Boolean(
        document.body?.classList?.contains?.('notepad-reader-mode') ||
        document.body?.classList?.contains?.('editor-reader-mode')
      );
      const showCaret = !sel.active && !inReaderOnly && state.previewCaretEnabled !== false;

      if (engine === ENGINE_BUSYTEX) {
        const btCached = getCachedBusyTexResult(src, {
          displayMode: true,
          fleqn: state.alignLeft,
        });
        if (btCached && btCached.ok && btCached.dataUrl) {
          const syncRes = renderLatexWithCaret(raw, showCaret ? cursorPos : null, state.alignLeft, true, isLight, ENGINE_CLASSIC);
          state.previewWrap.classList.remove('error', 'is-busytex-updating');
          state.preview.innerHTML = buildBusyTexHtmlMarkup(
            btCached,
            true,
            state.alignLeft,
            syncRes.ok ? syncRes.html : '',
            src
          );
          previewState.lastBusyTexCompiledSrc = src;
          previewState.lastBusyTexCompiledAlign = state.alignLeft;
          previewState.lastBusyTexCompiledTheme = isLight;
          alignBusyTexSyncLayer(state.preview.querySelector('.mg-busytex-host'));
          applyPreviewOverlays(raw, cursorPos, sel, inReaderOnly);
        } else {
          const existingHost = state.preview.querySelector('.mg-busytex-host');
          const hasValidExistingImg = Boolean(existingHost?.querySelector('.mg-busytex-img'));
          const canPreserveExisting =
            hasValidExistingImg &&
            prevEngine === ENGINE_BUSYTEX &&
            previewState.lastBusyTexCompiledAlign === state.alignLeft &&
            previewState.lastBusyTexCompiledTheme === isLight &&
            canKeepStaleBusyTexPreview(previewState.lastBusyTexCompiledSrc, src);

          const fbEngine = getBusyTexFallbackEngine();
          if (fbEngine === BUSYTEX_FALLBACK_NONE) {
            if (canPreserveExisting) {
              state.previewWrap.classList.remove('error');
              state.previewWrap.classList.add('is-busytex-updating');
              existingHost.setAttribute('data-mg-busytex-stale', '1');
            } else {
              previewState.lastBusyTexCompiledSrc = null;
              state.previewWrap.classList.remove('error', 'is-busytex-updating');
              state.preview.innerHTML = '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
            }
          } else {
            const fbRes = renderLatexWithCaret(raw, showCaret ? cursorPos : null, state.alignLeft, true, isLight, fbEngine);
            if (fbRes.ok) {
              previewState.lastBusyTexCompiledSrc = null;
              state.previewWrap.classList.remove('error', 'is-busytex-updating');
              state.preview.innerHTML = fbRes.html;
              applyPreviewOverlays(raw, cursorPos, sel, inReaderOnly);
            } else if (canPreserveExisting) {
              state.previewWrap.classList.remove('error');
              state.previewWrap.classList.add('is-busytex-updating');
              existingHost.setAttribute('data-mg-busytex-stale', '1');
            } else {
              previewState.lastBusyTexCompiledSrc = null;
              state.previewWrap.classList.remove('error', 'is-busytex-updating');
              state.preview.innerHTML = fbRes.html || '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
              applyPreviewOverlays(raw, cursorPos, sel, inReaderOnly);
            }
          }
          scheduleBusyTexPreviewCompile(raw, src, state.alignLeft, shouldScroll, forceScroll, isDeletion);
        }
      } else {
        previewState.lastBusyTexCompiledSrc = null;
        state.previewWrap.classList.remove('is-busytex-updating');
        const res = renderLatexWithCaret(raw, showCaret ? cursorPos : null, state.alignLeft, true, isLight, engine);
        if (res.ok) {
          state.previewWrap.classList.remove('error');
          state.preview.innerHTML = res.html;
        } else {
          renderPreviewError(raw, res.error, res.html);
        }
        applyPreviewOverlays(raw, cursorPos, sel, inReaderOnly);
      }
    }
    if (!follow) {
      state.previewWrap.scrollLeft = prevScrollLeft;
      state.previewWrap.scrollTop = prevScrollTop;
    }
  } finally {
    previewState.lastProg = { left: state.previewWrap.scrollLeft, top: state.previewWrap.scrollTop };
    requestAnimationFrame(() => { previewState.progScrolling = false; });
  }

  measureMinHeight();
  if (follow) requestAnimationFrame(() => scrollToCursor(Boolean(forceScroll)));
}