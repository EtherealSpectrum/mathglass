import { CM_TO_PX, EM_TO_PX, IN_TO_PX, MM_TO_PX, PT_TO_PX } from './constants.js';

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripTexComments(src) {
  return String(src ?? '')
    .split(/\r?\n/)
    .map(line => {
      let out = '';
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '%' && (i === 0 || line[i - 1] !== '\\')) {
          break;
        }
        out += line[i];
      }
      return out;
    })
    .join('\n');
}

export function splitTopLevelComma(str) {
  const parts = [];
  let cur = '';
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '{') brace++;
    else if (ch === '}' && brace > 0) brace--;
    else if (ch === '(') paren++;
    else if (ch === ')' && paren > 0) paren--;
    else if (ch === '[') bracket++;
    else if (ch === ']' && bracket > 0) bracket--;
    if (ch === ',' && paren === 0 && brace === 0 && bracket === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

export function readBalancedGroup(str, startIdx, openCh = '{', closeCh = '}') {
  if (str[startIdx] !== openCh) return null;
  let depth = 0;
  for (let i = startIdx; i < str.length; i++) {
    if (str[i] === '\\') {
      i++;
      continue;
    }
    if (str[i] === openCh) depth++;
    else if (str[i] === closeCh) {
      depth--;
      if (depth === 0) {
        return { content: str.slice(startIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

export function skipWhitespace(str, idx) {
  while (idx < str.length && /\s/.test(str[idx])) idx++;
  return idx;
}

/**
 * Recursive-descent TikZ/PGF math evaluator supporting trig (degrees & `r` suffix),
 * arithmetic, exponents, and ternary conditionals without eval().
 */
export function evalMathExpr(exprStr, vars = {}) {
  let src = String(exprStr ?? '').trim();
  if (!src) return NaN;
  src = src.replace(/^\((.*)\)$/, (_, inner) => {
    let depth = 0;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === '(') depth++;
      else if (inner[i] === ')') {
        depth--;
        if (depth < 0) return `(${inner})`;
      }
    }
    return inner;
  });

  for (const [k, v] of Object.entries(vars)) {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    src = src.replace(new RegExp(esc + '(?![A-Za-z0-9_])', 'g'), `(${Number(v)})`);
  }

  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!m) return NaN;
      tokens.push({ type: 'num', value: parseFloat(m[0]) });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      const id = m[0];
      if (id === 'r' && tokens.length > 0) {
        tokens.push({ type: 'rad' });
      } else {
        tokens.push({ type: 'id', value: id });
      }
      i += id.length;
      continue;
    }
    if ('+-*/^(),?:'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    return NaN;
  }

  let pos = 0;
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseTernary() {
    const cond = parseAddSub();
    if (peek()?.type === 'op' && peek().value === '?') {
      consume();
      const tVal = parseTernary();
      if (peek()?.type === 'op' && peek().value === ':') consume();
      const fVal = parseTernary();
      return cond ? tVal : fVal;
    }
    return cond;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMulDiv() {
    let left = parsePow();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePow();
      left = op === '*' ? left * right : left / right;
    }
    return left;
  }

  function parsePow() {
    let base = parseUnary();
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePow();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let v = parsePrimary();
    if (peek()?.type === 'rad') {
      consume();
      v = (v * 180) / Math.PI;
    }
    return v;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return NaN;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      const val = parseTernary();
      if (peek()?.type === 'op' && peek().value === ')') consume();
      return val;
    }
    if (tok.type === 'id') {
      consume();
      const name = tok.value.toLowerCase();
      if (peek()?.type === 'op' && peek().value === '(') {
        consume();
        const args = [];
        if (!(peek()?.type === 'op' && peek().value === ')')) {
          args.push(parseTernary());
          while (peek()?.type === 'op' && peek().value === ',') {
            consume();
            args.push(parseTernary());
          }
        }
        if (peek()?.type === 'op' && peek().value === ')') consume();
        const deg = a => (a * Math.PI) / 180;
        switch (name) {
          case 'sin': return Math.sin(deg(args[0]));
          case 'cos': return Math.cos(deg(args[0]));
          case 'tan': return Math.tan(deg(args[0]));
          case 'asin': return (Math.asin(args[0]) * 180) / Math.PI;
          case 'acos': return (Math.acos(args[0]) * 180) / Math.PI;
          case 'atan': return (Math.atan(args[0]) * 180) / Math.PI;
          case 'atan2': return (Math.atan2(args[0], args[1]) * 180) / Math.PI;
          case 'deg': return (args[0] * 180) / Math.PI;
          case 'rad': return (args[0] * Math.PI) / 180;
          case 'sqrt': return Math.sqrt(args[0]);
          case 'abs': return Math.abs(args[0]);
          case 'ln': return Math.log(args[0]);
          case 'log': return Math.log10(args[0]);
          case 'log2': return Math.log2(args[0]);
          case 'exp': return Math.exp(args[0]);
          case 'floor': return Math.floor(args[0]);
          case 'ceil': return Math.ceil(args[0]);
          case 'round': return Math.round(args[0]);
          case 'min': return Math.min(...args);
          case 'max': return Math.max(...args);
          case 'pow': return Math.pow(args[0], args[1]);
          case 'sign': return Math.sign(args[0]);
          default: return NaN;
        }
      }
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      return NaN;
    }
    return NaN;
  }

  const out = parseTernary();
  return Number.isFinite(out) ? out : NaN;
}

export function parseDimPx(raw, unitDefaultPx = PT_TO_PX) {
  const s = String(raw ?? '').trim();
  if (!s) return NaN;
  const m = s.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(cm|mm|pt|px|in|em|ex)?$/i);
  if (!m) {
    const val = evalMathExpr(s);
    return Number.isFinite(val) ? val * unitDefaultPx : NaN;
  }
  const num = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (!unit) return num * unitDefaultPx;
  if (unit === 'cm') return num * CM_TO_PX;
  if (unit === 'mm') return num * MM_TO_PX;
  if (unit === 'pt') return num * PT_TO_PX;
  if (unit === 'in') return num * IN_TO_PX;
  if (unit === 'em') return num * EM_TO_PX;
  if (unit === 'ex') return num * (EM_TO_PX * 0.45);
  return num;
}
