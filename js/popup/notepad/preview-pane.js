import { on, rafThrottle } from '../../core/dom.js';
import { state } from '../settings/index.js';
import { npState } from './state.js';
import { renderHybridPreview } from './render.js';
import { updateNotepadCursorTracking } from './cursor-sync.js';
import { attachErrorJumpHandlers } from './error-jump.js';
import { handleNotepadPreviewCopy } from './copy-helper.js';

const desktopImgCache = new Map();

/**
 * Binds read-only copy, clickable LaTeX error jump, Desktop image IPC proxy fallback,
 * wheel horizontal scrolling, programmatic vs user scroll tracking, and ResizeObserver.
 *
 * @param {HTMLElement} previewWrap
 * @param {HTMLElement} previewEl
 * @param {HTMLTextAreaElement} ta
 * @param {AbortSignal} sig
 * @returns {void}
 */
export function bindNotepadPreviewPane(previewWrap, previewEl, ta, sig) {
  if (!previewWrap || !previewEl) return;

  attachErrorJumpHandlers(previewWrap, ta, () => {
    state.notepadUserScrolled = false;
    npState.lastCursorPos = -1;
    npState.lastSelStart = -1;
    npState.lastSelEnd = -1;
    renderHybridPreview(true, true, true);
  }, sig);

  if (typeof window !== 'undefined' && window.mathglassDesktop?.fetchImageDataUrl) {
    on(previewEl, 'error', async e => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG' || img.dataset.mgProxied === '1') return;
      const rawSrc = img.getAttribute('src') || '';
      if (!/^https?:\/\//i.test(rawSrc)) return;
      img.dataset.mgProxied = '1';
      let dataUrl = desktopImgCache.get(rawSrc);
      if (dataUrl === undefined) {
        dataUrl = await window.mathglassDesktop.fetchImageDataUrl(rawSrc).catch(() => null);
        if (desktopImgCache.size >= 80) desktopImgCache.delete(desktopImgCache.keys().next().value);
        desktopImgCache.set(rawSrc, dataUrl || null);
      }
      if (dataUrl && img.isConnected) img.src = dataUrl;
    }, true, sig);
  }

  on(previewWrap, 'copy', e => handleNotepadPreviewCopy(e, ta, previewEl, previewWrap), false, sig);

  on(previewWrap, 'wheel', e => {
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const maxY = previewWrap.scrollHeight - previewWrap.clientHeight;
    if (maxY > 1) {
      const atEnd = e.deltaY > 0 ? previewWrap.scrollTop >= maxY - 1 : previewWrap.scrollTop <= 1;
      if (!atEnd) return;
    }
    let hTarget = e.target?.closest?.('.np-math-display, pre.phpbb-code, table.phpbb-table');
    while (hTarget && hTarget !== previewWrap && hTarget.scrollWidth <= hTarget.clientWidth + 1) {
      hTarget = hTarget.parentElement?.closest?.('.np-math-display, pre.phpbb-code, table.phpbb-table');
    }
    if (!hTarget || hTarget.scrollWidth <= hTarget.clientWidth + 1) {
      hTarget = previewWrap.scrollWidth > previewWrap.clientWidth + 1 ? previewWrap : null;
    }
    if (!hTarget) return;
    const before = hTarget.scrollLeft;
    hTarget.scrollLeft += e.deltaY;
    if (hTarget.scrollLeft !== before) e.preventDefault();
  }, { passive: false }, sig);

  on(previewWrap, 'scroll', () => {
    if (npState.progScrolling) return;
    const same = Math.abs(previewWrap.scrollLeft - npState.lastProgWrap.left) < 2 &&
                 Math.abs(previewWrap.scrollTop - npState.lastProgWrap.top) < 2;
    if (!same) state.notepadUserScrolled = true;
  }, { passive: true }, sig);

  on(previewEl, 'scroll', e => {
    if (npState.progScrolling) return;
    const t = e.target;
    if (!t || t === previewEl) return;
    if (t === npState.lastProgMath.el && Math.abs(t.scrollLeft - npState.lastProgMath.left) < 2) return;
    state.notepadUserScrolled = true;
  }, { passive: true, capture: true }, sig);

  if (typeof ResizeObserver !== 'undefined') {
    let lastPreviewW = Math.round(previewEl.clientWidth);
    const previewRo = new ResizeObserver(rafThrottle(() => {
      if (!npState.notepadOpen || !previewEl.isConnected) return;
      const w = Math.round(previewEl.clientWidth);
      if (w <= 0 || w === lastPreviewW) return;
      lastPreviewW = w;
      updateNotepadCursorTracking(false);
    }));
    previewRo.observe(previewEl);
    sig.addEventListener('abort', () => previewRo.disconnect(), { once: true });
  }
}
