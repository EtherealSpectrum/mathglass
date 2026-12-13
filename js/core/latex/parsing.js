// Low-level LaTeX token parsing helpers
// Δεν εξαρτάται από τίποτα — μπορεί να χρησιμοποιηθεί παντού.

export const WORD_CHAR_RE = /[A-Za-z0-9\u0370-\u03FF\u1F00-\u1FFF]/;
export const CMD_CHAR_RE  = /[A-Za-z@]/;

/** Εντολές που το όρισμά τους είναι «κείμενο» (τα κενά είναι ορατά). */
export const TEXT_ARG_CMDS = new Set([
  '\\text', '\\textbf', '\\textit', '\\textrm', '\\texttt', '\\mbox',
]);

export function readLatexTokenEnd(s, idx) {
  if (idx >= s.length) return idx;
  if (s[idx] === '\\') {
    if (idx + 1 < s.length && CMD_CHAR_RE.test(s[idx + 1])) {
      let j = idx + 2;
      while (j < s.length && CMD_CHAR_RE.test(s[j])) j++;
      return j;
    }
    return Math.min(s.length, idx + 2);
  }
  return idx + 1;
}

export function findMatchingBraceEnd(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function findMatchingBracketInSeg(seg, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < seg.length; i++) {
    if (seg[i] === '\\') { i++; continue; }
    if (seg[i] === '[') depth++;
    else if (seg[i] === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function readDelimTokenEnd(seg, idx) {
  if (idx >= seg.length) return idx;
  if (seg[idx] === '\\') {
    if (idx + 1 < seg.length && CMD_CHAR_RE.test(seg[idx + 1])) {
      let j = idx + 2;
      while (j < seg.length && CMD_CHAR_RE.test(seg[j])) j++;
      return j;
    }
    return Math.min(seg.length, idx + 2);
  }
  return idx + 1;
}

const UNARY_PREV_CMDS = new Set([
  '\\pm', '\\mp', '\\times', '\\div', '\\cdot', '\\ast', '\\star', '\\circ', '\\bullet',
  '\\oplus', '\\otimes', '\\ominus', '\\odot', '\\cup', '\\cap', '\\setminus', '\\wedge', '\\vee',
  '\\leq', '\\le', '\\geq', '\\ge', '\\neq', '\\ne', '\\approx', '\\equiv', '\\cong', '\\sim', '\\simeq', '\\propto',
  '\\ll', '\\gg', '\\prec', '\\succ', '\\preceq', '\\succeq',
  '\\to', '\\rightarrow', '\\leftarrow', '\\leftrightarrow', '\\Rightarrow', '\\Leftarrow', '\\Leftrightarrow',
  '\\mapsto', '\\implies', '\\iff', '\\in', '\\notin', '\\ni', '\\subset', '\\subseteq', '\\supset', '\\supseteq',
  '\\sum', '\\prod', '\\coprod', '\\int', '\\iint', '\\iiint', '\\oint',
  '\\lim', '\\limsup', '\\liminf', '\\sup', '\\inf', '\\max', '\\min', '\\arg', '\\det', '\\dim', '\\gcd',
  '\\sin', '\\cos', '\\tan', '\\cot', '\\sec', '\\csc', '\\arcsin', '\\arccos', '\\arctan',
  '\\sinh', '\\cosh', '\\tanh', '\\coth', '\\ln', '\\log', '\\exp',
  '\\langle', '\\lfloor', '\\lceil', '\\lvert', '\\lVert', '\\lbrace', '\\lbrack',
  '\\colon', '\\mid', '\\parallel', '\\perp', '\\angle', '\\exists', '\\forall', '\\neg', '\\lor', '\\land',
  '\\left', '\\bigl', '\\Bigl', '\\biggl', '\\Biggl',
  '\\middle', '\\bigm', '\\Bigm', '\\biggm', '\\Biggm',
  '\\mathbin', '\\mathrel', '\\mathopen', '\\mathop', '\\mathpunct',
]);

export function isUnarySignAt(s, idx) {
  if (typeof s !== 'string' || idx < 0 || idx >= s.length) return false;
  if (s[idx] !== '-' && s[idx] !== '+') return false;
  let k = idx - 1;
  while (k >= 0 && /\s/.test(s[k])) k--;
  if (k < 0) return true;
  const prev = s[k];
  let bsCount = 0;
  for (let b = k - 1; b >= 0 && s[b] === '\\'; b--) bsCount++;
  if (bsCount % 2 === 1) {
    if (prev === '\\' || prev === '{' || prev === '[' || prev === '|') return true;
    return false;
  }
  if (
    prev === '{' || prev === '(' || prev === '[' || prev === '&' ||
    prev === '^' || prev === '_' || prev === ',' || prev === ';' || prev === ':' ||
    prev === '=' || prev === '<' || prev === '>' || prev === '+' || prev === '-' || prev === '*'
  ) {
    return true;
  }
  if (prev === '.' && /\\(?:left|middle|bigl|Bigl|biggl|Biggl|big|Big|bigg|Bigg)\.$/.test(s.slice(Math.max(0, k - 10), k + 1))) {
    return true;
  }
  if (/[A-Za-z@]/.test(prev)) {
    let cStart = k;
    while (cStart > 0 && /[A-Za-z@]/.test(s[cStart - 1])) cStart--;
    if (cStart > 0 && s[cStart - 1] === '\\') {
      let cmdBs = 0;
      for (let b = cStart - 2; b >= 0 && s[b] === '\\'; b--) cmdBs++;
      if (cmdBs % 2 === 0) {
        const cmd = s.slice(cStart - 1, k + 1);
        return UNARY_PREV_CMDS.has(cmd);
      }
    }
  }
  return false;
}