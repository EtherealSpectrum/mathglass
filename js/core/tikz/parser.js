import { TEX_UNICODE_SYMBOLS, TIKZ_ENV_GLOBAL_RE, TIKZ_ENV_RE } from './constants.js';
import { evalMathExpr, parseDimPx, readBalancedGroup, skipWhitespace, splitTopLevelComma } from './math-eval.js';

export function hasTikzPicture(rawTex) {
  return TIKZ_ENV_RE.test(String(rawTex ?? ''));
}

export function stripTikzDisplayWrappers(rawTex) {
  let s = String(rawTex ?? '').trim();
  if (s.startsWith('\\[') && s.endsWith('\\]') && s.indexOf('\\]', 2) === s.length - 2) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('\\(') && s.endsWith('\\)') && s.indexOf('\\)', 2) === s.length - 2) {
    s = s.slice(2, -2).trim();
  } else if (s.startsWith('$$') && s.endsWith('$$') && s.length >= 4) {
    s = s.slice(2, -2).trim();
  }
  s = s.replace(/^(?:\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle)\s*)+/g, '').trim();
  return s;
}

export function isPureTikzDocument(rawTex) {
  const cleaned = stripTikzDisplayWrappers(rawTex);
  if (!cleaned) return false;
  const remainder = cleaned
    .replace(TIKZ_ENV_GLOBAL_RE, '')
    .replace(/\\(?:displaystyle|textstyle|par|medskip|bigskip|smallskip|noindent)\b/g, '')
    .trim();
  return hasTikzPicture(cleaned) && remainder.length === 0;
}

export function splitTikzSegments(rawTex) {
  const cleaned = stripTikzDisplayWrappers(rawTex);
  const segments = [];
  let lastIdx = 0;
  TIKZ_ENV_GLOBAL_RE.lastIndex = 0;
  let m;
  while ((m = TIKZ_ENV_GLOBAL_RE.exec(cleaned)) !== null) {
    if (m.index > lastIdx) {
      const before = cleaned.slice(lastIdx, m.index).trim();
      if (before) segments.push({ type: 'math', content: before });
    }
    segments.push({ type: 'tikz', options: m[1] || '', body: m[2] || '', raw: m[0] });
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < cleaned.length) {
    const tail = cleaned.slice(lastIdx).trim();
    if (tail) segments.push({ type: 'math', content: tail });
  }
  return segments;
}

export function expandForeach(body, vars) {
  let out = body;
  for (let pass = 0; pass < 4; pass++) {
    const idx = out.search(/\\foreach\b/);
    if (idx === -1) break;
    let cur = skipWhitespace(out, idx + 8);
    const varMatch = out.slice(cur).match(/^(\\[A-Za-z]+)/);
    if (!varMatch) break;
    const varName = varMatch[1];
    cur = skipWhitespace(out, cur + varName.length);
    if (!out.slice(cur).startsWith('in')) break;
    cur = skipWhitespace(out, cur + 2);
    const listGroup = readBalancedGroup(out, cur, '{', '}');
    if (!listGroup) break;
    cur = skipWhitespace(out, listGroup.endIdx);
    const bodyGroup = readBalancedGroup(out, cur, '{', '}');
    if (!bodyGroup) break;

    const rawItems = splitTopLevelComma(listGroup.content);
    const expandedList = [];
    if (rawItems.includes('...')) {
      const dotsIdx = rawItems.indexOf('...');
      const first = evalMathExpr(rawItems[0], vars);
      const last = evalMathExpr(rawItems[dotsIdx + 1], vars);
      const second = dotsIdx >= 2 ? evalMathExpr(rawItems[1], vars) : (last >= first ? first + 1 : first - 1);
      const step = second - first;
      if (Number.isFinite(first) && Number.isFinite(last) && Number.isFinite(step) && Math.abs(step) > 1e-6) {
        for (let k = 0, val = first; k < 100 && (step > 0 ? val <= last + 1e-6 : val >= last - 1e-6); k++, val += step) {
          expandedList.push(String(Number(val.toFixed(6))));
        }
      }
    } else {
      expandedList.push(...rawItems);
    }

    const escVar = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const varRe = new RegExp(escVar + '(?![A-Za-z])', 'g');
    const replaced = expandedList.map(item => bodyGroup.content.replace(varRe, item)).join('\n');
    out = out.slice(0, idx) + replaced + out.slice(bodyGroup.endIdx);
  }
  return out;
}

export function cleanNodeLabelText(raw) {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  s = s.replace(/^\$+/, '').replace(/\$+$/, '');
  s = s.replace(/\\(?:mathrm|textbf|textit|text|mathbf|boldsymbol|mathit)\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2');
  for (const [cmd, uni] of TEX_UNICODE_SYMBOLS) {
    if (s.includes(cmd)) {
      s = s.split(cmd).join(uni);
    }
  }
  s = s.replace(/\\([,;:\s!])/g, ' ');
  s = s.replace(/[{}]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

export function parseCoordinateSpec(spec, style, vars, namedCoords, currentPt) {
  const raw = spec.trim();
  if (!raw) return null;

  if (raw.startsWith('$') && raw.endsWith('$')) {
    const inner = raw.slice(1, -1).trim();
    const parts = inner.split(/\+(?![^(]*\))/);
    let sumX = 0;
    let sumY = 0;
    let ok = true;
    for (const part of parts) {
      const p = part.trim();
      const coordM = p.match(/^\(([^()]+)\)$/);
      if (coordM) {
        const pt = parseCoordinateSpec(coordM[1], style, vars, namedCoords, null);
        if (pt) { sumX += pt.x; sumY += pt.y; continue; }
      }
      ok = false;
    }
    if (ok) return { x: sumX, y: sumY };
  }

  if (namedCoords.has(raw) && !raw.includes(',') && !raw.includes(':')) {
    return { ...namedCoords.get(raw) };
  }

  const colonIdx = raw.indexOf(':');
  if (colonIdx !== -1 && !raw.includes(',')) {
    const angle = evalMathExpr(raw.slice(0, colonIdx), vars);
    const radiusStr = raw.slice(colonIdx + 1).trim();
    const radius = evalMathExpr(radiusStr.replace(/cm|pt|mm/gi, ''), vars);
    if (Number.isFinite(angle) && Number.isFinite(radius)) {
      const rad = (angle * Math.PI) / 180;
      const dx = radius * Math.cos(rad) * style.unitX * style.xscale;
      const dy = -radius * Math.sin(rad) * style.unitY * style.yscale;
      if (currentPt) return { x: dx, y: dy };
      return { x: dx + style.xshiftPx, y: dy + style.yshiftPx };
    }
  }

  const coords = splitTopLevelComma(raw);
  if (coords.length >= 2) {
    const xExpr = coords[0].trim();
    const yExpr = coords[1].trim();
    const xDim = parseDimPx(xExpr, style.unitX * style.xscale);
    const yDim = parseDimPx(yExpr, style.unitY * style.yscale);
    const xVal = /[a-z]+$/i.test(xExpr) && !/r$/i.test(xExpr) ? xDim : evalMathExpr(xExpr, vars) * style.unitX * style.xscale;
    const yVal = /[a-z]+$/i.test(yExpr) && !/r$/i.test(yExpr) ? yDim : evalMathExpr(yExpr, vars) * style.unitY * style.yscale;
    if (Number.isFinite(xVal) && Number.isFinite(yVal)) {
      return {
        x: xVal + style.xshiftPx,
        y: -yVal + style.yshiftPx,
      };
    }
  }
  return null;
}
