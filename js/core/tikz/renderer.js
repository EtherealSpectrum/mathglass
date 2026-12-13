import { EM_TO_PX, TIKZ_ENV_RE } from './constants.js';
import { escapeXml, evalMathExpr, readBalancedGroup, skipWhitespace, stripTexComments } from './math-eval.js';
import { cleanNodeLabelText, expandForeach, parseCoordinateSpec, splitTikzSegments, stripTikzDisplayWrappers } from './parser.js';
import { compileTikzPathSegments } from './path-ops.js';
import { applyTikzOptions, defaultStyle } from './style.js';

let tikzUid = 0;

function renderTikzBody(optionsStr, rawBody, rootOpts = {}) {
  const uid = ++tikzUid;
  const inkColor = rootOpts.inkColor || 'currentColor';
  const baseStyle = applyTikzOptions(defaultStyle(), optionsStr);
  const vars = {};
  const namedCoords = new Map();
  const elements = [];
  const defs = new Map();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const trackPoint = (x, y, pad = 0) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x - pad < minX) minX = x - pad;
    if (x + pad > maxX) maxX = x + pad;
    if (y - pad < minY) minY = y - pad;
    if (y + pad > maxY) maxY = y + pad;
  };

  let cleaned = stripTexComments(rawBody);
  cleaned = cleaned.replace(/\\pgfmathsetmacro\s*\{\s*(\\[A-Za-z]+)\s*\}\s*\{([^{}]*)\}/g, (_, name, expr) => {
    const v = evalMathExpr(expr, vars);
    if (Number.isFinite(v)) vars[name] = v;
    return '';
  });
  cleaned = expandForeach(cleaned, vars);

  const ensureMarker = (kind, colorKey) => {
    const color = colorKey === 'ink' ? inkColor : (colorKey || inkColor);
    const safeColorId = color.replace(/[^a-zA-Z0-9]/g, '');
    const id = `mg-tkz-${uid}-${kind}-${safeColorId}`;
    if (!defs.has(id)) {
      let pathD = 'M 0,0 L -8,-3 L -6,0 L -8,3 Z';
      if (kind === 'latex') pathD = 'M 0,0 L -9,-3.2 L -9,3.2 Z';
      else if (kind === 'to') pathD = 'M -6,-3.2 L 0,0 L -6,3.2';
      const shape = kind === 'to'
        ? `<path d="${pathD}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<path d="${pathD}" fill="${escapeXml(color)}" stroke="none"/>`;
      defs.set(id, `<marker id="${id}" viewBox="-10 -5 12 10" refX="-1" refY="0" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">${shape}</marker>`);
    }
    return id;
  };

  function emitNodeText(label, pt, st, clipId) {
    const fontSize = Math.max(9, Math.round(12.5 * st.fontScale * 10) / 10);
    const fill = st.textColor && st.textColor !== 'none'
      ? (st.textColor === 'ink' ? inkColor : st.textColor)
      : inkColor;
    let dx = 0;
    let dy = 0;
    let textAnchor = 'middle';
    let dominantBaseline = 'central';
    const a = st.anchor || 'center';
    if (a.includes('left')) { textAnchor = 'end'; dx = -5; }
    else if (a.includes('right')) { textAnchor = 'start'; dx = 5; }
    if (a.includes('above')) { dominantBaseline = 'auto'; dy = -6; }
    else if (a.includes('below')) { dominantBaseline = 'hanging'; dy = 6; }

    const tx = pt.x + dx;
    const ty = pt.y + dy;
    const estW = Math.max(8, label.length * fontSize * 0.62);
    const estH = fontSize * 1.1;
    const leftX = textAnchor === 'end' ? tx - estW : (textAnchor === 'start' ? tx : tx - estW / 2);
    trackPoint(leftX, ty - estH / 2, 3);
    trackPoint(leftX + estW, ty + estH / 2, 3);

    const clipAttr = clipId ? ` clip-path="url(#${clipId})"` : '';
    elements.push(
      `<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="${escapeXml(fill)}" font-family="Latin Modern Roman, KaTeX_Main, Georgia, serif" font-size="${fontSize}" text-anchor="${textAnchor}" dominant-baseline="${dominantBaseline}"${clipAttr}>${escapeXml(label)}</text>`
    );
  }

  function processStatements(src, scopeStyle, activeClipId = null) {
    let idx = 0;
    const len = src.length;
    while (idx < len) {
      idx = skipWhitespace(src, idx);
      if (idx >= len) break;

      if (src.startsWith('\\begin{scope}', idx)) {
        let cur = skipWhitespace(src, idx + '\\begin{scope}'.length);
        let scopeOpts = '';
        if (src[cur] === '[') {
          const grp = readBalancedGroup(src, cur, '[', ']');
          if (grp) {
            scopeOpts = grp.content;
            cur = grp.endIdx;
          }
        }
        const endPos = src.indexOf('\\end{scope}', cur);
        const endSlice = endPos === -1 ? len : endPos;
        const inner = src.slice(cur, endSlice);
        const childStyle = applyTikzOptions(scopeStyle, scopeOpts);
        processStatements(inner, childStyle, activeClipId);
        idx = endPos === -1 ? len : endPos + '\\end{scope}'.length;
        continue;
      }

      const cmdMatch = src.slice(idx).match(/^\\(draw|filldraw|fill|path|shade|shadedraw|clip|node|coordinate)\b/);
      if (!cmdMatch) {
        idx++;
        continue;
      }
      const cmd = cmdMatch[1];
      const cur = idx + cmdMatch[0].length;

      let stmtEnd = cur;
      let brace = 0;
      let bracket = 0;
      while (stmtEnd < len) {
        const ch = src[stmtEnd];
        if (ch === '\\') { stmtEnd += 2; continue; }
        if (ch === '{') brace++;
        else if (ch === '}' && brace > 0) brace--;
        else if (ch === '[') bracket++;
        else if (ch === ']' && bracket > 0) bracket--;
        else if (ch === ';' && brace === 0 && bracket === 0) break;
        stmtEnd++;
      }
      const stmtBody = src.slice(cur, stmtEnd);
      idx = stmtEnd < len ? stmtEnd + 1 : len;

      const defaultPaint =
        cmd === 'draw' ? 'draw' :
        cmd === 'fill' ? 'fill' :
        (cmd === 'filldraw' || cmd === 'shade' || cmd === 'shadedraw') ? 'filldraw' :
        null;

      let p = skipWhitespace(stmtBody, 0);
      let optStr = '';
      if (stmtBody[p] === '[') {
        const grp = readBalancedGroup(stmtBody, p, '[', ']');
        if (grp) {
          optStr = grp.content;
          p = grp.endIdx;
        }
      }
      const st = applyTikzOptions(scopeStyle, optStr, defaultPaint);

      if (cmd === 'coordinate') {
        const rest = stmtBody.slice(p);
        const m = rest.match(/^\s*\(([^)]+)\)\s+at\s+\(([^)]+)\)/);
        if (m) {
          const pt = parseCoordinateSpec(m[2], st, vars, namedCoords, null);
          if (pt) namedCoords.set(m[1].trim(), pt);
        }
        continue;
      }

      if (cmd === 'node') {
        const rest = stmtBody.slice(p);
        let rCur = skipWhitespace(rest, 0);
        let nodeName = '';
        if (rest[rCur] === '(') {
          const nm = readBalancedGroup(rest, rCur, '(', ')');
          if (nm) { nodeName = nm.content.trim(); rCur = skipWhitespace(rest, nm.endIdx); }
        }
        if (rest[rCur] === '[') {
          const optG = readBalancedGroup(rest, rCur, '[', ']');
          if (optG) rCur = skipWhitespace(rest, optG.endIdx);
        }
        let pt = { x: st.xshiftPx, y: st.yshiftPx };
        if (rest.slice(rCur).startsWith('at')) {
          rCur = skipWhitespace(rest, rCur + 2);
          if (rest[rCur] === '(') {
            const cg = readBalancedGroup(rest, rCur, '(', ')');
            if (cg) {
              const parsed = parseCoordinateSpec(cg.content, st, vars, namedCoords, null);
              if (parsed) pt = parsed;
              rCur = skipWhitespace(rest, cg.endIdx);
            }
          }
        }
        if (nodeName) namedCoords.set(nodeName, pt);
        if (rest[rCur] === '{') {
          const tg = readBalancedGroup(rest, rCur, '{', '}');
          if (tg) {
            const label = cleanNodeLabelText(tg.content);
            if (label) {
              emitNodeText(label, pt, st, activeClipId);
            }
          }
        }
        continue;
      }

      const pathSegments = compileTikzPathSegments({
        stmtBody,
        startPos: p,
        st,
        vars,
        namedCoords,
        activeClipId,
        trackPoint,
        emitNodeText,
      });

      if (pathSegments.length > 0) {
        const dAttr = pathSegments.join(' ');
        if (cmd === 'clip') {
          const clipId = `mg-tkz-clip-${uid}-${defs.size + 1}`;
          defs.set(clipId, `<clipPath id="${clipId}"><path d="${dAttr}"/></clipPath>`);
          activeClipId = clipId;
          continue;
        }
        const strokeColor = st.stroke && st.stroke !== 'none'
          ? (st.stroke === 'ink' ? inkColor : st.stroke)
          : 'none';
        const fillColor = st.fill && st.fill !== 'none'
          ? (st.fill === 'ink' ? inkColor : st.fill)
          : 'none';
        const attrs = [
          `d="${dAttr}"`,
          `fill="${escapeXml(fillColor)}"`,
          `stroke="${escapeXml(strokeColor)}"`,
        ];
        if (strokeColor !== 'none') {
          attrs.push(`stroke-width="${st.lineWidthPx.toFixed(2)}"`);
          attrs.push(`stroke-linecap="${st.lineCap}"`);
          attrs.push(`stroke-linejoin="${st.lineJoin}"`);
          if (st.dashArray) attrs.push(`stroke-dasharray="${st.dashArray}"`);
          if (st.drawOpacity < 1) attrs.push(`stroke-opacity="${st.drawOpacity.toFixed(2)}"`);
          if (st.arrowStart) attrs.push(`marker-start="url(#${ensureMarker(st.arrowStart, st.stroke)})"`);
          if (st.arrowEnd) attrs.push(`marker-end="url(#${ensureMarker(st.arrowEnd, st.stroke)})"`);
        }
        if (fillColor !== 'none' && st.fillOpacity < 1) {
          attrs.push(`fill-opacity="${st.fillOpacity.toFixed(2)}"`);
        }
        if (st.opacity < 1) attrs.push(`opacity="${st.opacity.toFixed(2)}"`);
        if (activeClipId) attrs.push(`clip-path="url(#${activeClipId})"`);
        elements.push(`<path ${attrs.join(' ')}/>`);
      }
    }
  }

  processStatements(cleaned, baseStyle, null);

  if (elements.length === 0 || !Number.isFinite(minX)) {
    return null;
  }

  const pad = 6;
  const vbX = minX - pad;
  const vbY = minY - pad;
  const vbW = Math.max(12, maxX - minX + pad * 2);
  const vbH = Math.max(12, maxY - minY + pad * 2);
  const widthEm = vbW / EM_TO_PX;
  const heightEm = vbH / EM_TO_PX;
  const defsBlock = defs.size > 0 ? `<defs>${Array.from(defs.values()).join('')}</defs>` : '';
  const svgMarkup =
    `<svg class="mg-tikz-svg" xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}" width="${vbW.toFixed(2)}" height="${vbH.toFixed(2)}" style="width:${widthEm.toFixed(3)}em;max-width:100%;height:auto;aspect-ratio:${vbW.toFixed(2)}/${vbH.toFixed(2)};vertical-align:middle;overflow:visible">` +
    defsBlock +
    elements.join('') +
    '</svg>';

  return { svgMarkup, widthPx: vbW, heightPx: vbH, widthEm, heightEm };
}

export function renderTikzToSvg(rawTex, options = {}) {
  const cleaned = stripTikzDisplayWrappers(rawTex);
  const m = cleaned.match(TIKZ_ENV_RE);
  if (!m) return null;
  return renderTikzBody(m[1] || '', m[2] || '', options);
}

export function renderTikzDocumentToSvgHtml(rawTex, options = {}) {
  const segments = splitTikzSegments(rawTex);
  const parts = [];
  let renderedCount = 0;
  for (const seg of segments) {
    if (seg.type !== 'tikz') continue;
    const res = renderTikzBody(seg.options, seg.body, options);
    if (res?.svgMarkup) {
      renderedCount++;
      parts.push(`<span class="mg-tikz-diagram">${res.svgMarkup}</span>`);
    }
  }
  if (!renderedCount) return null;
  return {
    html: `<span class="mg-tikz-host">${parts.join('')}</span>`,
    svgMarkup: parts.length === 1 ? parts[0].replace(/^<span class="mg-tikz-diagram">|<\/span>$/g, '') : '',
  };
}

export function buildTikzSvgDataUrl(svgMarkup) {
  if (!svgMarkup) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
}
