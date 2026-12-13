// Probe measurement — render + LRU cache + DOM measurement.
//
// Χρησιμοποιεί ένα hidden clone element (reusable) για να μην σπάει το layout.
import { renderToString as renderMathToString, getEngine } from '../math-engine.js';
import { buildProbePass, parseColorRgb } from './probe-builder.js';

const probeClones = { display: null, inline: null };

export function getUnscaledRootWidth(liveRoot) {
  if (!liveRoot) return 300;
  if (liveRoot.classList?.contains('mg-busytex-sync-layer')) {
    const w = liveRoot.offsetWidth || liveRoot.scrollWidth || liveRoot.clientWidth;
    if (w > 0) return w;
    const host = liveRoot.closest?.('.mg-busytex-host');
    if (host) {
      const hw = host.clientWidth || host.getBoundingClientRect?.().width;
      if (hw > 0) return hw;
    }
  }
  return liveRoot.getBoundingClientRect?.().width || liveRoot.clientWidth || 300;
}

export function getInlineAvailableWidth(liveRoot) {
  if (!liveRoot) return 300;
  const liveW = getUnscaledRootWidth(liveRoot);
  const cs = getComputedStyle(liveRoot);
  const marginH = (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
  let p = liveRoot.parentElement;
  while (p && p !== document.body && p !== document.documentElement) {
    const pcs = getComputedStyle(p);
    if (pcs.display !== 'inline' && pcs.display !== 'contents') {
      const pRect = p.getBoundingClientRect();
      const padH = (parseFloat(pcs.paddingLeft) || 0) + (parseFloat(pcs.paddingRight) || 0);
      const bdrH = (parseFloat(pcs.borderLeftWidth) || 0) + (parseFloat(pcs.borderRightWidth) || 0);
      const rawInner = pRect.width - bdrH - padH;
      const clientInner = p.clientWidth > 0 ? (p.clientWidth - padH) : rawInner;
      const innerW = (rawInner - clientInner > 2) ? clientInner : rawInner;
      const avail = innerW - marginH;
      if (avail > 20) return Math.max(40, avail, liveW || 0);
      break;
    }
    p = p.parentElement;
  }
  return Math.max(40, liveW || 300);
}

export function getReusableProbeClone(liveRoot, displayMode, inlineMaxWidth = null) {
  const cs = getComputedStyle(liveRoot);
  const slotKey = displayMode ? 'display' : 'inline';
  let clone = probeClones[slotKey];
  if (!clone || !clone.isConnected) {
    clone = document.createElement(displayMode ? 'div' : 'span');
    clone.className = displayMode ? 'mg-probe-display' : 'mg-probe-inline';
    clone.setAttribute('aria-hidden', 'true');
    clone.style.position = 'fixed';
    clone.style.left = '-99999px';
    clone.style.top = '0';
    clone.style.visibility = 'hidden';
    clone.style.pointerEvents = 'none';
    clone.style.margin = '0';
    clone.style.boxSizing = 'border-box';
    clone.style.contain = 'layout style';
    if (!displayMode) {
      clone.style.display = 'inline-block';
      clone.style.width = 'auto';
    }
    document.body.appendChild(clone);
    probeClones[slotKey] = clone;
  }

  const inSyncLayer = Boolean(liveRoot?.classList?.contains('mg-busytex-sync-layer'));
  const nextWidth = displayMode
    ? (inSyncLayer ? 'auto' : `${Math.max(40, getUnscaledRootWidth(liveRoot))}px`)
    : 'auto';
  const nextMaxWidth = displayMode
    ? 'none'
    : `${Math.max(40, inlineMaxWidth ?? getInlineAvailableWidth(liveRoot))}px`;
  const nextWhiteSpace = displayMode ? (cs.whiteSpace || 'normal') : (cs.whiteSpace || 'pre-wrap');
  const nextWordBreak = cs.wordBreak || 'normal';
  const nextOverflowWrap = cs.overflowWrap || 'normal';

  if (
    clone.__mgFontSize !== cs.fontSize ||
    clone.__mgFontFamily !== cs.fontFamily ||
    clone.__mgLineHeight !== cs.lineHeight ||
    clone.__mgLetterSpacing !== cs.letterSpacing ||
    clone.__mgTextAlign !== cs.textAlign ||
    clone.__mgWhiteSpace !== nextWhiteSpace ||
    clone.__mgWordBreak !== nextWordBreak ||
    clone.__mgOverflowWrap !== nextOverflowWrap ||
    clone.__mgWidth !== nextWidth ||
    clone.__mgMaxWidth !== nextMaxWidth ||
    clone.__mgPadLeft !== cs.paddingLeft ||
    clone.__mgPadRight !== cs.paddingRight
  ) {
    clone.__mgFontSize = cs.fontSize;
    clone.__mgFontFamily = cs.fontFamily;
    clone.__mgLineHeight = cs.lineHeight;
    clone.__mgLetterSpacing = cs.letterSpacing;
    clone.__mgTextAlign = cs.textAlign;
    clone.__mgWhiteSpace = nextWhiteSpace;
    clone.__mgWordBreak = nextWordBreak;
    clone.__mgOverflowWrap = nextOverflowWrap;
    clone.__mgWidth = nextWidth;
    clone.__mgMaxWidth = nextMaxWidth;
    clone.__mgPadLeft = cs.paddingLeft;
    clone.__mgPadRight = cs.paddingRight;

    clone.style.fontSize = cs.fontSize;
    clone.style.fontFamily = cs.fontFamily;
    clone.style.lineHeight = cs.lineHeight;
    clone.style.letterSpacing = cs.letterSpacing;
    clone.style.textAlign = cs.textAlign;
    clone.style.whiteSpace = nextWhiteSpace;
    clone.style.wordBreak = nextWordBreak;
    clone.style.overflowWrap = nextOverflowWrap;
    clone.style.width = nextWidth;
    clone.style.maxWidth = nextMaxWidth;
    clone.style.paddingLeft = cs.paddingLeft;
    clone.style.paddingRight = cs.paddingRight;
  }
  return clone;
}

export function scoreProbe(p, targetX, targetY) {
  const dyOutside = targetY < p.top ? (p.top - targetY) : (targetY > p.bottom ? (targetY - p.bottom) : 0);
  const dyCenter = Math.abs(targetY - (p.top + p.bottom) * 0.5);
  const dx = Math.abs(targetX - (p.left + p.right) * 0.5);
  return (dyOutside * 24) * (dyOutside * 24) + (dyCenter * 1.4) * (dyCenter * 1.4) + dx * dx;
}

const probeMeasureCache = new Map();
const PROBE_CACHE_MAX = 200;

function findEnclosingMathRow(ruleEl, cloneK) {
  if (!ruleEl || !cloneK) return cloneK;
  const inSvg = Boolean(ruleEl.closest?.('svg'));
  let cur = ruleEl.parentElement;
  if (inSvg) {
    while (cur && cur !== cloneK) {
      const mml = cur.getAttribute?.('data-mml-node');
      if (mml && mml !== 'mspace' && mml !== 'mstyle' && mml !== 'mpadded') {
        return cur;
      }
      cur = cur.parentElement;
    }
    return cloneK;
  }
  while (cur && cur !== cloneK) {
    const cls = cur.classList;
    if (
      cls?.contains?.('katex-rule') ||
      cls?.contains?.('rule') ||
      cls?.contains?.('rlap') ||
      cls?.contains?.('sizing')
    ) {
      cur = cur.parentElement;
      continue;
    }
    return cur;
  }
  return cloneK;
}

function collectCloneInkBoxes(rootEl, cloneKRect, probeRuleEls) {
  const boxes = [];
  if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return boxes;

  const pushRect = r => {
    if (!r || (r.width <= 0 && r.height <= 0)) return;
    boxes.push({
      left: r.left - cloneKRect.left,
      top: r.top - cloneKRect.top,
      right: r.right - cloneKRect.left,
      bottom: r.bottom - cloneKRect.top,
    });
  };

  const hasSvg = Boolean(rootEl.tagName === 'MJX-CONTAINER' || rootEl.querySelector('svg'));
  const katexHtml = rootEl.querySelector('.katex-html');

  if (hasSvg && !katexHtml) {
    const nodes = rootEl.querySelectorAll('path, rect, use, circle, ellipse, polygon, polyline, line, text');
    for (const node of nodes) {
      if (probeRuleEls.has(node)) continue;
      if (node.tagName === 'rect' || node.tagName === 'RECT') {
        if (node.getAttribute('data-bgcolor') === 'true') {
          const rgb = parseColorRgb(node.getAttribute('fill') || '');
          if (rgb && rgb.r === 2) continue;
        }
      }
      pushRect(node.getBoundingClientRect?.());
    }
    return boxes;
  }

  const scope = katexHtml || rootEl;
  const nodes = scope.querySelectorAll('svg, .frac-line, .sqrt-sign, .stretchy, .katex-rule, .rule, span');
  for (const node of nodes) {
    if (probeRuleEls.has(node)) continue;
    if (node.closest?.('.katex-mathml')) continue;
    const cls = node.classList;
    if (cls?.contains?.('pstrut') || cls?.contains?.('nulldelimiter') || cls?.contains?.('mspace')) continue;
    const isGeom =
      node.tagName === 'SVG' ||
      node.tagName === 'svg' ||
      cls?.contains?.('frac-line') ||
      cls?.contains?.('sqrt-sign') ||
      cls?.contains?.('stretchy') ||
      cls?.contains?.('katex-rule') ||
      cls?.contains?.('rule');
    let hasDirectText = false;
    if (!isGeom && node.childNodes) {
      for (const ch of node.childNodes) {
        if (ch.nodeType === 3 && ch.nodeValue && ch.nodeValue.trim().length > 0) {
          hasDirectText = true;
          break;
        }
      }
    }
    if (isGeom || hasDirectText) {
      pushRect(node.getBoundingClientRect?.());
    }
  }
  return boxes;
}

export function measureBatchInDom(probedTex, probeMeta, liveRoot, liveKatexEl, { displayMode, alignLeft, inlineMaxWidth = null }) {
  const html = renderMathToString(probedTex, {
    throwOnError: true,
    displayMode,
    fleqn: alignLeft,
  });

  const liveKRect = liveKatexEl.getBoundingClientRect();
  const clone = getReusableProbeClone(liveRoot, displayMode, inlineMaxWidth);
  clone.innerHTML = html;

  try {
    const cloneK = clone.querySelector('mjx-container[jax="SVG"], mjx-container, .katex-display > .katex, .katex') || clone;
    if (liveRoot?.classList?.contains('mg-busytex-sync-layer') && cloneK !== clone) {
      cloneK.style.margin = '0';
      cloneK.style.display = 'inline-block';
      cloneK.style.textAlign = 'left';
    }
    const cloneKRect = cloneK.getBoundingClientRect();
    const matchedRules = [];
    const probeRuleEls = new Set();
    const rules = clone.querySelectorAll('rect[data-bgcolor="true"], g[data-mml-node="mspace"] > rect[fill], .katex-rule, .rule');

    for (const ruleEl of rules) {
      const styleAttr = ruleEl.getAttribute('style') || '';
      const rawStyle =
        ruleEl.getAttribute('fill') ||
        ruleEl.style.borderTopColor ||
        ruleEl.style.borderColor ||
        ruleEl.style.color ||
        styleAttr;
      let rgb = parseColorRgb(rawStyle);
      if (!rgb) {
        const ruleCs = getComputedStyle(ruleEl);
        rgb = parseColorRgb(ruleCs.fill) || parseColorRgb(ruleCs.borderTopColor) || parseColorRgb(ruleCs.color);
      }
      if (!rgb || rgb.r !== 2) continue;
      const id = ((rgb.g & 0xff) << 8) | (rgb.b & 0xff);
      if (id < 1 || id > probeMeta.length) continue;

      const r = ruleEl.getBoundingClientRect();
      if (r.height <= 0 && r.top === 0 && r.bottom === 0) continue;

      probeRuleEls.add(ruleEl);
      matchedRules.push({ ruleEl, meta: probeMeta[id - 1], r });
    }

    const inkBoxes = collectCloneInkBoxes(cloneK, cloneKRect, probeRuleEls);
    const groupBoundsCache = new WeakMap();
    const probes = [];

    for (const { ruleEl, meta, r } of matchedRules) {
      const h = Math.max(2, r.bottom - r.top);
      const ruleTop = r.top - cloneKRect.top;
      const ruleBottom = r.bottom - cloneKRect.top;
      const fallbackTop = ruleTop - h * 2.6;
      const fallbackBottom = ruleBottom + h * 0.8;

      const rowEl = findEnclosingMathRow(ruleEl, cloneK);
      let gBounds = rowEl ? groupBoundsCache.get(rowEl) : null;
      if (!gBounds && rowEl) {
        const rowInk = rowEl === cloneK ? inkBoxes : collectCloneInkBoxes(rowEl, cloneKRect, probeRuleEls);
        if (rowInk.length > 0) {
          let gTop = Infinity;
          let gBottom = -Infinity;
          for (const b of rowInk) {
            if (b.top < gTop) gTop = b.top;
            if (b.bottom > gBottom) gBottom = b.bottom;
          }
          gBounds = { top: gTop, bottom: gBottom };
        } else {
          const gr = rowEl.getBoundingClientRect?.();
          gBounds = (gr && (gr.height > 0 || gr.width > 0))
            ? { top: gr.top - cloneKRect.top, bottom: gr.bottom - cloneKRect.top }
            : { top: fallbackTop, bottom: fallbackBottom };
        }
        groupBoundsCache.set(rowEl, gBounds);
      }

      probes.push({
        offset: meta.offset,
        scopeId: meta.scopeId,
        left: r.left - cloneKRect.left,
        right: r.right - cloneKRect.left,
        top: fallbackTop,
        bottom: fallbackBottom,
        ruleTop,
        ruleBottom,
        groupTop: gBounds ? gBounds.top : fallbackTop,
        groupBottom: gBounds ? gBounds.bottom : fallbackBottom,
      });
    }

    return {
      probes,
      inkBoxes,
      cloneWidth: cloneKRect.width,
      cloneHeight: cloneKRect.height,
      liveKRect,
    };
  } finally {
    clone.textContent = '';
  }
}

export function getCachedProbes(texSource, liveRoot, liveKatexEl, { displayMode, alignLeft }) {
  const cs = getComputedStyle(liveRoot);
  const inlineMaxWidth = displayMode ? null : getInlineAvailableWidth(liveRoot);
  const widthKey = displayMode
    ? Math.round(Math.max(40, getUnscaledRootWidth(liveRoot)))
    : Math.round(inlineMaxWidth);
  const cacheKey = `${getEngine()}:${displayMode ? '1' : '0'}:${alignLeft ? '1' : '0'}:${cs.fontSize}:${cs.lineHeight}:${widthKey}:${texSource}`;
  const cached = probeMeasureCache.get(cacheKey);
  if (cached) {
    probeMeasureCache.delete(cacheKey);
    probeMeasureCache.set(cacheKey, cached);
    return {
      probes: cached.probes,
      inkBoxes: cached.inkBoxes,
      cloneWidth: cached.cloneWidth,
      cloneHeight: cached.cloneHeight,
      liveKRect: liveKatexEl.getBoundingClientRect(),
    };
  }
  const { probeMeta, probedTex } = buildProbePass(texSource);
  const measured = measureBatchInDom(probedTex, probeMeta, liveRoot, liveKatexEl, { displayMode, alignLeft, inlineMaxWidth });
  const entry = {
    probes: measured.probes,
    inkBoxes: measured.inkBoxes,
    cloneWidth: measured.cloneWidth,
    cloneHeight: measured.cloneHeight,
  };
  if (probeMeasureCache.size >= PROBE_CACHE_MAX) {
    const oldest = probeMeasureCache.keys().next().value;
    probeMeasureCache.delete(oldest);
  }
  probeMeasureCache.set(cacheKey, entry);
  return measured;
}

export function resolveCoarseToFine(trimmed, clickX, clickY, liveRoot, liveKatexEl, { displayMode, alignLeft, injectLatexCaret, findCaretElement }) {
  if (typeof injectLatexCaret !== 'function' || typeof findCaretElement !== 'function') return null;
  const { chosen } = buildProbePass(trimmed);
  if (!chosen.length) return 0;

  const liveKRect = liveKatexEl.getBoundingClientRect();
  const inSyncLayer = Boolean(liveKatexEl?.closest?.('.mg-busytex-sync-layer'));
  const unscaledW = (inSyncLayer && liveKatexEl.offsetWidth > 0) ? liveKatexEl.offsetWidth : liveKRect.width;
  const unscaledH = (inSyncLayer && liveKatexEl.offsetHeight > 0) ? liveKatexEl.offsetHeight : liveKRect.height;
  const mapX = liveKRect.width > 0 ? unscaledW / liveKRect.width : 1;
  const mapY = liveKRect.height > 0 ? unscaledH / liveKRect.height : 1;
  const targetX = (clickX - liveKRect.left) * mapX;
  const targetY = (clickY - liveKRect.top) * mapY;

  const inlineMaxWidth = displayMode ? null : getInlineAvailableWidth(liveRoot);
  const clone = getReusableProbeClone(liveRoot, displayMode, inlineMaxWidth);

  const testOffset = offset => {
    try {
      const tex = injectLatexCaret(trimmed, offset);
      clone.innerHTML = renderMathToString(tex, {
        throwOnError: false,
        displayMode,
        fleqn: alignLeft,
      });
      const caretEl = findCaretElement(clone);
      if (!caretEl) return null;
      const cloneK = clone.querySelector('mjx-container[jax="SVG"], mjx-container, .katex-display > .katex, .katex') || clone;
      const cloneKRect = cloneK.getBoundingClientRect();
      const r = caretEl.getBoundingClientRect();
      const probe = {
        offset,
        left: r.left - cloneKRect.left,
        right: r.right - cloneKRect.left,
        top: r.top - cloneKRect.top,
        bottom: r.bottom - cloneKRect.top,
      };
      return { offset, score: scoreProbe(probe, targetX, targetY) };
    } catch {
      return null;
    }
  };

  try {
    const step = Math.max(1, Math.floor(chosen.length / 14));
    let bestIdx = 0;
    let bestScore = Infinity;

    for (let idx = 0; idx < chosen.length; idx += step) {
      const res = testOffset(chosen[idx].offset);
      if (res && res.score < bestScore) {
        bestScore = res.score;
        bestIdx = idx;
      }
    }
    if ((chosen.length - 1) % step !== 0) {
      const lastIdx = chosen.length - 1;
      const res = testOffset(chosen[lastIdx].offset);
      if (res && res.score < bestScore) {
        bestScore = res.score;
        bestIdx = lastIdx;
      }
    }

    const lo = Math.max(0, bestIdx - step);
    const hi = Math.min(chosen.length - 1, bestIdx + step);
    let bestOffset = chosen[bestIdx].offset;

    for (let idx = lo; idx <= hi; idx++) {
      const res = testOffset(chosen[idx].offset);
      if (res && res.score < bestScore) {
        bestScore = res.score;
        bestOffset = res.offset;
      }
    }
    return bestOffset;
  } finally {
    clone.textContent = '';
  }
}