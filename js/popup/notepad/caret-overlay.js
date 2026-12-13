import { $, on } from '../../core/dom.js';

const overlayMetricsCache = new WeakMap();
let taMetricsCache = new WeakMap();

function getCachedTextareaMetrics(ta) {
  if (!ta) return null;
  const cached = taMetricsCache.get(ta);
  if (cached && cached.fontSize === ta.style.fontSize) {
    return cached;
  }
  const cs = getComputedStyle(ta);
  const next = {
    ta,
    fontSize: ta.style.fontSize,
    computedFontSize: cs.fontSize,
    fontSizeNum: parseFloat(cs.fontSize) || 16,
    padLeft: parseFloat(cs.paddingLeft) || 12,
    padTop: parseFloat(cs.paddingTop) || 10,
    padBottom: parseFloat(cs.paddingBottom) || 10,
  };
  taMetricsCache.set(ta, next);
  return next;
}

if (typeof window !== 'undefined') {
  const invalidateAll = () => {
    taMetricsCache = new WeakMap();
  };
  window.__invalidateNotepadMetricsCache = invalidateAll;
  window.__invalidateCaretMetricsCache = invalidateAll;
}

function syncHighlightOverlay(ta, pre) {
  if (!ta || !pre) return;
  const key = `${ta.offsetWidth}:${ta.clientWidth}:${pre.offsetWidth}:${pre.clientWidth}:${ta.style.fontSize}:${pre.style.fontSize}`;
  if (overlayMetricsCache.get(pre) !== key) {
    overlayMetricsCache.set(pre, key);
    const taCs = getComputedStyle(ta);
    const preCs = getComputedStyle(pre);
    const taBorderW = (parseFloat(taCs.borderLeftWidth) || 0) + (parseFloat(taCs.borderRightWidth) || 0);
    const preBorderW = (parseFloat(preCs.borderLeftWidth) || 0) + (parseFloat(preCs.borderRightWidth) || 0);
    const deltaSb = Math.max(0, ta.offsetWidth - ta.clientWidth - taBorderW) - Math.max(0, pre.offsetWidth - pre.clientWidth - preBorderW);
    const basePr = parseFloat(taCs.paddingRight) || 0;
    pre.style.paddingRight = deltaSb !== 0 ? `${Math.max(0, basePr + deltaSb)}px` : '';
  }
  pre.scrollTop = ta.scrollTop;
  pre.scrollLeft = ta.scrollLeft;
}

function prepareMirrorAndMeasure(mirror, val, pos, syncPaddingAndScroll) {
  const isEmptyLine = (pos === 0 || val[pos - 1] === '\n') && (pos === val.length || val[pos] === '\n');
  if (!isEmptyLine) {
    mirror.textContent = val;
    syncPaddingAndScroll();
    const tn = mirror.firstChild;
    if (tn && tn.nodeType === Node.TEXT_NODE) {
      const range = document.createRange();
      if (pos < val.length && val[pos] !== '\n') {
        const code = val.charCodeAt(pos);
        const end = (code >= 0xD800 && code <= 0xDBFF && pos + 1 < val.length) ? pos + 2 : pos + 1;
        range.setStart(tn, pos);
        range.setEnd(tn, end);
        const rects = range.getClientRects();
        if (rects.length > 0) return { left: rects[0].left, top: rects[0].top, height: rects[0].height };
      } else if (pos > 0 && val[pos - 1] !== '\n') {
        const code = val.charCodeAt(pos - 1);
        const start = (code >= 0xDC00 && code <= 0xDFFF && pos >= 2) ? pos - 2 : pos - 1;
        range.setStart(tn, start);
        range.setEnd(tn, pos);
        const rects = range.getClientRects();
        if (rects.length > 0) return { left: rects[rects.length - 1].right, top: rects[rects.length - 1].top, height: rects[rects.length - 1].height };
      }
    }
  }
  mirror.textContent = '';
  const probe = document.createElement('span');
  probe.className = 'np-caret-probe';
  probe.textContent = '\u200b';
  mirror.append(document.createTextNode(val.slice(0, pos)), probe, document.createTextNode(val.slice(pos) || ' '));
  syncPaddingAndScroll();
  const r = probe.getBoundingClientRect();
  return { left: r.left, top: r.top, height: r.height };
}

function createCaretController({ wrapId, taId, preId, mirrorId, caretId, isEligible }) {
  const update = (resetBlink = false) => {
    const wrap = $(wrapId), ta = $(taId), pre = $(preId);
    const mirror = $(mirrorId), caretEl = $(caretId);
    if (!wrap || !ta || !mirror || !caretEl) return;

    const isVisible = isEligible() &&
      document.activeElement === ta &&
      ta.selectionStart === ta.selectionEnd;

    if (!isVisible) {
      caretEl.style.display = 'none';
      wrap.classList.remove('np-custom-caret-active');
      return;
    }

    const metrics = getCachedTextareaMetrics(ta);
    mirror.style.fontSize = ta.style.fontSize || metrics.computedFontSize;
    mirror.style.paddingRight = '';
    const pos = Math.max(0, Math.min(ta.value.length, ta.selectionEnd ?? ta.value.length));
    const val = (ta.value || '').replace(/\r\n?/g, '\n');

    const measured = prepareMirrorAndMeasure(mirror, val, pos, () => {
      syncHighlightOverlay(ta, mirror);
      if (pre) syncHighlightOverlay(ta, pre);
    });

    const wrapRect = wrap.getBoundingClientRect();
    if (wrapRect.width <= 0 || wrapRect.height <= 0) {
      caretEl.style.display = 'none';
      wrap.classList.remove('np-custom-caret-active');
      return;
    }

    const syntaxActive = document.documentElement.getAttribute('data-syntax') === 'true' && pre && pre.scrollHeight > 0;
    const scrollClampY = (syntaxActive ? pre.scrollTop : ta.scrollTop) - mirror.scrollTop;
    const scrollClampX = (syntaxActive ? pre.scrollLeft : ta.scrollLeft) - mirror.scrollLeft;
    const maxCaretX = Math.max(metrics.padLeft, wrap.clientWidth - Math.max(0, ta.offsetWidth - ta.clientWidth) - 4);

    let left = measured.left - wrapRect.left - scrollClampX;
    const top = measured.top - wrapRect.top - scrollClampY;
    const height = Math.max(14, Math.round(measured.height || Math.round(metrics.fontSizeNum * 1.28)));
    if (left > maxCaretX && left <= maxCaretX + 16) left = maxCaretX;

    if (top + height < 2 || top > wrap.clientHeight - 2 || left < 2 || left > wrap.clientWidth - 2) {
      caretEl.style.display = 'none';
      wrap.classList.add('np-custom-caret-active');
      return;
    }

    caretEl.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
    caretEl.style.height = `${height}px`;
    caretEl.style.display = 'block';
    wrap.classList.add('np-custom-caret-active');

    if (resetBlink) {
      if (!caretEl.classList.contains('is-blinking')) caretEl.classList.add('is-blinking');
      else if (typeof caretEl.getAnimations === 'function') {
        const anims = caretEl.getAnimations();
        if (anims.length > 0) anims.forEach(a => { try { a.currentTime = 0; } catch { } });
        else { caretEl.classList.remove('is-blinking'); requestAnimationFrame(() => caretEl.classList.add('is-blinking')); }
      } else {
        caretEl.classList.remove('is-blinking');
        requestAnimationFrame(() => caretEl.classList.add('is-blinking'));
      }
    } else if (!caretEl.classList.contains('is-blinking')) {
      caretEl.classList.add('is-blinking');
    }
  };

  const ensureVisible = (opts = {}) => {
    const wrap = $(wrapId), ta = $(taId), pre = $(preId), mirror = $(mirrorId);
    if (!wrap || !ta || !mirror) return;
    if (!isEligible()) return;

    const metrics = getCachedTextareaMetrics(ta);
    mirror.style.fontSize = ta.style.fontSize || metrics.computedFontSize;
    mirror.style.paddingRight = '';
    const pos = Math.max(0, Math.min(ta.value.length, (ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd) ?? ta.value.length));
    const val = (ta.value || '').replace(/\r\n?/g, '\n');

    const measured = prepareMirrorAndMeasure(mirror, val, pos, () => {
      syncHighlightOverlay(ta, mirror);
      if (pre) syncHighlightOverlay(ta, pre);
    });

    const wrapRect = wrap.getBoundingClientRect();
    if (wrapRect.width <= 0 || wrapRect.height <= 0) return;
    const h = Math.max(14, Math.round(measured.height || Math.round(metrics.fontSizeNum * 1.28)));
    const relTop = measured.top - wrapRect.top - (ta.scrollTop - mirror.scrollTop);
    const maxScrollTop = Math.max(0, ta.scrollHeight - ta.clientHeight);
    if (opts?.center) {
      const docY = (measured.top - wrapRect.top) + mirror.scrollTop;
      ta.scrollTop = Math.max(0, Math.min(maxScrollTop, docY - Math.max(metrics.padTop, (ta.clientHeight - h) * 0.42)));
    } else if (relTop < metrics.padTop) {
      ta.scrollTop = Math.max(0, ta.scrollTop - (metrics.padTop - relTop) - 6);
    } else if (relTop + h > ta.clientHeight - metrics.padBottom) {
      ta.scrollTop = Math.min(maxScrollTop, ta.scrollTop + (relTop + h - (ta.clientHeight - metrics.padBottom)) + 6);
    }
    if (pre) syncHighlightOverlay(ta, pre);
    update(true);
  };

  const attach = sig => {
    const ta = $(taId), pre = $(preId);
    if (!ta) return;

    const syncOverlay = () => syncHighlightOverlay(ta, pre);
    let caretRafId = 0, caretPendingReset = false, pendingClickFocus = null;
    const refreshCaret = (resetBlink = false) => {
      if (resetBlink) caretPendingReset = true;
      if (caretRafId) return;
      caretRafId = requestAnimationFrame(() => {
        caretRafId = 0;
        const rb = caretPendingReset; caretPendingReset = false;
        update(rb);
      });
    };

    on(ta, 'pointerdown', () => {
      pendingClickFocus = document.activeElement !== ta ? { top: ta.scrollTop, left: ta.scrollLeft, at: performance.now() } : null;
    }, true, sig);
    on(ta, 'focus', () => {
      if (pendingClickFocus && performance.now() - pendingClickFocus.at < 250) {
        const { top, left } = pendingClickFocus;
        pendingClickFocus = null;
        if (Math.abs(ta.scrollTop - top) > 2 || Math.abs(ta.scrollLeft - left) > 2) { ta.scrollTop = top; ta.scrollLeft = left; }
      }
      if (pre) syncOverlay();
      refreshCaret(true);
    }, false, sig);

    for (const ev of ['scroll', 'input', 'click', 'keyup', 'mouseup']) {
      on(ta, ev, () => {
        if (pre) syncOverlay();
        refreshCaret(ev === 'input' || ev === 'keyup' || ev === 'click');
      }, ev === 'scroll' ? { passive: true } : false, sig);
    }
    on(ta, 'keydown', () => refreshCaret(true), false, sig);
    on(ta, 'blur', () => update(false), false, sig);
    on(document, 'selectionchange', () => { if (document.activeElement === ta) refreshCaret(false); }, false, sig);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => { if (pre) syncOverlay(); update(false); });
      ro.observe(ta);
      sig.addEventListener('abort', () => ro.disconnect(), { once: true });
    }
    requestAnimationFrame(() => { if (pre) syncOverlay(); update(false); });
  };

  return { update, ensureVisible, attach };
}

const notepadCaret = createCaretController({
  wrapId: '#notepad-highlight-wrap',
  taId: '#notepad-input',
  preId: '#notepad-highlight',
  mirrorId: '#notepad-caret-mirror',
  caretId: '#notepad-editor-caret',
  isEligible: () => document.body.classList.contains('notepad-open') &&
    !document.body.classList.contains('notepad-reader-mode'),
});

const latexCaret = createCaretController({
  wrapId: '#latex-highlight-wrap',
  taId: '#latex-input',
  preId: '#latex-highlight',
  mirrorId: '#latex-caret-mirror',
  caretId: '#latex-editor-caret',
  isEligible: () => !document.body.classList.contains('notepad-open'),
});

/**
 * Updates the custom blinking caret overlay inside the Notepad source editor.
 * @param {boolean} [resetBlink=false]
 * @returns {void}
 */
export function updateNotepadEditorCaret(resetBlink = false) {
  notepadCaret.update(resetBlink);
}

/**
 * Scrolls `#notepad-input` just enough (or centered when `{ center: true }`) to keep the editor caret visible and refreshes caret overlay.
 * @param {{ center?: boolean }} [opts]
 * @returns {void}
 */
export function ensureNotepadCaretVisible(opts = {}) {
  notepadCaret.ensureVisible(opts);
}

/**
 * Updates the custom blinking caret overlay inside the main LaTeX Editor.
 * @param {boolean} [resetBlink=false]
 * @returns {void}
 */
export function updateLatexEditorCaret(resetBlink = false) {
  latexCaret.update(resetBlink);
}

/**
 * Scrolls `#latex-input` just enough (or centered when `{ center: true }`) to keep the editor caret visible and refreshes caret overlay.
 * @param {{ center?: boolean }} [opts]
 * @returns {void}
 */
export function ensureLatexCaretVisible(opts = {}) {
  latexCaret.ensureVisible(opts);
}

/**
 * Initializes custom blinking violet carets and highlight overlay synchronization for both LaTeX Editor and Notepad.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initCaretOverlay(ac) {
  const sig = ac.signal;
  window.__refreshNotepadCaret = (resetBlink = false) => updateNotepadEditorCaret(resetBlink);
  window.__ensureNotepadCaretVisible = opts => ensureNotepadCaretVisible(opts);
  window.__refreshLatexCaret = (resetBlink = false) => updateLatexEditorCaret(resetBlink);
  window.__ensureLatexCaretVisible = opts => ensureLatexCaretVisible(opts);
  notepadCaret.attach(sig);
  latexCaret.attach(sig);
}
