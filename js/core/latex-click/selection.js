// Selection highlighting πάνω σε KaTeX.
//
// Σχεδιάζει overlay rects πάνω από τους επιλεγμένους χαρακτήρες χρησιμοποιώντας
// τις probe θέσεις. Δεν αλλάζει το DOM του KaTeX.
import { isEngineReady } from '../math-engine.js';
import { readLatexTokenEnd, findMatchingBraceEnd } from '../latex/parsing.js';
import { getCachedProbes } from './probe-measure.js';

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function skipHorizWs(s, i) {
  while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  return i;
}

const DELIM_COMMANDS = new Set([
  '\\left', '\\right', '\\middle',
  '\\bigl', '\\bigr', '\\Bigl', '\\Bigr',
  '\\biggl', '\\biggr', '\\Biggl', '\\Biggr',
  '\\big', '\\Big', '\\bigg', '\\Bigg',
]);

function snapSelectionBounds(s, rawStart, rawEnd) {
  let tStart = rawStart;
  let tEnd = rawEnd;
  const n = s.length;
  let i = 0;

  while (i < n) {
    const ch = s[i];
    if (ch === '%') {
      const nl = s.indexOf('\n', i);
      i = nl === -1 ? n : nl + 1;
      continue;
    }
    if (ch === '\\') {
      if (s.startsWith('\\begin{', i)) {
        const endB = s.indexOf('}', i + 7);
        if (endB !== -1) {
          let spanEnd = endB + 1;
          const envName = s.slice(i + 7, endB).trim();
          if ((envName === 'array' || envName === 'tabular') && s[spanEnd] === '{') {
            const specEnd = findMatchingBraceEnd(s, spanEnd);
            if (specEnd !== -1) spanEnd = specEnd + 1;
          }
          if (tStart > i && tStart < spanEnd) tStart = i;
          if (tEnd > i && tEnd < spanEnd) tEnd = spanEnd;
          i = spanEnd;
          continue;
        }
      }
      if (s.startsWith('\\end{', i)) {
        const endE = s.indexOf('}', i + 5);
        if (endE !== -1) {
          const spanEnd = endE + 1;
          if (tStart > i && tStart < spanEnd) tStart = i;
          if (tEnd > i && tEnd < spanEnd) tEnd = spanEnd;
          i = spanEnd;
          continue;
        }
      }
      const cmdEnd = readLatexTokenEnd(s, i);
      const cmd = s.slice(i, cmdEnd);
      let spanEnd = cmdEnd;
      if (DELIM_COMMANDS.has(cmd)) {
        const j = skipHorizWs(s, cmdEnd);
        spanEnd = readLatexTokenEnd(s, j);
      }
      if (tStart > i && tStart < spanEnd) tStart = i;
      if (tEnd > i && tEnd < spanEnd) tEnd = spanEnd;
      i = spanEnd;
      continue;
    }
    i++;
  }
  return [tStart, tEnd];
}

function resolveSegmentInkBounds(left, right, pA, pB, inkBoxes) {
  const fallbackTop = Math.min(pA.top, pB.top);
  const fallbackBottom = Math.max(pA.bottom, pB.bottom);
  if (!Array.isArray(inkBoxes) || !inkBoxes.length) {
    return { top: fallbackTop, bottom: fallbackBottom };
  }

  const gTop = Math.min(pA.groupTop ?? fallbackTop, pB.groupTop ?? fallbackTop) - 2;
  const gBot = Math.max(pA.groupBottom ?? fallbackBottom, pB.groupBottom ?? fallbackBottom) + 2;
  const padH = (right - left) < 4 ? 0.5 : -0.35;
  const xMin = left - padH;
  const xMax = right + padH;

  let minTop = Infinity;
  let maxBot = -Infinity;
  let matched = false;
  for (const b of inkBoxes) {
    if (b.right <= xMin || b.left >= xMax) continue;
    if (b.bottom < gTop || b.top > gBot) continue;
    if (b.top < minTop) minTop = b.top;
    if (b.bottom > maxBot) maxBot = b.bottom;
    matched = true;
  }

  if (!matched) {
    return { top: fallbackTop, bottom: fallbackBottom };
  }
  const inkTop = minTop - 1;
  const inkBot = maxBot + 1;
  const rTop = Math.min(pA.ruleTop ?? fallbackTop, pB.ruleTop ?? fallbackTop);
  const rBot = Math.max(pA.ruleBottom ?? fallbackBottom, pB.ruleBottom ?? fallbackBottom);
  const ruleH = Math.max(2, rBot - rTop);
  const minSpan = Math.max(10, ruleH * 1.8);
  if (inkBot - inkTop < minSpan) {
    const xHeightTop = rBot - ruleH * 2.05;
    const baseBot = rBot + 1.5;
    return {
      top: Math.min(inkTop, Math.max(gTop, xHeightTop)),
      bottom: Math.max(inkBot, Math.min(gBot, baseBot)),
    };
  }
  return {
    top: inkTop,
    bottom: inkBot,
  };
}

export function buildSelectionRects(probes, texSource, tStart, tEnd, inkBoxes = []) {
  const byScope = new Map();
  for (const p of probes) {
    if (!byScope.has(p.scopeId)) byScope.set(p.scopeId, []);
    byScope.get(p.scopeId).push(p);
  }

  const rawRects = [];
  for (const list of byScope.values()) {
    list.sort((a, b) => a.offset - b.offset);
    for (let i = 0; i + 1 < list.length; i++) {
      const pA = list[i];
      const pB = list[i + 1];
      if (pA.offset >= tStart && pB.offset <= tEnd) {
        if (pB.offset <= pA.offset) continue;
        if (pB.left < pA.left - 3) continue;
        const rTopA = pA.ruleTop ?? pA.top;
        const rBotA = pA.ruleBottom ?? pA.bottom;
        const rTopB = pB.ruleTop ?? pB.top;
        const rBotB = pB.ruleBottom ?? pB.bottom;
        const ruleH = Math.max(rBotA - rTopA, rBotB - rTopB, 4);
        if (Math.abs(rTopB - rTopA) > Math.max(ruleH * 3.5, 22)) continue;
        const left = Math.min(pA.left, pB.left);
        const right = Math.max(pA.right, pB.right);
        const { top, bottom } = resolveSegmentInkBounds(left, right, pA, pB, inkBoxes);
        rawRects.push({
          left,
          top,
          width: Math.max(3, right - left),
          height: Math.max(4, bottom - top),
        });
      } else if (pA.offset >= tStart && pA.offset < tEnd && pB.offset > tEnd) {
        // Ειδική περίπτωση: επιλογή βάσης πριν από ^ ή _ (π.χ. το "b" στο b^2)
        const afterEnd = skipHorizWs(texSource, tEnd);
        if (afterEnd < texSource.length && (texSource[afterEnd] === '^' || texSource[afterEnd] === '_')) {
          let nextEdge = null;
          for (const cand of probes) {
            if (cand.offset > tEnd && cand.left > pA.left + 1) {
              if (!nextEdge || cand.offset < nextEdge.offset) nextEdge = cand;
            }
          }
          if (nextEdge && nextEdge.left > pA.left + 1) {
            const left = pA.left;
            const right = nextEdge.left;
            const { top, bottom } = resolveSegmentInkBounds(left, right, pA, nextEdge, inkBoxes);
            rawRects.push({
              left,
              top,
              width: Math.max(3, right - left),
              height: Math.max(4, bottom - top),
            });
          }
        }
      }
    }
  }

  if (!rawRects.length) return [];

  rawRects.sort((a, b) => (a.left - b.left) || (a.top - b.top));
  const merged = [];
  for (const cur of rawRects) {
    const curBot = cur.top + cur.height;
    let target = null;
    for (let j = merged.length - 1; j >= 0; j--) {
      const prev = merged[j];
      const prevBot = prev.top + prev.height;
      const xGap = cur.left - (prev.left + prev.width);
      if (xGap > 6 || cur.left < prev.left - 2) continue;

      const xOverlap = Math.min(prev.left + prev.width, cur.left + cur.width) - Math.max(prev.left, cur.left);
      const minW = Math.max(1, Math.min(prev.width, cur.width));
      const minH = Math.max(1, Math.min(prev.height, cur.height));
      const yOverlap = Math.min(prevBot, curBot) - Math.max(prev.top, cur.top);
      const unionH = Math.max(prevBot, curBot) - Math.min(prev.top, cur.top);
      const maxH = Math.max(prev.height, cur.height, 1);
      const exactRow = Math.abs(prev.top - cur.top) <= 3 && Math.abs(prevBot - curBot) <= 3;
      if (!exactRow && xOverlap > minW * 0.55 && yOverlap < minH * 0.35) continue;

      const sameLineSpan =
        unionH <= maxH * 1.65 &&
        (yOverlap >= 1 || Math.abs(prevBot - curBot) <= Math.max(6, maxH * 0.25));

      if (exactRow || sameLineSpan) {
        target = prev;
        break;
      }
    }
    if (target) {
      const prevBot = target.top + target.height;
      const newRight = Math.max(target.left + target.width, cur.left + cur.width);
      const newTop = Math.min(target.top, cur.top);
      const newBottom = Math.max(prevBot, curBot);
      target.left = Math.min(target.left, cur.left);
      target.top = newTop;
      target.width = newRight - target.left;
      target.height = newBottom - newTop;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function wrapErrorTailSelection(tailEl, localStart, localEnd) {
  if (!tailEl || localEnd <= localStart) return;
  const text = tailEl.textContent || '';
  const s = clamp(localStart, 0, text.length);
  const e = clamp(localEnd, 0, text.length);
  if (e <= s) return;
  tailEl.textContent = '';
  if (s > 0) tailEl.appendChild(document.createTextNode(text.slice(0, s)));
  const mark = document.createElement('mark');
  mark.className = 'mg-np-sel';
  mark.textContent = text.slice(s, e);
  tailEl.appendChild(mark);
  if (e < text.length) tailEl.appendChild(document.createTextNode(text.slice(e)));
}

export function clearLatexSelectionHighlight(liveRoot) {
  if (!liveRoot) return;
  liveRoot.querySelectorAll('.mg-sel-overlay').forEach(el => el.remove());
  liveRoot.querySelectorAll('.mg-katex-sel-host').forEach(el => el.classList.remove('mg-katex-sel-host'));
  liveRoot.querySelectorAll('.katex-error-tail mark.mg-np-sel').forEach(mark => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    mark.remove();
    parent.normalize();
  });
}

function highlightSingleKatex(texSource, tStart, tEnd, liveRoot, liveKatexEl, { displayMode, alignLeft, buildBalancedCandidate }) {
  if (!isEngineReady()) return false;

  const computeAndRender = source => {
    const [snappedStart, snappedEnd] = snapSelectionBounds(source, tStart, tEnd);
    if (snappedEnd <= snappedStart) return false;
    const { probes, inkBoxes, cloneWidth, cloneHeight, liveKRect } = getCachedProbes(source, liveRoot, liveKatexEl, { displayMode, alignLeft });
    if (!probes.length) return false;
    const rects = buildSelectionRects(probes, source, snappedStart, snappedEnd, inkBoxes);
    if (!rects.length) return false;

    const syncLayerEl = liveKatexEl.closest('.mg-busytex-sync-layer');
    const inBusyTexSync = Boolean(syncLayerEl);
    const rawScaleX = (!inBusyTexSync && cloneWidth > 0 && liveKRect?.width > 0) ? liveKRect.width / cloneWidth : 1;
    const rawScaleY = (!inBusyTexSync && cloneHeight > 0 && liveKRect?.height > 0) ? liveKRect.height / cloneHeight : 1;
    const scaleX = inBusyTexSync ? 1 : clamp(rawScaleX, 0.25, 4);
    const scaleY = inBusyTexSync ? 1 : clamp(rawScaleY, 0.25, 4);

    let btPadX = 0;
    let btPadY = 0;
    if (inBusyTexSync) {
      const btSx = clamp(parseFloat(syncLayerEl?.dataset?.btSx) || 1, 0.35, 3);
      const btSy = clamp(parseFloat(syncLayerEl?.dataset?.btSy) || 1, 0.35, 3);
      const emPx = parseFloat(getComputedStyle(liveRoot).fontSize) || 20;
      btPadX = Math.max(2.5, emPx * btSx * 0.085) / btSx;
      btPadY = Math.max(1, emPx * btSy * 0.03) / btSy;
    }

    liveKatexEl.classList.add('mg-katex-sel-host');
    const overlay = document.createElement('span');
    overlay.className = 'mg-sel-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    for (const r of rects) {
      const box = document.createElement('span');
      box.className = 'mg-sel-rect';
      box.style.left = (r.left * scaleX - btPadX).toFixed(1) + 'px';
      box.style.top = (r.top * scaleY - btPadY).toFixed(1) + 'px';
      box.style.width = (r.width * scaleX + btPadX * 2).toFixed(1) + 'px';
      box.style.height = (r.height * scaleY + btPadY * 2).toFixed(1) + 'px';
      overlay.appendChild(box);
    }
    liveKatexEl.prepend(overlay);
    return true;
  };

  try {
    return computeAndRender(texSource);
  } catch {
    if (typeof buildBalancedCandidate === 'function') {
      try {
        const balanced = buildBalancedCandidate(texSource, '#888');
        return computeAndRender(balanced);
      } catch { }
    }
    return false;
  }
}

export function applyLatexSelectionHighlight(rawMath, selStart, selEnd, liveRoot, options = {}) {
  if (!liveRoot) return false;
  clearLatexSelectionHighlight(liveRoot);
  if (typeof rawMath !== 'string' || !rawMath.length) return false;
  if (typeof selStart !== 'number' || typeof selEnd !== 'number' || selEnd <= selStart) return false;

  const leadLen = rawMath.length - rawMath.trimStart().length;
  const trimmed = rawMath.trim();
  if (!trimmed) return false;

  let tStart = clamp(selStart - leadLen, 0, trimmed.length);
  let tEnd = clamp(selEnd - leadLen, 0, trimmed.length);
  if (tEnd <= tStart) return false;

  const {
    displayMode = true,
    alignLeft = false,
    buildBalancedCandidate = null,
  } = options;

  const combo = liveRoot.querySelector('.katex-partial-combo');
  if (combo) {
    const validWrap = combo.querySelector('.katex-partial-valid');
    const tailEl = combo.querySelector('.katex-error-tail');
    const tailText = tailEl?.textContent || '';
    const validLen = Math.max(0, trimmed.length - tailText.length);
    if (tailEl && tEnd > validLen) {
      wrapErrorTailSelection(tailEl, Math.max(0, tStart - validLen), Math.min(tailText.length, tEnd - validLen));
    }
    if (validWrap && tStart < validLen && validLen > 0) {
      const validTex = trimmed.slice(0, validLen);
      const validKatex = validWrap.querySelector('mjx-container[jax="SVG"], mjx-container, .katex-display > .katex, .katex');
      if (validKatex) {
        return highlightSingleKatex(validTex, tStart, Math.min(tEnd, validLen), validWrap, validKatex, {
          displayMode,
          alignLeft,
          buildBalancedCandidate,
        });
      }
    }
    return Boolean(tailEl && tEnd > validLen);
  }

  const standaloneTail = liveRoot.querySelector('.katex-error-tail');
  if (standaloneTail && !liveRoot.querySelector('mjx-container, .katex')) {
    wrapErrorTailSelection(standaloneTail, tStart, tEnd);
    return true;
  }

  const liveKatexEl = liveRoot.querySelector('mjx-container[jax="SVG"], mjx-container, .katex-display > .katex, .katex');
  if (!liveKatexEl) return false;

  return highlightSingleKatex(trimmed, tStart, tEnd, liveRoot, liveKatexEl, {
    displayMode,
    alignLeft,
    buildBalancedCandidate,
  });
}