import { $, clamp } from '../../core/dom.js';
import {
  applyLatexSelectionHighlight,
  clearLatexSelectionHighlight,
  applyActiveSlotHighlight,
  clearActiveSlotHighlight,
} from '../../core/latex-click/index.js';
import { state } from '../settings/index.js';
import { alignBusyTexSyncLayer, updateBusyTexSyncContent } from '../../core/busytex/index.js';
import { getEngine, getBusyTexFallbackEngine, ENGINE_CLASSIC, ENGINE_BUSYTEX, BUSYTEX_FALLBACK_NONE } from '../../core/math-engine.js';
import { markCaretElement, injectLatexCaret, buildBalancedCandidate, renderLatexWithCaret } from '../preview/index.js';
import { npState, getActiveCursorPos, getSelectionBounds } from './state.js';
import { renderMathWithErrors } from './render.js';

export function applyPlainSelectionHighlight(previewEl) {
  if (!previewEl) return;
  const starts = previewEl.querySelectorAll('.np-sel-start');
  const ends = previewEl.querySelectorAll('.np-sel-end');
  if (!starts.length && !ends.length) return;

  let inSel = false;
  const textNodesToWrap = [];
  const walk = node => {
    if (!node) return;
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      if (el.classList.contains('np-sel-start')) { inSel = true; return; }
      if (el.classList.contains('np-sel-end')) { inSel = false; return; }
      if (el.classList.contains('np-math-display') || el.classList.contains('np-math-inline') ||
          el.classList.contains('katex-mathml') || el.tagName === 'MJX-ASSISTIVE-MML' || el.classList.contains('mg-sel-overlay') ||
          el.classList.contains('mg-np-text-caret') || el.classList.contains('np-pos')) return;
      for (let i = 0; i < el.childNodes.length; i++) walk(el.childNodes[i]);
      return;
    }
    if (node.nodeType === Node.TEXT_NODE && inSel && node.nodeValue.length > 0) textNodesToWrap.push(node);
  };
  walk(previewEl);

  for (const tn of textNodesToWrap) {
    const mark = document.createElement('mark');
    mark.className = 'mg-np-sel';
    tn.parentNode?.replaceChild(mark, tn);
    mark.appendChild(tn);
  }
  starts.forEach(el => el.remove());
  ends.forEach(el => el.remove());
}

export function findBestPosAnchor(previewEl, cursorPos) {
  const anchors = previewEl.querySelectorAll('.np-pos[data-pos]');
  if (!anchors.length) return null;
  let best = anchors[0];
  let bestVal = -1;
  for (const el of anchors) {
    const val = Number(el.getAttribute('data-pos'));
    if (Number.isNaN(val)) continue;
    if (val <= cursorPos && val >= bestVal) { best = el; bestVal = val; }
    else if (val > cursorPos) break;
  }
  return best;
}

export function scrollRectIntoWrap(previewWrap, rect, padX = 28, padY = 18) {
  if (!rect || (rect.height === 0 && rect.top === 0 && rect.bottom === 0)) return;
  const wRect = previewWrap.getBoundingClientRect();
  const viewLeft = wRect.left + (previewWrap.clientLeft || 0);
  const viewTop = wRect.top + (previewWrap.clientTop || 0);
  const viewRight = previewWrap.clientWidth > 0 ? Math.min(wRect.right, viewLeft + previewWrap.clientWidth) : wRect.right;
  const viewBottom = previewWrap.clientHeight > 0 ? Math.min(wRect.bottom, viewTop + previewWrap.clientHeight) : wRect.bottom;
  const maxY = Math.max(0, previewWrap.scrollHeight - previewWrap.clientHeight);
  const maxX = Math.max(0, previewWrap.scrollWidth - previewWrap.clientWidth);
  if (maxY > 0) {
    if (rect.bottom > viewBottom - padY) previewWrap.scrollTop = clamp(previewWrap.scrollTop + (rect.bottom - viewBottom) + padY, 0, maxY);
    else if (rect.top < viewTop + padY) previewWrap.scrollTop = clamp(previewWrap.scrollTop - (viewTop - rect.top) - padY, 0, maxY);
  }
  if (maxX > 0) {
    if (rect.right > viewRight - padX) previewWrap.scrollLeft = clamp(previewWrap.scrollLeft + (rect.right - viewRight) + padX, 0, maxX);
    else if (rect.left < viewLeft + padX) previewWrap.scrollLeft = clamp(previewWrap.scrollLeft - (viewLeft - rect.left) - padX, 0, maxX);
  }
}

export function restoreActiveMathBlock() {
  const el = npState.activeMathEl;
  if (el && el.isConnected) {
    el.classList.remove('np-math-active');
    clearActiveSlotHighlight(el);
    delete el.dataset.npSrc;
    delete el.dataset.npTheme;
    const clean = npState.cleanMathHtmlMap.get(el);
    if (typeof clean === 'string') {
      el.innerHTML = clean;
      const btHost = el.querySelector('.mg-busytex-host');
      if (btHost) alignBusyTexSyncLayer(btHost);
    }
  }
  npState.activeMathEl = null;
}

export function findMatchedMathBlock(previewEl, cursorPos) {
  for (const b of previewEl.querySelectorAll('[data-np-cstart][data-np-cend]')) {
    if (b.classList.contains('phpbb-code')) continue;
    const cs = Number(b.getAttribute('data-np-cstart'));
    const ce = Number(b.getAttribute('data-np-cend'));
    if (cursorPos >= cs && cursorPos <= ce) return b;
  }
  return null;
}

function openParentSpoilers(el) {
  let det = el?.closest?.('details.phpbb-hide');
  while (det) {
    det.open = true;
    det = det.parentElement?.closest('details.phpbb-hide');
  }
}

/**
 * Synchronizes cursor highlights, active math slot brackets, and auto-scroll tracking in Notepad preview.
 * @param {boolean} [shouldScroll=false]
 * @param {boolean} [forceScroll=false]
 * @returns {void}
 */
export function updateNotepadCursorTracking(shouldScroll = false, forceScroll = false) {
  const inputEl = $('#notepad-input');
  const previewWrap = $('#notepad-preview-wrap');
  const previewEl = $('#notepad-preview');
  if (!inputEl || !previewWrap || !previewEl) return;

  const src = inputEl.value;
  const cursorPos = getActiveCursorPos(inputEl);
  const sel = getSelectionBounds(inputEl);
  npState.lastCursorPos = cursorPos;
  npState.lastSelStart = sel.start;
  npState.lastSelEnd = sel.end;
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const prevWrapLeft = previewWrap.scrollLeft;
  const prevWrapTop = previewWrap.scrollTop;

  if (!src.trim()) {
    restoreActiveMathBlock();
    previewEl.querySelectorAll('.mg-np-math-selected').forEach(el => el.classList.remove('mg-np-math-selected'));
    clearLatexSelectionHighlight(previewEl);
    clearActiveSlotHighlight(previewEl);
    npState.lastProgWrap = { left: prevWrapLeft, top: prevWrapTop };
    return;
  }

  previewEl.querySelectorAll('.mg-np-math-selected').forEach(el => el.classList.remove('mg-np-math-selected'));
  const inReaderOnly = document.body.classList.contains('notepad-reader-mode');

  if (sel.active) {
    restoreActiveMathBlock();
    clearActiveSlotHighlight(previewEl);
    previewEl.querySelectorAll('.mg-np-text-caret').forEach(el => el.remove());
    for (const b of previewEl.querySelectorAll('.np-math-display[data-np-start][data-np-end], .np-math-inline[data-np-start][data-np-end]')) {
      const tokStart = Number(b.getAttribute('data-np-start'));
      const tokEnd = Number(b.getAttribute('data-np-end'));
      const cs = Number(b.getAttribute('data-np-cstart'));
      const ce = Number(b.getAttribute('data-np-cend'));
      const disp = b.getAttribute('data-np-display') === '1';
      if ((sel.start <= tokStart && sel.end >= tokEnd) || (sel.start <= cs && sel.end >= ce && ce > cs)) {
        clearLatexSelectionHighlight(b);
        b.classList.add('mg-np-math-selected');
      } else if (sel.start < ce && sel.end > cs) {
        const rawMath = src.slice(cs, ce);
        if (rawMath.trim()) {
          const selTarget = b.querySelector('.mg-busytex-sync-layer') || b;
          applyLatexSelectionHighlight(rawMath, Math.max(0, sel.start - cs), Math.min(ce - cs, sel.end - cs), selTarget, {
            displayMode: disp, alignLeft: false, buildBalancedCandidate,
          });
        }
      } else {
        clearLatexSelectionHighlight(b);
      }
    }
    if (!shouldScroll || (!forceScroll && state.notepadUserScrolled) || inReaderOnly) {
      npState.progScrolling = true;
      previewWrap.scrollLeft = prevWrapLeft;
      previewWrap.scrollTop = prevWrapTop;
      npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
      requestAnimationFrame(() => { npState.progScrolling = false; });
    }
    return;
  }

  clearLatexSelectionHighlight(previewEl);
  if (inReaderOnly) {
    restoreActiveMathBlock();
    clearActiveSlotHighlight(previewEl);
    previewEl.querySelectorAll('.mg-np-text-caret').forEach(el => el.remove());
    npState.progScrolling = true;
    previewWrap.scrollLeft = prevWrapLeft;
    previewWrap.scrollTop = prevWrapTop;
    npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
    requestAnimationFrame(() => { npState.progScrolling = false; });
    return;
  }

  let matchedMath = null;
  let matchedCode = null;
  for (const b of previewEl.querySelectorAll('[data-np-start][data-np-end]')) {
    if (b.classList.contains('phpbb-code')) {
      const s = Number(b.getAttribute('data-np-start'));
      const e = Number(b.getAttribute('data-np-end'));
      if (cursorPos >= s && cursorPos <= e) { matchedCode = b; break; }
    } else {
      const cs = Number(b.getAttribute('data-np-cstart'));
      const ce = Number(b.getAttribute('data-np-cend'));
      if (cursorPos >= cs && cursorPos <= ce) { matchedMath = b; break; }
    }
  }

  if (npState.activeMathEl && npState.activeMathEl !== matchedMath) restoreActiveMathBlock();

  let caretEl = null;
  if (matchedMath) {
    previewEl.querySelectorAll('.mg-np-text-caret').forEach(el => el.remove());
    const cs = Number(matchedMath.getAttribute('data-np-cstart'));
    const ce = Number(matchedMath.getAttribute('data-np-cend'));
    const rawMath = src.slice(cs, ce);
    const prevMathLeft = matchedMath.scrollLeft;
    const showCaret = state.previewCaretEnabled !== false;
    if (rawMath.trim()) {
      if (!npState.cleanMathHtmlMap.has(matchedMath)) npState.cleanMathHtmlMap.set(matchedMath, matchedMath.innerHTML);
      const disp = matchedMath.getAttribute('data-np-display') === '1';
      const themeTag = isLight ? 'L' : 'D';
      const btHost = matchedMath.querySelector('.mg-busytex-host');
      if (btHost) {
        if (!btHost.hasAttribute('data-mg-busytex-stale')) {
          const syncRes = renderLatexWithCaret(rawMath, showCaret ? (cursorPos - cs) : null, false, disp, isLight, ENGINE_CLASSIC);
          const syncLayer = syncRes.ok
            ? updateBusyTexSyncContent(btHost, syncRes.html)
            : btHost.querySelector('.mg-busytex-sync-layer');
          matchedMath.dataset.npSrc = rawMath;
          matchedMath.dataset.npTheme = themeTag;
          if (syncLayer) {
            alignBusyTexSyncLayer(btHost);
            caretEl = showCaret ? markCaretElement(syncLayer) : null;
            if (state.slotHintsEnabled !== false) {
              applyActiveSlotHighlight(rawMath, cursorPos - cs, syncLayer, { displayMode: disp, alignLeft: false, buildBalancedCandidate, injectLatexCaret });
            } else {
              clearActiveSlotHighlight(syncLayer);
            }
          }
        }
      } else if (getEngine() === ENGINE_BUSYTEX && getBusyTexFallbackEngine() === BUSYTEX_FALLBACK_NONE) {
        // Pending BusyTeX compile without another engine's characters; keep pending indicator intact.
      } else {
        if (!(!showCaret && matchedMath === npState.activeMathEl && matchedMath.dataset.npSrc === rawMath && matchedMath.dataset.npTheme === themeTag)) {
          matchedMath.innerHTML = renderMathWithErrors(rawMath, disp, isLight, showCaret ? (cursorPos - cs) : null, cs);
          matchedMath.dataset.npSrc = rawMath;
          matchedMath.dataset.npTheme = themeTag;
        }
        caretEl = showCaret ? markCaretElement(matchedMath) : null;
        if (state.slotHintsEnabled !== false) {
          applyActiveSlotHighlight(rawMath, cursorPos - cs, matchedMath, { displayMode: disp, alignLeft: false, buildBalancedCandidate, injectLatexCaret });
        } else {
          clearActiveSlotHighlight(matchedMath);
        }
      }
    } else {
      clearActiveSlotHighlight(matchedMath);
      if (!npState.cleanMathHtmlMap.has(matchedMath)) npState.cleanMathHtmlMap.set(matchedMath, matchedMath.innerHTML);
      matchedMath.innerHTML = `<span class="np-math-empty-box" aria-label="Κενή εξίσωση">${showCaret ? '<span class="mg-np-text-caret" aria-hidden="true"></span>' : '\u200b'}</span>`;
      caretEl = showCaret ? matchedMath.querySelector('.mg-np-text-caret') : null;
    }
    matchedMath.classList.add('np-math-active');
    npState.activeMathEl = matchedMath;
    if (!shouldScroll) {
      npState.progScrolling = true;
      matchedMath.scrollLeft = prevMathLeft;
      npState.lastProgMath = { el: matchedMath, left: matchedMath.scrollLeft };
      requestAnimationFrame(() => { npState.progScrolling = false; });
    }
  }

  if (!shouldScroll || (!forceScroll && (!state.previewFollowEnabled || state.notepadUserScrolled)) || inReaderOnly) {
    npState.progScrolling = true;
    previewWrap.scrollLeft = prevWrapLeft;
    previewWrap.scrollTop = prevWrapTop;
    npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
    requestAnimationFrame(() => { npState.progScrolling = false; });
    return;
  }

  npState.progScrolling = true;
  const targetPadY = forceScroll ? Math.max(24, Math.floor(previewWrap.clientHeight / 3)) : 20;
  try {
    if (matchedMath) {
      openParentSpoilers(matchedMath);
      const cs = Number(matchedMath.getAttribute('data-np-cstart'));
      const ce = Number(matchedMath.getAttribute('data-np-cend'));
      const rawMath = (Number.isFinite(cs) && Number.isFinite(ce)) ? src.slice(cs, ce) : '';
      const btImg = matchedMath.querySelector('.mg-busytex-host .mg-busytex-img');
      if (caretEl) {
        const cRect = caretEl.getBoundingClientRect();
        let targetRect = cRect;
        if (btImg) {
          const imgRect = btImg.getBoundingClientRect();
          const tailAfterCursor = Number.isFinite(cs) ? rawMath.slice(Math.max(0, cursorPos - cs)) : '';
          const atSingleLineEnd = !rawMath.includes('\\\\') && !/\\begin\{/.test(rawMath) && !/[^\s}\])]/.test(tailAfterCursor);
          if (imgRect.width > 0 && imgRect.right > cRect.right && ((imgRect.right - cRect.right) <= 48 || atSingleLineEnd)) {
            const right = Math.max(cRect.right, imgRect.right);
            targetRect = {
              left: cRect.left,
              top: cRect.top,
              right,
              bottom: cRect.bottom,
              width: Math.max(cRect.width || 0, right - cRect.left),
              height: cRect.height,
            };
          }
        }
        if (matchedMath.classList.contains('np-math-display') && matchedMath.scrollWidth > matchedMath.clientWidth) {
          const bRect = matchedMath.getBoundingClientRect();
          const maxMathX = Math.max(0, matchedMath.scrollWidth - matchedMath.clientWidth);
          if (targetRect.right > bRect.right - 32) matchedMath.scrollLeft = clamp(matchedMath.scrollLeft + (targetRect.right - bRect.right) + 48, 0, maxMathX);
          else if (targetRect.left < bRect.left + 32) matchedMath.scrollLeft = clamp(matchedMath.scrollLeft - (bRect.left - targetRect.left) - 48, 0, maxMathX);
          npState.lastProgMath = { el: matchedMath, left: matchedMath.scrollLeft };
        }
        scrollRectIntoWrap(previewWrap, targetRect, btImg ? 36 : 32, targetPadY);
      } else {
        const errTarget = matchedMath.querySelector('.katex-error-tail, .preview-error-msg') || matchedMath;
        scrollRectIntoWrap(previewWrap, errTarget.getBoundingClientRect(), btImg ? 32 : 24, targetPadY);
      }
      return;
    }
    if (matchedCode) {
      openParentSpoilers(matchedCode);
      scrollRectIntoWrap(previewWrap, (matchedCode.querySelector('.mg-np-text-caret') || matchedCode).getBoundingClientRect(), 24, 18);
      return;
    }
    const textCaret = previewEl.querySelector('.mg-np-text-caret');
    const anchorEl = textCaret || findBestPosAnchor(previewEl, cursorPos);
    if (anchorEl) {
      openParentSpoilers(anchorEl);
      if (!src.slice(cursorPos).trim() && previewWrap.scrollHeight > previewWrap.clientHeight) previewWrap.scrollTop = previewWrap.scrollHeight;
      else scrollRectIntoWrap(previewWrap, anchorEl.getBoundingClientRect(), 24, 18);
    }
  } finally {
    npState.lastProgWrap = { left: previewWrap.scrollLeft, top: previewWrap.scrollTop };
    requestAnimationFrame(() => { npState.progScrolling = false; });
  }
}
