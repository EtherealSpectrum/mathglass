import { clamp } from '../../core/dom.js';
import { getTextOffsetInElement, resolveLatexOffsetAtPoint } from '../../core/latex-click/index.js';
import { findCaretElement, injectLatexCaret, buildBalancedCandidate } from '../preview/index.js';

function resolveDomBoundaryToSourceOffset(previewEl, src, targetNode, targetOffset, isEnd, rectHint, isLight) {
  if (!targetNode || !previewEl.contains(targetNode)) return isEnd ? src.length : 0;
  const elNode = targetNode.nodeType === Node.ELEMENT_NODE ? targetNode : targetNode.parentElement;
  const mathEl = elNode?.closest?.('.np-math-display[data-np-cstart][data-np-cend], .np-math-inline[data-np-cstart][data-np-cend]');
  if (mathEl && previewEl.contains(mathEl)) {
    const tokStart = Number(mathEl.getAttribute('data-np-start'));
    const tokEnd = Number(mathEl.getAttribute('data-np-end'));
    const cs = Number(mathEl.getAttribute('data-np-cstart'));
    const ce = Number(mathEl.getAttribute('data-np-cend'));
    const disp = mathEl.getAttribute('data-np-display') === '1';
    const rawMath = src.slice(cs, ce);
    if (!rawMath.trim()) return clamp(isEnd ? tokEnd : tokStart, 0, src.length);

    const kEl = mathEl.querySelector('mjx-container[jax="SVG"] > svg, mjx-container[jax="SVG"], .katex-html, .katex') || mathEl;
    const kRect = kEl.getBoundingClientRect();
    if (rectHint && kRect.width > 2) {
      if (!isEnd && rectHint.left <= kRect.left + 3) return clamp(cs, 0, src.length);
      if (isEnd && rectHint.right >= kRect.right - 3) return clamp(ce, 0, src.length);
      const localOff = resolveLatexOffsetAtPoint(rawMath, isEnd ? (rectHint.right - 1) : (rectHint.left + 1), (rectHint.top + rectHint.bottom) / 2, mathEl, {
        displayMode: disp, alignLeft: false, isLight, clickTarget: kEl, buildBalancedCandidate, injectLatexCaret, findCaretElement,
      });
      return clamp(cs + localOff, 0, src.length);
    }
    return clamp(isEnd ? ce : cs, 0, src.length);
  }

  const preEl = elNode?.closest?.('pre.phpbb-code[data-np-start][data-np-end]');
  if (preEl && previewEl.contains(preEl)) {
    const tokStart = Number(preEl.getAttribute('data-np-start'));
    const tokEnd = Number(preEl.getAttribute('data-np-end'));
    const leadWs = src.slice(tokStart + 6, tokEnd - 7).length - src.slice(tokStart + 6, tokEnd - 7).trimStart().length;
    return clamp(tokStart + 6 + leadWs + getTextOffsetInElement(preEl, targetNode, targetOffset), tokStart, tokEnd);
  }

  let basePos = 0; let delta = ''; let done = false; let fixedResult = null;
  const walk = node => {
    if (done || !node) return;
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      if (el.classList.contains('mg-np-text-caret') || el.classList.contains('preview-error-msg')) return;
      if (el.classList.contains('np-pos')) {
        const p = Number(el.getAttribute('data-pos'));
        if (!Number.isNaN(p)) { basePos = p; delta = ''; }
        if (el === targetNode) done = true;
        return;
      }
      if (el.classList.contains('np-math-display') || el.classList.contains('np-math-inline') || el.classList.contains('phpbb-code')) {
        const sAttr = Number(el.getAttribute('data-np-start'));
        const eAttr = Number(el.getAttribute('data-np-end'));
        if (el === targetNode || el.contains(targetNode)) { fixedResult = isEnd ? eAttr : sAttr; done = true; return; }
        if (!Number.isNaN(eAttr)) { basePos = eAttr; delta = ''; }
        return;
      }
      if (el === targetNode) {
        const lim = Math.min(targetOffset, el.childNodes.length);
        for (let i = 0; i < lim && !done; i++) walk(el.childNodes[i]);
        done = true;
        return;
      }
      for (let i = 0; i < el.childNodes.length && !done; i++) walk(el.childNodes[i]);
      return;
    }
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === targetNode) { delta += node.nodeValue.slice(0, targetOffset); done = true; }
      else delta += node.nodeValue;
    }
  };
  walk(previewEl);
  if (typeof fixedResult === 'number' && !Number.isNaN(fixedResult)) return clamp(fixedResult, 0, src.length);

  let si = clamp(basePos, 0, src.length);
  for (let ri = 0; ri < delta.length && si < src.length; ri++) {
    const ch = delta[ri];
    if (src.slice(si, si + 2) === '\\$' && ch === '$') si += 2;
    else if (src[si] === ch) si += 1;
    else if (/\s/.test(src[si])) {
      let k = si;
      while (k < src.length && k - si < 12 && /\s/.test(src[k]) && src[k] !== ch) k++;
      si = (src[k] === ch) ? (k + 1) : (si + 1);
    } else si += 1;
  }
  return clamp(si, 0, src.length);
}

/**
 * Handles read-only clipboard copy from the Notepad rendered preview, translating DOM selection back to raw LaTeX/phpBB source.
 * @param {ClipboardEvent} e
 * @param {HTMLTextAreaElement} ta
 * @param {HTMLElement} previewEl
 * @param {HTMLElement} previewWrap
 * @returns {void}
 */
export function handleNotepadPreviewCopy(e, ta, previewEl, previewWrap) {
  if (!e.clipboardData) return;
  const src = ta.value || '';
  if (!src) return;
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.rangeCount > 0 && previewEl.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const rawRects = Array.from(range.getClientRects()).filter(r => r.width >= 1.5 && r.height >= 4);
    const rFirst = rawRects[0] || null;
    const rLast = rawRects[rawRects.length - 1] || null;

    const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const endEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
    const startMath = startEl?.closest?.('.np-math-display[data-np-cstart], .np-math-inline[data-np-cstart]');
    const endMath = endEl?.closest?.('.np-math-display[data-np-cstart], .np-math-inline[data-np-cstart]');

    if (startMath && endMath && startMath === endMath && previewEl.contains(startMath) && rFirst && rLast) {
      const kEl = startMath.querySelector('mjx-container[jax="SVG"] > svg, mjx-container[jax="SVG"], .katex-html, .katex') || startMath;
      const kRect = kEl.getBoundingClientRect();
      if (kRect.width > 2 && rFirst.left <= kRect.left + 3 && rLast.right >= kRect.right - 3) {
        const inner = src.slice(Number(startMath.getAttribute('data-np-cstart')), Number(startMath.getAttribute('data-np-cend'))).trim();
        const copiedSingle = inner || src.slice(Number(startMath.getAttribute('data-np-start')), Number(startMath.getAttribute('data-np-end')));
        e.preventDefault();
        e.clipboardData.setData('text/plain', copiedSingle);
        return;
      }
    }

    let startOff = resolveDomBoundaryToSourceOffset(previewEl, src, range.startContainer, range.startOffset, false, rFirst, isLight);
    let endOff = resolveDomBoundaryToSourceOffset(previewEl, src, range.endContainer, range.endOffset, true, rLast, isLight);
    if (endOff < startOff) [startOff, endOff] = [endOff, startOff];
    if (endOff > startOff) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', src.slice(startOff, endOff));
      return;
    }
  }

  if (previewWrap.contains(document.activeElement)) {
    const s = ta.selectionStart ?? 0;
    const en = ta.selectionEnd ?? s;
    if (en > s) {
      e.preventDefault();
      e.clipboardData.setData('text/plain', src.slice(s, en));
    }
  }
}
