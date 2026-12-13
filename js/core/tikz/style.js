import { CM_TO_PX, NAMED_COLORS, NAMED_WIDTHS_PT, PT_TO_PX } from './constants.js';
import { evalMathExpr, parseDimPx, splitTopLevelComma } from './math-eval.js';

function parseHexOrNamedColor(tok) {
  const clean = String(tok || '').trim().toLowerCase();
  if (!clean) return null;
  if (NAMED_COLORS[clean]) return NAMED_COLORS[clean];
  if (/^#[0-9a-f]{3,8}$/i.test(clean)) return clean;
  return null;
}

export function resolveTikzColor(rawColor) {
  const raw = String(rawColor ?? '').trim();
  if (!raw) return null;
  if (raw.toLowerCase() === 'none') return 'none';
  if (raw.includes('!')) {
    const parts = raw.split('!').map(s => s.trim()).filter(Boolean);
    const c1 = parseHexOrNamedColor(parts[0]) || '#000000';
    const pct = Math.max(0, Math.min(100, parseFloat(parts[1]) || 50)) / 100;
    const c2 = parseHexOrNamedColor(parts[2] || 'white') || '#ffffff';
    const toRgb = hex => {
      let h = hex.replace('#', '');
      if (h.length === 3) h = h.split('').map(c => c + c).join('');
      return [
        parseInt(h.slice(0, 2), 16) || 0,
        parseInt(h.slice(2, 4), 16) || 0,
        parseInt(h.slice(4, 6), 16) || 0,
      ];
    };
    const [r1, g1, b1] = toRgb(c1);
    const [r2, g2, b2] = toRgb(c2);
    const r = Math.round(r1 * pct + r2 * (1 - pct));
    const g = Math.round(g1 * pct + g2 * (1 - pct));
    const b = Math.round(b1 * pct + b2 * (1 - pct));
    return `#${[r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')}`;
  }
  return parseHexOrNamedColor(raw);
}

export function defaultStyle() {
  return {
    unitX: CM_TO_PX,
    unitY: CM_TO_PX,
    xscale: 1,
    yscale: 1,
    xshiftPx: 0,
    yshiftPx: 0,
    stroke: null,
    fill: null,
    lineWidthPx: 0.4 * PT_TO_PX,
    lineCap: 'butt',
    lineJoin: 'miter',
    dashArray: null,
    opacity: 1,
    drawOpacity: 1,
    fillOpacity: 1,
    arrowStart: null,
    arrowEnd: null,
    arrowTip: 'stealth',
    textColor: null,
    fontScale: 1,
    anchor: 'center',
    pos: 0.5,
    xStep: 1,
    yStep: 1,
    domainStart: -5,
    domainEnd: 5,
    samples: 36,
  };
}

function parseArrowToken(tok, style) {
  const s = tok.trim();
  if (s === '->') {
    style.arrowStart = null;
    style.arrowEnd = style.arrowTip || 'stealth';
    return true;
  }
  if (s === '<-') {
    style.arrowStart = style.arrowTip || 'stealth';
    style.arrowEnd = null;
    return true;
  }
  if (s === '<->') {
    style.arrowStart = style.arrowTip || 'stealth';
    style.arrowEnd = style.arrowTip || 'stealth';
    return true;
  }
  if (/^>=/.test(s)) {
    const tip = s.slice(2).trim().toLowerCase();
    style.arrowTip = tip.includes('latex') ? 'latex' : (tip.includes('to') ? 'to' : 'stealth');
    if (style.arrowEnd) style.arrowEnd = style.arrowTip;
    if (style.arrowStart) style.arrowStart = style.arrowTip;
    return true;
  }
  const dashArrow = s.match(/^(stealth|latex|to|<)?-(stealth|latex|to|>)?$/i);
  if (dashArrow) {
    style.arrowStart = dashArrow[1] ? (dashArrow[1] === '<' ? (style.arrowTip || 'stealth') : dashArrow[1].toLowerCase()) : null;
    style.arrowEnd = dashArrow[2] ? (dashArrow[2] === '>' ? (style.arrowTip || 'stealth') : dashArrow[2].toLowerCase()) : null;
    return true;
  }
  return false;
}

export function applyTikzOptions(baseStyle, rawOpts, defaultPaint = null) {
  const st = { ...baseStyle };
  if (defaultPaint === 'draw' && !st.stroke) st.stroke = 'ink';
  if (defaultPaint === 'fill' && !st.fill) st.fill = 'ink';
  if (defaultPaint === 'filldraw') {
    if (!st.stroke) st.stroke = 'ink';
    if (!st.fill) st.fill = 'ink';
  }
  if (!rawOpts || !rawOpts.trim()) return st;

  const items = splitTopLevelComma(rawOpts);
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (parseArrowToken(trimmed, st)) continue;

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) {
      const low = trimmed.toLowerCase();
      if (NAMED_WIDTHS_PT[low] !== undefined) {
        st.lineWidthPx = NAMED_WIDTHS_PT[low] * PT_TO_PX;
        continue;
      }
      if (low === 'draw') { if (!st.stroke) st.stroke = 'ink'; continue; }
      if (low === 'fill') { if (!st.fill) st.fill = 'ink'; continue; }
      if (low === 'dashed') { st.dashArray = '4,3'; continue; }
      if (low === 'densely dashed') { st.dashArray = '3,2'; continue; }
      if (low === 'loosely dashed') { st.dashArray = '5,6'; continue; }
      if (low === 'dotted') { st.dashArray = '1.2,2.4'; continue; }
      if (low === 'densely dotted') { st.dashArray = '1.2,1.6'; continue; }
      if (low === 'loosely dotted') { st.dashArray = '1.2,4.5'; continue; }
      if (low === 'solid') { st.dashArray = null; continue; }
      if (low === 'midway') { st.pos = 0.5; continue; }
      if (low === 'at start') { st.pos = 0; continue; }
      if (low === 'at end') { st.pos = 1; continue; }
      if (/^(above|below|left|right|center|above left|above right|below left|below right)$/.test(low)) {
        st.anchor = low;
        continue;
      }
      if (low === 'tiny') { st.fontScale = 0.7; continue; }
      if (low === 'scriptsize') { st.fontScale = 0.78; continue; }
      if (low === 'footnotesize') { st.fontScale = 0.85; continue; }
      if (low === 'small') { st.fontScale = 0.92; continue; }
      if (low === 'normalsize') { st.fontScale = 1; continue; }
      if (low === 'large') { st.fontScale = 1.15; continue; }
      if (low === 'huge') { st.fontScale = 1.25; continue; }

      const resolved = resolveTikzColor(trimmed);
      if (resolved) {
        const col = resolved === '#000000' ? 'ink' : resolved;
        if (defaultPaint === 'fill') st.fill = col;
        else if (defaultPaint === 'filldraw') { st.stroke = col; st.fill = col; }
        else st.stroke = col;
      }
      continue;
    }

    const key = trimmed.slice(0, eqIdx).trim().toLowerCase();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (key === 'x') {
      const px = parseDimPx(val, CM_TO_PX);
      if (Number.isFinite(px) && px > 0) st.unitX = px;
    } else if (key === 'y') {
      const px = parseDimPx(val, CM_TO_PX);
      if (Number.isFinite(px) && px > 0) st.unitY = px;
    } else if (key === 'scale') {
      const sc = evalMathExpr(val);
      if (Number.isFinite(sc) && sc > 0) {
        st.xscale *= sc;
        st.yscale *= sc;
      }
    } else if (key === 'xscale') {
      const sc = evalMathExpr(val);
      if (Number.isFinite(sc) && sc !== 0) st.xscale *= sc;
    } else if (key === 'yscale') {
      const sc = evalMathExpr(val);
      if (Number.isFinite(sc) && sc !== 0) st.yscale *= sc;
    } else if (key === 'xshift') {
      const px = parseDimPx(val, CM_TO_PX);
      if (Number.isFinite(px)) st.xshiftPx += px;
    } else if (key === 'yshift') {
      const px = parseDimPx(val, CM_TO_PX);
      if (Number.isFinite(px)) st.yshiftPx += px;
    } else if (key === 'line width') {
      const lw = parseDimPx(val, PT_TO_PX);
      if (Number.isFinite(lw) && lw >= 0) st.lineWidthPx = lw;
    } else if (key === 'line cap') {
      const cap = val.toLowerCase();
      st.lineCap = cap === 'rect' ? 'square' : (cap === 'round' ? 'round' : 'butt');
    } else if (key === 'line join') {
      const j = val.toLowerCase();
      st.lineJoin = (j === 'round' || j === 'bevel') ? j : 'miter';
    } else if (key === 'color') {
      const resolved = resolveTikzColor(val);
      if (resolved) {
        const col = resolved === '#000000' ? 'ink' : resolved;
        if (defaultPaint === 'fill') st.fill = col;
        else if (defaultPaint === 'filldraw') { st.stroke = col; st.fill = col; }
        else st.stroke = col;
        st.textColor = col;
      }
    } else if (key === 'draw') {
      const resolved = resolveTikzColor(val);
      if (resolved) st.stroke = resolved === '#000000' ? 'ink' : resolved;
    } else if (key === 'fill') {
      const resolved = resolveTikzColor(val);
      if (resolved) st.fill = resolved === '#000000' ? 'ink' : resolved;
    } else if (key === 'text') {
      const resolved = resolveTikzColor(val);
      if (resolved) st.textColor = resolved === '#000000' ? 'ink' : resolved;
    } else if (key === 'opacity') {
      const op = evalMathExpr(val);
      if (Number.isFinite(op)) st.opacity = Math.max(0, Math.min(1, op));
    } else if (key === 'draw opacity') {
      const op = evalMathExpr(val);
      if (Number.isFinite(op)) st.drawOpacity = Math.max(0, Math.min(1, op));
    } else if (key === 'fill opacity') {
      const op = evalMathExpr(val);
      if (Number.isFinite(op)) st.fillOpacity = Math.max(0, Math.min(1, op));
    } else if (key === 'pos') {
      const p = evalMathExpr(val);
      if (Number.isFinite(p)) st.pos = Math.max(0, Math.min(1, p));
    } else if (key === 'step') {
      const sv = evalMathExpr(val.replace(/cm|pt|mm/gi, ''));
      if (Number.isFinite(sv) && sv > 0) {
        st.xStep = sv;
        st.yStep = sv;
      }
    } else if (key === 'xstep') {
      const sv = evalMathExpr(val.replace(/cm|pt|mm/gi, ''));
      if (Number.isFinite(sv) && sv > 0) st.xStep = sv;
    } else if (key === 'ystep') {
      const sv = evalMathExpr(val.replace(/cm|pt|mm/gi, ''));
      if (Number.isFinite(sv) && sv > 0) st.yStep = sv;
    } else if (key === 'domain') {
      const dm = val.split(':');
      if (dm.length === 2) {
        const a = evalMathExpr(dm[0]);
        const b = evalMathExpr(dm[1]);
        if (Number.isFinite(a) && Number.isFinite(b)) {
          st.domainStart = a;
          st.domainEnd = b;
        }
      }
    } else if (key === 'samples') {
      const sm = Math.round(evalMathExpr(val));
      if (Number.isFinite(sm) && sm >= 2) st.samples = Math.min(300, sm);
    } else if (/^(above|below|left|right)$/.test(key)) {
      st.anchor = key;
    }
  }
  return st;
}
