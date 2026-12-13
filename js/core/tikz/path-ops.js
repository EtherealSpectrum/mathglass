import { evalMathExpr, parseDimPx, readBalancedGroup, skipWhitespace, splitTopLevelComma } from './math-eval.js';
import { cleanNodeLabelText, parseCoordinateSpec } from './parser.js';
import { applyTikzOptions } from './style.js';

export function compileTikzPathSegments({
  stmtBody,
  startPos,
  st,
  vars,
  namedCoords,
  activeClipId,
  trackPoint,
  emitNodeText,
}) {
  const pathSegments = [];
  let curPt = null;
  let startPt = null;
  let lastDrawnPt = null;
  let prevAnchorPt = null;
  let p = startPos;
  const slen = stmtBody.length;

  const resolvePoint = (rawSpec, relMode) => {
    if ((relMode === 1 || relMode === 2) && curPt) {
      const d = parseCoordinateSpec(rawSpec, st, vars, namedCoords, curPt);
      if (!d) return null;
      return { x: curPt.x + (d.x - st.xshiftPx), y: curPt.y + (d.y - st.yshiftPx) };
    }
    return parseCoordinateSpec(rawSpec, st, vars, namedCoords, null);
  };

  const pad = Math.max(2, st.lineWidthPx * 0.8 + (st.arrowStart || st.arrowEnd ? 7 : 0));
  let opMode = 'move';

  while (p < slen) {
    p = skipWhitespace(stmtBody, p);
    if (p >= slen) break;

    if (stmtBody.startsWith('--', p)) {
      opMode = 'line';
      p += 2;
      continue;
    }
    if (stmtBody.startsWith('|-', p)) {
      opMode = 'vh';
      p += 2;
      continue;
    }
    if (stmtBody.startsWith('-|', p)) {
      opMode = 'hv';
      p += 2;
      continue;
    }
    if (/^cycle\b/.test(stmtBody.slice(p))) {
      pathSegments.push('Z');
      if (startPt) curPt = { ...startPt };
      p += 5;
      continue;
    }
    if (stmtBody.startsWith('..', p)) {
      const restC = stmtBody.slice(p);
      const ctrlM = restC.match(/^\.\.\s*controls\s*(\+{0,2})\(([^)]+)\)(?:\s*and\s*(\+{0,2})\(([^)]+)\))?\s*\.\.\s*(\+{0,2})\(([^)]+)\)/);
      if (ctrlM && curPt) {
        const c1 = resolvePoint(ctrlM[2], ctrlM[1].length);
        const c2 = ctrlM[4] ? resolvePoint(ctrlM[4], ctrlM[3].length) : c1;
        const endP = resolvePoint(ctrlM[6], ctrlM[5].length);
        if (c1 && c2 && endP) {
          pathSegments.push(`C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)} ${c2.x.toFixed(2)} ${c2.y.toFixed(2)} ${endP.x.toFixed(2)} ${endP.y.toFixed(2)}`);
          trackPoint(c1.x, c1.y, pad);
          trackPoint(c2.x, c2.y, pad);
          trackPoint(endP.x, endP.y, pad);
          prevAnchorPt = curPt;
          curPt = endP;
          lastDrawnPt = endP;
          p += ctrlM[0].length;
          continue;
        }
      }
      p += 2;
      continue;
    }
    if (/^rectangle\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 9);
      let rel = 0;
      if (stmtBody.startsWith('++', p)) { rel = 2; p += 2; }
      else if (stmtBody[p] === '+') { rel = 1; p += 1; }
      p = skipWhitespace(stmtBody, p);
      if (stmtBody[p] === '(') {
        const cg = readBalancedGroup(stmtBody, p, '(', ')');
        if (cg && curPt) {
          const p2 = resolvePoint(cg.content, rel);
          if (p2) {
            const rx = Math.min(curPt.x, p2.x);
            const ry = Math.min(curPt.y, p2.y);
            const rw = Math.abs(p2.x - curPt.x);
            const rh = Math.abs(p2.y - curPt.y);
            pathSegments.push(`M ${rx.toFixed(2)} ${ry.toFixed(2)} H ${(rx + rw).toFixed(2)} V ${(ry + rh).toFixed(2)} H ${rx.toFixed(2)} Z`);
            trackPoint(rx, ry, pad);
            trackPoint(rx + rw, ry + rh, pad);
            if (rel !== 1) curPt = p2;
          }
          p = cg.endIdx;
          continue;
        }
      }
      continue;
    }
    if (/^circle\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 6);
      let rx = 0;
      let ry = 0;
      if (stmtBody[p] === '(') {
        const cg = readBalancedGroup(stmtBody, p, '(', ')');
        if (cg) {
          const rPx = parseDimPx(cg.content, st.unitX * st.xscale);
          rx = Math.abs(rPx);
          ry = Math.abs(rPx * (st.unitY * st.yscale) / (st.unitX * st.xscale));
          p = cg.endIdx;
        }
      } else if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) {
          const rm = og.content.match(/radius\s*=\s*([^,\]]+)/i);
          const xm = og.content.match(/x radius\s*=\s*([^,\]]+)/i);
          const ym = og.content.match(/y radius\s*=\s*([^,\]]+)/i);
          rx = xm ? Math.abs(parseDimPx(xm[1], st.unitX * st.xscale)) : (rm ? Math.abs(parseDimPx(rm[1], st.unitX * st.xscale)) : 0);
          ry = ym ? Math.abs(parseDimPx(ym[1], st.unitY * st.yscale)) : (rm ? Math.abs(parseDimPx(rm[1], st.unitY * st.yscale)) : rx);
          p = og.endIdx;
        }
      }
      if (curPt && rx > 0 && ry > 0) {
        const cx = curPt.x;
        const cy = curPt.y;
        pathSegments.push(`M ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} Z`);
        trackPoint(cx - rx, cy - ry, pad);
        trackPoint(cx + rx, cy + ry, pad);
      }
      continue;
    }
    if (/^ellipse\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 7);
      let rx = 0;
      let ry = 0;
      if (stmtBody[p] === '(') {
        const cg = readBalancedGroup(stmtBody, p, '(', ')');
        if (cg) {
          const parts = cg.content.split(/\band\b/i);
          rx = Math.abs(parseDimPx(parts[0], st.unitX * st.xscale));
          ry = parts[1] ? Math.abs(parseDimPx(parts[1], st.unitY * st.yscale)) : rx;
          p = cg.endIdx;
        }
      } else if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) {
          const xm = og.content.match(/x radius\s*=\s*([^,\]]+)/i);
          const ym = og.content.match(/y radius\s*=\s*([^,\]]+)/i);
          rx = xm ? Math.abs(parseDimPx(xm[1], st.unitX * st.xscale)) : 0;
          ry = ym ? Math.abs(parseDimPx(ym[1], st.unitY * st.yscale)) : rx;
          p = og.endIdx;
        }
      }
      if (curPt && rx > 0 && ry > 0) {
        const cx = curPt.x;
        const cy = curPt.y;
        pathSegments.push(`M ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx - rx).toFixed(2)} ${cy.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(cx + rx).toFixed(2)} ${cy.toFixed(2)} Z`);
        trackPoint(cx - rx, cy - ry, pad);
        trackPoint(cx + rx, cy + ry, pad);
      }
      continue;
    }
    if (/^arc\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 3);
      let a0 = NaN, a1 = NaN, rx = 0, ry = 0;
      if (stmtBody[p] === '(') {
        const ag = readBalancedGroup(stmtBody, p, '(', ')');
        if (ag) {
          const segs = ag.content.split(':');
          if (segs.length >= 3) {
            a0 = evalMathExpr(segs[0], vars);
            a1 = evalMathExpr(segs[1], vars);
            const rParts = segs[2].split(/\band\b/i);
            rx = Math.abs(parseDimPx(rParts[0], st.unitX * st.xscale));
            ry = rParts[1] ? Math.abs(parseDimPx(rParts[1], st.unitY * st.yscale)) : rx;
          }
          p = ag.endIdx;
        }
      } else if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) {
          const s0 = og.content.match(/start angle\s*=\s*([^,\]]+)/i);
          const s1 = og.content.match(/end angle\s*=\s*([^,\]]+)/i);
          const rm = og.content.match(/radius\s*=\s*([^,\]]+)/i);
          const xm = og.content.match(/x radius\s*=\s*([^,\]]+)/i);
          const ym = og.content.match(/y radius\s*=\s*([^,\]]+)/i);
          if (s0) a0 = evalMathExpr(s0[1], vars);
          if (s1) a1 = evalMathExpr(s1[1], vars);
          rx = xm ? Math.abs(parseDimPx(xm[1], st.unitX * st.xscale)) : (rm ? Math.abs(parseDimPx(rm[1], st.unitX * st.xscale)) : 0);
          ry = ym ? Math.abs(parseDimPx(ym[1], st.unitY * st.yscale)) : (rm ? Math.abs(parseDimPx(rm[1], st.unitY * st.yscale)) : rx);
          p = og.endIdx;
        }
      }
      if (curPt && Number.isFinite(a0) && Number.isFinite(a1) && rx > 0 && ry > 0) {
        const rad0 = (a0 * Math.PI) / 180;
        const cx = curPt.x - rx * Math.cos(rad0);
        const cy = curPt.y + ry * Math.sin(rad0);
        const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 5));
        for (let k = 1; k <= steps; k++) {
          const a = a0 + ((a1 - a0) * k) / steps;
          const ar = (a * Math.PI) / 180;
          const px = cx + rx * Math.cos(ar);
          const py = cy - ry * Math.sin(ar);
          pathSegments.push(`L ${px.toFixed(2)} ${py.toFixed(2)}`);
          trackPoint(px, py, pad);
          if (k === steps) curPt = { x: px, y: py };
        }
      }
      continue;
    }
    if (/^grid\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 4);
      let gridStyle = st;
      if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) { gridStyle = applyTikzOptions(st, og.content); p = skipWhitespace(stmtBody, og.endIdx); }
      }
      let rel = 0;
      if (stmtBody.startsWith('++', p)) { rel = 2; p += 2; }
      else if (stmtBody[p] === '+') { rel = 1; p += 1; }
      p = skipWhitespace(stmtBody, p);
      if (stmtBody[p] === '(') {
        const cg = readBalancedGroup(stmtBody, p, '(', ')');
        if (cg && curPt) {
          const p2 = resolvePoint(cg.content, rel);
          if (p2) {
            const gx0 = Math.min(curPt.x, p2.x);
            const gx1 = Math.max(curPt.x, p2.x);
            const gy0 = Math.min(curPt.y, p2.y);
            const gy1 = Math.max(curPt.y, p2.y);
            const sx = Math.max(4, gridStyle.xStep * gridStyle.unitX * gridStyle.xscale);
            const sy = Math.max(4, gridStyle.yStep * gridStyle.unitY * gridStyle.yscale);
            for (let gx = gx0; gx <= gx1 + 0.5; gx += sx) {
              pathSegments.push(`M ${gx.toFixed(2)} ${gy0.toFixed(2)} L ${gx.toFixed(2)} ${gy1.toFixed(2)}`);
            }
            for (let gy = gy0; gy <= gy1 + 0.5; gy += sy) {
              pathSegments.push(`M ${gx0.toFixed(2)} ${gy.toFixed(2)} L ${gx1.toFixed(2)} ${gy.toFixed(2)}`);
            }
            trackPoint(gx0, gy0, pad);
            trackPoint(gx1, gy1, pad);
            if (rel !== 1) curPt = p2;
          }
          p = cg.endIdx;
          continue;
        }
      }
      continue;
    }
    if (/^plot\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 4);
      let plotSt = st;
      if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) { plotSt = applyTikzOptions(st, og.content); p = skipWhitespace(stmtBody, og.endIdx); }
      }
      if (/^coordinates\b/.test(stmtBody.slice(p))) {
        p = skipWhitespace(stmtBody, p + 11);
        if (stmtBody[p] === '{') {
          const cg = readBalancedGroup(stmtBody, p, '{', '}');
          if (cg) {
            const pts = [...cg.content.matchAll(/\(([^)]+)\)/g)];
            pts.forEach((m, idxP) => {
              const pt = resolvePoint(m[1], 0);
              if (pt) {
                pathSegments.push(`${idxP === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`);
                trackPoint(pt.x, pt.y, pad);
                curPt = pt;
                if (!startPt) startPt = pt;
              }
            });
            p = cg.endIdx;
            continue;
          }
        }
      } else if (stmtBody[p] === '(') {
        const pg = readBalancedGroup(stmtBody, p, '(', ')');
        if (pg) {
          const exprParts = splitTopLevelComma(pg.content);
          if (exprParts.length >= 2) {
            const xExpr = exprParts[0].replace(/^\{|\}$/g, '').trim();
            const yExpr = exprParts[1].replace(/^\{|\}$/g, '').trim();
            const varSym = (xExpr.match(/\\[A-Za-z]+/) || yExpr.match(/\\[A-Za-z]+/) || ['\\x'])[0];
            const d0 = plotSt.domainStart;
            const d1 = plotSt.domainEnd;
            const samples = Math.max(4, plotSt.samples);
            let firstPlotPt = true;
            for (let k = 0; k <= samples; k++) {
              const t = d0 + ((d1 - d0) * k) / samples;
              const pVars = { ...vars, [varSym]: t };
              const xv = evalMathExpr(xExpr, pVars);
              const yv = evalMathExpr(yExpr, pVars);
              if (Number.isFinite(xv) && Number.isFinite(yv)) {
                const px = xv * plotSt.unitX * plotSt.xscale + plotSt.xshiftPx;
                const py = -yv * plotSt.unitY * plotSt.yscale + plotSt.yshiftPx;
                pathSegments.push(`${firstPlotPt ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`);
                trackPoint(px, py, pad);
                firstPlotPt = false;
                curPt = { x: px, y: py };
                if (!startPt) startPt = curPt;
              } else {
                firstPlotPt = true;
              }
            }
          }
          p = pg.endIdx;
          continue;
        }
      }
      continue;
    }
    if (/^node\b/.test(stmtBody.slice(p))) {
      p = skipWhitespace(stmtBody, p + 4);
      let nodeSt = st;
      if (stmtBody[p] === '[') {
        const og = readBalancedGroup(stmtBody, p, '[', ']');
        if (og) { nodeSt = applyTikzOptions(st, og.content); p = skipWhitespace(stmtBody, og.endIdx); }
      }
      if (stmtBody[p] === '(') {
        const ng = readBalancedGroup(stmtBody, p, '(', ')');
        if (ng) p = skipWhitespace(stmtBody, ng.endIdx);
      }
      if (stmtBody[p] === '{') {
        const tg = readBalancedGroup(stmtBody, p, '{', '}');
        if (tg) {
          const label = cleanNodeLabelText(tg.content);
          if (label && curPt) {
            const baseA = prevAnchorPt || curPt;
            const baseB = curPt;
            const anchorPt = opMode === 'line' || lastDrawnPt
              ? {
                  x: baseA.x + (baseB.x - baseA.x) * nodeSt.pos,
                  y: baseA.y + (baseB.y - baseA.y) * nodeSt.pos,
                }
              : curPt;
            emitNodeText(label, anchorPt, nodeSt, activeClipId);
          }
          p = tg.endIdx;
          continue;
        }
      }
      continue;
    }

    let relMode = 0;
    let scanP = p;
    if (stmtBody.startsWith('++', scanP)) { relMode = 2; scanP += 2; }
    else if (stmtBody[scanP] === '+') { relMode = 1; scanP += 1; }
    scanP = skipWhitespace(stmtBody, scanP);

    if (stmtBody[scanP] === '(') {
      const cg = readBalancedGroup(stmtBody, scanP, '(', ')');
      if (cg) {
        const pt = resolvePoint(cg.content, relMode);
        if (pt) {
          if (!curPt || opMode === 'move') {
            pathSegments.push(`M ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`);
            startPt = pt;
          } else if (opMode === 'vh') {
            pathSegments.push(`V ${pt.y.toFixed(2)} H ${pt.x.toFixed(2)}`);
            trackPoint(curPt.x, pt.y, pad);
          } else if (opMode === 'hv') {
            pathSegments.push(`H ${pt.x.toFixed(2)} V ${pt.y.toFixed(2)}`);
            trackPoint(pt.x, curPt.y, pad);
          } else {
            pathSegments.push(`L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`);
            prevAnchorPt = curPt;
            lastDrawnPt = pt;
          }
          trackPoint(pt.x, pt.y, pad);
          if (relMode !== 1) curPt = pt;
        }
        opMode = 'move';
        p = cg.endIdx;
        continue;
      }
    }
    p++;
  }

  return pathSegments;
}
