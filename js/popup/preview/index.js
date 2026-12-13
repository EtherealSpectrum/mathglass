import { $, on, clamp, rafThrottle } from '../../core/dom.js';
import { KEYS } from '../../core/constants.js';
import { get, set, mirrorGet, mirrorSet } from '../../core/storage.js';
import { computeAutoScale } from '../../core/scale.js';
import { resolveLatexOffsetAtPoint } from '../../core/latex-click/index.js';
import { state, setSize } from '../settings/index.js';
import { buildBalancedCandidate } from './balanced.js';
import { injectLatexCaret, findCaretElement } from './caret.js';
import { render } from './render.js';
import { syncCursor } from './sync.js';
import { ensureTextareaOffsetVisible, getMinH, measureMinHeight } from './scroll.js';
import { previewState } from './state.js';
import { initEditorViewMode } from './view-mode.js';

export {
  CARET_COLOR_HEX,
  injectLatexCaret,
  findCaretElement,
  markCaretElement,
  getActiveCursorPos,
  getSelectionBounds,
} from './caret.js';
export { buildBalancedCandidate } from './balanced.js';
export { renderPartialLatexHtml } from './partial.js';
export { renderLatexWithCaret, render } from './render.js';
export { syncCursor } from './sync.js';
export { scrollToCursor, measureMinHeight, ensureTextareaOffsetVisible } from './scroll.js';
export { previewState } from './state.js';
export { getEditorViewMode, setEditorViewMode } from './view-mode.js';

/**
 * Always returns `false` in v3.5.0 since WYSIWYG preview editing has been permanently removed.
 * @returns {false}
 */
export function isWysiwygPreviewActive() {
  return false;
}

function getPreviewSplitAxis() {
  const lay = document.documentElement.getAttribute('data-preview-layout') || 'bottom';
  return lay === 'left' || lay === 'right' ? lay : (lay === 'top' ? 'top' : 'bottom');
}

function handlePreviewCopy(e) {
  if (!state.ta || !state.preview || !e.clipboardData) return;
  const raw = state.ta.value || '';
  if (!raw) return;

  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.rangeCount > 0 && state.preview.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const rawRects = Array.from(range.getClientRects()).filter(r => r.width >= 1.5 && r.height >= 4);
    let copied = raw;

    if (rawRects.length > 0) {
      const r0 = rawRects[0];
      const r1 = rawRects[rawRects.length - 1];
      const kEl = state.preview.querySelector('mjx-container[jax="SVG"] > svg, mjx-container[jax="SVG"], .katex-html, .katex') || state.preview;
      const kRect = kEl.getBoundingClientRect();
      const coversFull = kRect.width > 4 && r0.left <= kRect.left + 4 && r1.right >= kRect.right - 4;
      if (!coversFull) {
        const opts = {
          displayMode: true,
          alignLeft: state.alignLeft,
          isLight,
          buildBalancedCandidate,
          injectLatexCaret,
          findCaretElement,
        };
        const p1 = resolveLatexOffsetAtPoint(raw, r0.left + 1, (r0.top + r0.bottom) / 2, state.preview, opts);
        const p2 = resolveLatexOffsetAtPoint(raw, r1.right - 1, (r1.top + r1.bottom) / 2, state.preview, opts);
        const a = Math.min(p1, p2);
        const b = Math.max(p1, p2);
        if (b > a) copied = raw.slice(a, b);
      }
    }

    e.preventDefault();
    e.clipboardData.setData('text/plain', copied);
    return;
  }

  if (state.previewWrap.contains(document.activeElement)) {
    const s = state.ta.selectionStart ?? 0;
    const en = state.ta.selectionEnd ?? s;
    if (en > s) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', raw.slice(s, en));
    }
  }
}

function bindPreviewResizer(sig) {
  const rz = $('#resizer-middle');
  if (!rz) return;
  let start = null;
  const minHGetter = () => Math.max(50, getMinH());

  const applySavedHeight = h => {
    if (!(typeof h === 'number' && h > 0)) return;
    const maxH = Math.max(minHGetter(), (document.querySelector('main')?.clientHeight || innerHeight) - 62);
    const clamped = clamp(Math.round(h), 50, maxH);
    document.documentElement.style.setProperty('--preview-height', clamped + 'px');
  };

  const onMove = e => {
    if (!start) return;
    if (start.isHoriz) {
      const delta = start.axis === 'left' ? (e.clientX - start.x) : (start.x - e.clientX);
      const v = Math.round(clamp(start.w + delta, 140, start.max));
      start.val = v;
      document.documentElement.style.setProperty('--preview-width', v + 'px');
    } else {
      const delta = start.axis === 'top' ? (e.clientY - start.y) : (start.y - e.clientY);
      const v = Math.round(clamp(start.h + delta, minHGetter(), start.max));
      start.val = v;
      document.documentElement.style.setProperty('--preview-height', v + 'px');
      mirrorSet(KEYS.previewHeight, v);
    }
    window.__reportNaturalSize?.(50);
  };

  const endRz = e => {
    if (!start) return;
    const { isHoriz, val, pointerId } = start;
    start = null;
    try { rz.releasePointerCapture(e?.pointerId ?? pointerId); } catch { }
    rz.classList.remove('active');
    document.body.classList.remove('is-resizing');
    if (!isHoriz && typeof val === 'number') set(KEYS.previewHeight, val);
  };

  on(rz, 'pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const axis = getPreviewSplitAxis();
    const isHoriz = axis === 'left' || axis === 'right';
    const mainEl = document.querySelector('main');
    const maxW = Math.max(140, (mainEl?.clientWidth || innerWidth) - 140);
    const maxH = Math.max(minHGetter(), (mainEl?.clientHeight || innerHeight) - 62);
    const curW = state.previewWrap.parentElement?.offsetWidth || state.previewWrap.offsetWidth;
    const curH = state.previewWrap.offsetHeight;
    start = {
      axis,
      isHoriz,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      w: curW,
      h: curH,
      max: isHoriz ? maxW : maxH,
      val: isHoriz ? curW : curH,
    };
    rz.classList.add('active');
    document.body.classList.add('is-resizing');
    try { rz.setPointerCapture(e.pointerId); } catch { }
  }, { passive: false }, sig);

  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endRz, false, sig);
  on(window, 'pointercancel', endRz, false, sig);
  on(window, 'blur', endRz, false, sig);

  const cachedH = mirrorGet(KEYS.previewHeight, 'num');
  if (cachedH > 0) applySavedHeight(cachedH);
  get([KEYS.previewHeight]).then(r => {
    if (typeof r[KEYS.previewHeight] === 'number') applySavedHeight(r[KEYS.previewHeight]);
  });
}

/**
 * Initializes the read-only live preview controller: error click-to-jump, clean LaTeX copy,
 * horizontal wheel scrolling, resize observer, 4-way split resizer, and auto-scaling.
 *
 * @param {AbortController} ac
 * @returns {void}
 */
export function init(ac) {
  const sig = ac.signal;
  state.previewEditEnabled = false;
  state.previewNavActive = false;

  window.__renderPreview = (shouldScroll = false, forceScroll = false) => render(shouldScroll, forceScroll);
  window.__syncPreviewCursor = syncCursor;

  on(state.previewWrap, 'mousedown', e => {
    if (e.target.closest('.preview-error-msg[data-err-pos]')) e.preventDefault();
  }, false, sig);

  on(state.previewWrap, 'click', e => {
    if (!state.ta || !state.preview) return;
    const errJumpEl = e.target.closest('.preview-error-msg[data-err-pos]');
    if (!errJumpEl) return;
    const rawVal = state.ta.value || '';
    const jumpPos = clamp(parseInt(errJumpEl.dataset.errPos, 10) || 0, 0, rawVal.length);
    state.userScrolled = false;
    try { state.ta.focus({ preventScroll: true }); } catch { state.ta.focus(); }
    state.ta.setSelectionRange(jumpPos, jumpPos);
    ensureTextareaOffsetVisible(state.ta, jumpPos, { center: true });
    window.__ensureLatexCaretVisible?.({ center: true });
    previewState.lastCursorPos = -1;
    previewState.lastSelStart = -1;
    previewState.lastSelEnd = -1;
    render(true, true);
    window.__refreshLatexCaret?.(true);
    requestAnimationFrame(() => {
      ensureTextareaOffsetVisible(state.ta, jumpPos, { center: true });
      window.__ensureLatexCaretVisible?.({ center: true });
    });
  }, false, sig);

  on(state.previewWrap, 'copy', handlePreviewCopy, false, sig);

  on(state.previewWrap, 'wheel', e => {
    if (e.ctrlKey || e.metaKey) return;
    if (state.previewWrap.scrollWidth <= state.previewWrap.clientWidth) return;
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const maxY = state.previewWrap.scrollHeight - state.previewWrap.clientHeight;
    if (maxY > 1) {
      const down = e.deltaY > 0;
      const atEnd = down ? state.previewWrap.scrollTop >= maxY - 1 : state.previewWrap.scrollTop <= 1;
      if (!atEnd) return;
    }
    const before = state.previewWrap.scrollLeft;
    state.previewWrap.scrollLeft += e.deltaY;
    if (state.previewWrap.scrollLeft !== before) e.preventDefault();
  }, { passive: false }, sig);

  on(state.previewWrap, 'scroll', () => {
    if (previewState.progScrolling) return;
    const lp = previewState.lastProg;
    const same = Math.abs(state.previewWrap.scrollLeft - lp.left) < 2 &&
                 Math.abs(state.previewWrap.scrollTop - lp.top) < 2;
    if (!same) state.userScrolled = true;
  }, { passive: true }, sig);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(measureMinHeight);
    ro.observe(state.preview);
    sig.addEventListener('abort', () => ro.disconnect(), { once: true });
  }

  bindPreviewResizer(sig);
  initEditorViewMode(ac);

  on(window, 'resize', rafThrottle(() => {
    if (state.toolbarScaleAuto) setSize('toolbar', computeAutoScale('toolbar'), true);
    if (state.previewScaleAuto) setSize('preview', computeAutoScale('preview'), true);
    if (state.editorScaleAuto) setSize('editor', computeAutoScale('editor'), true);
    if (state.headerBtnScaleAuto) setSize('headerBtn', computeAutoScale('headerBtn'), true);
  }), false, sig);
}