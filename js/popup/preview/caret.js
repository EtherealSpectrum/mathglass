// Caret injection στο LaTeX + εύρεση του caret στο DOM + cursor helpers.
//
// Το caret αναπαρίσταται ως \rlap{\color{#8b7bfe}{\rule[-0.18em]{0.11em}{1.08em}}}
// που render-άρεται ως ένα λεπτό μοβ ορθογώνιο. Μετά το render το βρίσκουμε με
// findCaretElement() και του προσθέτουμε class .mg-katex-caret για styling/animation.

import { renderToString as renderMathToString, isEngineReady, getEngine } from '../../core/math-engine.js';
import { isUnarySignAt } from '../../core/latex/parsing.js';

export const CARET_COLOR_HEX = '#8b7bfe';
export const CARET_TEX = `\\smash{\\rlap{\\color{${CARET_COLOR_HEX}}{\\rule[-0.18em]{0.11em}{1.08em}}}}`;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ─── Low-level token parsing (private) ──────────────────────────────────────
function readTokenEnd(s, idx) {
  if (idx >= s.length) return idx;
  if (s[idx] === '\\') {
    if (idx + 1 < s.length && /[a-zA-Z@]/.test(s[idx + 1])) {
      let j = idx + 2;
      while (j < s.length && /[a-zA-Z@]/.test(s[j])) j++;
      return j;
    }
    return Math.min(s.length, idx + 2);
  }
  return idx + 1;
}

function findMatchingBrace(s, openIdx) {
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

// ─── Cursor helpers (exported — χρησιμοποιούνται από render/sync/init) ──────
export function getActiveCursorPos(ta) {
  if (!ta) return 0;
  return (ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd) ?? ta.value.length;
}

export function getSelectionBounds(ta) {
  if (!ta) return { start: 0, end: 0, active: false };
  const s = ta.selectionStart ?? 0;
  const e = ta.selectionEnd ?? 0;
  const start = Math.min(s, e);
  const end = Math.max(s, e);
  return { start, end, active: end > start };
}

const KNOWN_CMD_CACHE = new Map();
const COMMON_KNOWN_CMDS = /^\\(?:frac|dfrac|tfrac|cfrac|binom|dbinom|tbinom|sqrt|root|left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|text|textbf|textit|textrm|textsf|texttt|mathrm|mathbf|mathit|mathbb|mathcal|mathfrak|mathsf|mathtt|boldsymbol|bm|operatorname|limits|nolimits|stackrel|overset|underset|color|textcolor|colorbox|fcolorbox|rule|hspace|vspace|noalign|phantom|hphantom|vphantom|not|neg|overline|underline|widehat|widetilde|vec|hat|bar|tilde|dot|ddot|acute|grave|breve|check|overbrace|underbrace|xrightarrow|xleftarrow|begin|end|sum|prod|coprod|int|iint|iiint|oint|lim|limsup|liminf|sup|inf|max|min|arg|det|dim|gcd|hom|ker|lg|ln|log|exp|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|arccot|arcsec|arccsc|sinh|cosh|tanh|coth|sech|csch|tg|ctg|arctg|arcctg|Si|Ci|Ei|Li|sgn|rot|grad|erf|Pr|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|varpi|rho|varrho|sigma|varsigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|infty|partial|nabla|forall|exists|nexists|emptyset|varnothing|in|notin|ni|subset|subseteq|supset|supseteq|cup|cap|setminus|times|div|cdot|pm|mp|ast|star|circ|bullet|leq|le|geq|ge|neq|ne|approx|equiv|cong|sim|simeq|propto|perp|parallel|angle|triangle|square|degree|prime|ldots|cdots|vdots|ddots|quad|qquad|hline|cr|newline|displaystyle|textstyle|scriptstyle|scriptscriptstyle|rm|bf|it|sf|tt|cal)$/;

function isKnownLatexCommand(cmd, customChecker) {
  if (typeof customChecker === 'function') return Boolean(customChecker(cmd));
  const engine = getEngine();
  const cacheKey = `${engine}:${cmd}`;
  if (KNOWN_CMD_CACHE.has(cacheKey)) return KNOWN_CMD_CACHE.get(cacheKey);
  if (isEngineReady()) {
    let known = true;
    try {
      renderMathToString(cmd, { throwOnError: true, displayMode: false });
    } catch (err) {
      const msg = String(err?.rawMessage || err?.message || '');
      known = err?.id !== 'UndefinedControlSequence' && !/Undefined control sequence|Άγνωστη εντολή LaTeX/i.test(msg);
    }
    if (KNOWN_CMD_CACHE.size >= 400) KNOWN_CMD_CACHE.clear();
    KNOWN_CMD_CACHE.set(cacheKey, known);
    return known;
  }
  return COMMON_KNOWN_CMDS.test(cmd);
}

// ─── Caret injection ────────────────────────────────────────────────────────
export function injectLatexCaret(rawMath, cursorOffset, opts = {}) {
  const n = rawMath.length;
  let pos = clamp(cursorOffset, 0, n);
  let unknownSplit = null;

  let i = 0;
  while (i < n) {
    const ch = rawMath[i];
    if (ch === '%') {
      const nl = rawMath.indexOf('\n', i);
      const end = nl === -1 ? n : nl;
      if (pos > i && pos <= end) pos = i;
      i = end + 1;
      continue;
    }
    if (ch === '\\') {
      if (rawMath.startsWith('\\begin{', i)) {
        const endB = rawMath.indexOf('}', i + 7);
        if (endB !== -1) {
          const envName = rawMath.slice(i + 7, endB).trim();
          let afterEnv = endB + 1;
          if ((envName === 'array' || envName === 'tabular') && rawMath[afterEnv] === '{') {
            const specEnd = findMatchingBrace(rawMath, afterEnv);
            if (specEnd !== -1) afterEnv = specEnd + 1;
          }
          if (pos > i && pos < afterEnv) pos = afterEnv;
          i = afterEnv;
          continue;
        }
      }
      if (rawMath.startsWith('\\end{', i)) {
        const endE = rawMath.indexOf('}', i + 5);
        if (endE !== -1) {
          if (pos > i && pos <= endE + 1) pos = i;
          i = endE + 1;
          continue;
        }
      }
      if (rawMath.startsWith('\\left', i) && !/[a-zA-Z]/.test(rawMath[i + 5] || '')) {
        let j = i + 5;
        while (j < n && rawMath[j] === ' ') j++;
        const delEnd = readTokenEnd(rawMath, j);
        if (pos > i && pos < delEnd) pos = delEnd;
        i = delEnd;
        continue;
      }
      if (rawMath.startsWith('\\right', i) && !/[a-zA-Z]/.test(rawMath[i + 6] || '')) {
        let j = i + 6;
        while (j < n && rawMath[j] === ' ') j++;
        const delEnd = readTokenEnd(rawMath, j);
        if (pos > i && pos < delEnd) pos = pos <= i + 6 ? i : delEnd;
        i = delEnd;
        continue;
      }
      const cmdEnd = readTokenEnd(rawMath, i);
      const cmd = rawMath.slice(i, cmdEnd);
      if (pos > i && pos < cmdEnd) {
        if (isKnownLatexCommand(cmd, opts.isKnownCommand)) {
          pos = cmdEnd;
        } else {
          unknownSplit = { start: i, pos, end: cmdEnd };
        }
      }

      if (cmd === '\\\\' || cmd === '\\cr') {
        let j = cmdEnd;
        if (cmd === '\\\\' && rawMath[j] === '*') j++;
        while (j < n && (rawMath[j] === ' ' || rawMath[j] === '\t')) j++;
        if (rawMath.startsWith('\\noalign', j) && !/[a-zA-Z]/.test(rawMath[j + 8] || '')) {
          let k = j + 8;
          while (k < n && rawMath[k] === ' ') k++;
          if (rawMath[k] === '{') {
            const bEnd = findMatchingBrace(rawMath, k);
            if (bEnd !== -1 && pos >= cmdEnd && pos <= bEnd + 1) {
              pos = bEnd + 1;
            }
          }
        }
      }

      if (/^\\(?:color|textcolor|hspace|vspace|rule|noalign)$/.test(cmd)) {
        let j = cmdEnd;
        while (j < n && rawMath[j] === ' ') j++;
        if (rawMath[j] === '{') {
          const bEnd = findMatchingBrace(rawMath, j);
          if (bEnd !== -1 && pos > i && pos <= bEnd + 1) {
            pos = bEnd + 1;
          }
        }
      }
      i = cmdEnd;
      continue;
    }
    i++;
  }

  if (unknownSplit) {
    const beforeLetters = rawMath.slice(unknownSplit.start + 1, unknownSplit.pos);
    const afterLetters = rawMath.slice(unknownSplit.pos, unknownSplit.end);
    if (opts.errorColor) {
      const headTex = `{\\color{${opts.errorColor}}{\\texttt{\\textbackslash${beforeLetters ? ' ' + beforeLetters : ''}}}}`;
      const tailTex = `{\\color{${opts.errorColor}}{\\texttt{${afterLetters}}}}`;
      return rawMath.slice(0, unknownSplit.start) + headTex + CARET_TEX + tailTex + rawMath.slice(unknownSplit.end);
    }
    const safeHead = unknownSplit.pos === unknownSplit.start + 1
      ? '\\texttt{\\textbackslash}'
      : rawMath.slice(unknownSplit.start, unknownSplit.pos);
    return rawMath.slice(0, unknownSplit.start) + safeHead + CARET_TEX + rawMath.slice(unknownSplit.pos);
  }

  let bsCount = 0;
  for (let k = pos - 1; k >= 0 && rawMath[k] === '\\'; k--) bsCount++;
  if (bsCount % 2 === 1) {
    if (opts.errorColor) {
      const errBackslash = `{\\color{${opts.errorColor}}{\\texttt{\\textbackslash}}}`;
      let prevBeforeBs = pos - 2;
      while (prevBeforeBs >= 0 && (rawMath[prevBeforeBs] === ' ' || rawMath[prevBeforeBs] === '\t')) prevBeforeBs--;
      const wrapped = (prevBeforeBs >= 0 && (rawMath[prevBeforeBs] === '^' || rawMath[prevBeforeBs] === '_'))
        ? `{${errBackslash}${CARET_TEX}}`
        : `${errBackslash}${CARET_TEX}`;
      return rawMath.slice(0, pos - 1) + wrapped + rawMath.slice(pos);
    }
    return rawMath.slice(0, pos - 1) + CARET_TEX + rawMath.slice(pos - 1);
  }

  if (opts.errorColor && pos < n && rawMath[pos] === '\\' && (pos + 1 >= n || rawMath[pos + 1] === '\n' || rawMath[pos + 1] === '\r')) {
    const errBackslash = `{\\color{${opts.errorColor}}{\\texttt{\\textbackslash}}}`;
    let prevBeforeBs = pos - 1;
    while (prevBeforeBs >= 0 && (rawMath[prevBeforeBs] === ' ' || rawMath[prevBeforeBs] === '\t')) prevBeforeBs--;
    const wrapped = (prevBeforeBs >= 0 && (rawMath[prevBeforeBs] === '^' || rawMath[prevBeforeBs] === '_'))
      ? `{${CARET_TEX}${errBackslash}}`
      : `${CARET_TEX}${errBackslash}`;
    return rawMath.slice(0, pos) + wrapped + rawMath.slice(pos + 1);
  }

  let nextNonWs = pos;
  while (nextNonWs < n && (rawMath[nextNonWs] === ' ' || rawMath[nextNonWs] === '\t')) nextNonWs++;
  let prevNonWs = pos - 1;
  while (prevNonWs >= 0 && (rawMath[prevNonWs] === ' ' || rawMath[prevNonWs] === '\t')) prevNonWs--;

  if (rawMath[nextNonWs] === '{' && prevNonWs >= 0 && (rawMath[prevNonWs] === '^' || rawMath[prevNonWs] === '_' || rawMath[prevNonWs] === '}' || rawMath[prevNonWs] === ']' || /[a-zA-Z]/.test(rawMath[prevNonWs]))) {
    const beforePrev = rawMath.slice(0, prevNonWs + 1);
    if (/(?:\\(?:frac|dfrac|tfrac|binom|sqrt|vec|hat|bar|tilde|dot|ddot|overline|underline|overset|underset|stackrel|text|textbf|mathrm|mathbf|mathbb|mathcal|operatorname|textcolor|colorbox|fcolorbox|xrightarrow|xleftarrow)\s*(?:\[[^\]]*\])?(?:\{[^}]*\})*|[_^]|\})$/.test(beforePrev)) {
      pos = nextNonWs + 1;
      prevNonWs = nextNonWs;
    }
  }

  if (prevNonWs >= 0 && (rawMath[prevNonWs] === '^' || rawMath[prevNonWs] === '_')) {
    let afterScript = pos;
    while (afterScript < n && (rawMath[afterScript] === ' ' || rawMath[afterScript] === '\t')) afterScript++;
    if (afterScript >= n || rawMath[afterScript] === '}' || (rawMath[afterScript] === '\\' && rawMath.startsWith('\\end{', afterScript))) {
      return rawMath.slice(0, pos) + '{' + CARET_TEX + '}' + rawMath.slice(pos);
    }
    if (rawMath[afterScript] !== '{') {
      const tokEnd = readTokenEnd(rawMath, afterScript);
      return rawMath.slice(0, pos) + '{' + CARET_TEX + rawMath.slice(afterScript, tokEnd) + '}' + rawMath.slice(tokEnd);
    }
  }

  let afterCaret = pos;
  while (afterCaret < n && (rawMath[afterCaret] === ' ' || rawMath[afterCaret] === '\t')) afterCaret++;
  if (afterCaret < n && (rawMath[afterCaret] === '-' || rawMath[afterCaret] === '+') && isUnarySignAt(rawMath, afterCaret)) {
    let prevSignNonWs = afterCaret - 1;
    while (prevSignNonWs >= 0 && /\s/.test(rawMath[prevSignNonWs])) prevSignNonWs--;
    if (prevSignNonWs < pos) {
      return (
        rawMath.slice(0, pos) +
        CARET_TEX +
        rawMath.slice(pos, afterCaret) +
        `\\mathord{${rawMath[afterCaret]}}` +
        rawMath.slice(afterCaret + 1)
      );
    }
  }

  return rawMath.slice(0, pos) + CARET_TEX + rawMath.slice(pos);
}

export function findCaretElement(root) {
  if (!root) return null;
  return (
    root.querySelector('.mg-katex-caret') ||
    root.querySelector('rect[fill="#8b7bfe"], rect[fill*="139, 123, 254"]') ||
    root.querySelector('g[fill="#8b7bfe"], g[fill*="139, 123, 254"]') ||
    root.querySelector(
      '.katex-rule[style*="#8b7bfe"], .katex-rule[style*="139, 123, 254"], ' +
      '.rule[style*="#8b7bfe"], .rule[style*="139, 123, 254"]'
    )
  );
}

export function markCaretElement(root) {
  const el = findCaretElement(root);
  if (el) el.classList.add('mg-katex-caret');
  return el;
}