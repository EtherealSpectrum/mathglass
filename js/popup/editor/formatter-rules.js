/**
 * Pure formatting helpers for LaTeX source code normalization.
 * Protects explicit visible spacing commands (`\ `, `\quad`, `\qquad`, `\,`, `\;`, `\:`)
 * and `\text{...}` spans before applying structural/operator formatting rules.
 */

const PLACEHOLDER_PREFIX = '\uE000MGPROT';
const PLACEHOLDER_SUFFIX = '\uE001';

/**
 * Replaces protected spans (`\text{...}`, `\quad`, `\qquad`, `\,`, `\;`, `\:`, `\!`, `\ `)
 * with private-use placeholders so formatting rules do not mutate them.
 *
 * @param {string} src - Raw LaTeX source.
 * @returns {{ text: string, tokens: string[] }} Tokenized text and lookup array.
 */
export function protectSpecialTokens(src) {
  const tokens = [];
  const hold = (val) => {
    const id = tokens.length;
    tokens.push(val);
    return `${PLACEHOLDER_PREFIX}${id}${PLACEHOLDER_SUFFIX}`;
  };

  let out = '';
  let i = 0;
  const s = String(src ?? '');

  while (i < s.length) {
    if (s[i] === '\\') {
      // Line break `\\` (with optional bracket spacing like `\\[6pt]`): keep `\\` intact, don't treat as `\ `.
      if (s[i + 1] === '\\') {
        out += '\\\\';
        i += 2;
        continue;
      }
      // Protected `\text{...}`, `\textrm{...}`, `\textbf{...}`, `\textit{...}`, `\mbox{...}`
      const textMatch = s.slice(i).match(/^\\(text|textrm|textbf|textit|mbox)\s*\{/);
      if (textMatch) {
        let j = i + textMatch[0].length;
        let depth = 1;
        while (j < s.length && depth > 0) {
          if (s[j] === '\\' && j + 1 < s.length) { j += 2; continue; }
          if (s[j] === '{') depth++;
          else if (s[j] === '}') depth--;
          j++;
        }
        out += hold(s.slice(i, j));
        i = j;
        continue;
      }
      // Protected `\qquad`, `\quad`
      const quadMatch = s.slice(i).match(/^\\(qquad|quad)(?![a-zA-Z])/);
      if (quadMatch) {
        out += hold(quadMatch[0]);
        i += quadMatch[0].length;
        continue;
      }
      // Protected control space `\ `, thin/medium/thick space `\,`, `\;`, `\:`, `\!`
      const next = s[i + 1];
      if (next === ' ' || next === ',' || next === ';' || next === ':' || next === '!') {
        out += hold(s.slice(i, i + 2));
        i += 2;
        continue;
      }
    }
    out += s[i];
    i++;
  }
  return { text: out, tokens };
}

/**
 * Restores previously protected tokens back into formatted text.
 *
 * @param {string} text - Text containing protection placeholders.
 * @param {string[]} tokens - Lookup array produced by `protectSpecialTokens`.
 * @returns {string} Restored text.
 */
export function restoreSpecialTokens(text, tokens) {
  if (!tokens?.length) return text;
  const re = new RegExp(`${PLACEHOLDER_PREFIX}(\\d+)${PLACEHOLDER_SUFFIX}`, 'g');
  return String(text).replace(re, (_m, idx) => tokens[Number(idx)] ?? '');
}

/**
 * Collapses consecutive horizontal spaces/tabs into a single space while preserving newlines.
 *
 * @param {string} src
 * @returns {string}
 */
export function collapseHorizontalSpaces(src) {
  return String(src).replace(/[^\S\r\n]+/g, ' ');
}

/**
 * Removes trailing spaces on every line.
 *
 * @param {string} src
 * @returns {string}
 */
export function trimTrailingSpaces(src) {
  return String(src).replace(/[^\S\r\n]+$/gm, '');
}

/**
 * Removes whitespace right after `{` and right before `}`.
 * Preserves newlines inside multi-line blocks by only stripping horizontal spaces.
 *
 * @param {string} src
 * @returns {string}
 */
export function normalizeBraceInnerSpacing(src) {
  return String(src)
    .replace(/\{[^\S\r\n]+/g, '{')
    .replace(/[^\S\r\n]+\}/g, '}');
}

/**
 * Normalizes binary operator spacing (`+`, `-`, `=`, `<`, `>`), preserving unary `+`/`-`
 * and command arguments/optional brackets.
 *
 * @param {string} src
 * @returns {string}
 */
export function normalizeOperatorSpacing(src) {
  let out = String(src)
    .replace(/[^\S\r\n]*&=[^\S\r\n]*/g, ' &= ')
    .replace(/[^\S\r\n]*&(?!\s*=)[^\S\r\n]*/g, ' & ')
    .replace(/(?<!&)\s*=\s*/g, ' = ')
    .replace(/\s*([<>])\s*/g, ' $1 ');

  // Normalize `+` and `-` when binary (preceded by operand char like letter, digit, `}`, `)`, `]`, `|`, `.`, `'`, `!`)
  out = out.replace(/([a-zA-Z0-9})\]|.!'])\s*([+-])\s*([^\s,.;:!?}\])\\]|\\[a-zA-Z]+|[({[])/g, '$1 $2 $3');
  // Tight unary `-` / `+` right after `{`, `(`, `[`, `=`, `,`, `&` when spaced like `{ - b` -> `{-b`
  out = out.replace(/([{([=,&])\s*([+-])\s+([a-zA-Z0-9\\({[])/g, (m, prev, sign, next) => {
    return prev === '=' || prev === ',' || prev === '&' ? `${prev} ${sign}${next}` : `${prev}${sign}${next}`;
  });
  return out;
}

/**
 * Ensures commas have no leading horizontal space and one space after when followed by a token.
 *
 * @param {string} src
 * @returns {string}
 */
export function normalizeCommaSpacing(src) {
  return String(src)
    .replace(/[^\S\r\n]*,/g, ',')
    .replace(/,([^\s\r\n}\])])/g, ', $1');
}

/**
 * Removes spaces directly around superscript (`^`) and subscript (`_`) operators.
 *
 * @param {string} src
 * @returns {string}
 */
export function normalizeScriptSpacing(src) {
  return String(src).replace(/[^\S\r\n]*([_^])[^\S\r\n]*/g, '$1');
}

/**
 * Collapses redundant consecutive `\\` breaks (`a\\ \\ b` -> `a \\ b`) and spaces `\\` cleanly.
 *
 * @param {string} src
 * @returns {string}
 */
export function normalizeDoubleBackslash(src) {
  return String(src)
    .replace(/\\\\(?:[^\S\r\n]*\\\\)+/g, '\\\\')
    .replace(/([^\s\r\n])\\\\/g, '$1 \\\\')
    .replace(/\\\\([^\s\r\n[\r\n])/g, '\\\\ $1');
}

/**
 * Formats `\begin{env}...\end{env}` blocks onto clean indented lines.
 *
 * @param {string} src
 * @returns {string}
 */
export function formatEnvironments(src) {
  let out = String(src);
  out = out.replace(/(\\begin\{[a-zA-Z*]+\}(?:\[[^\]]*\])?(?:\{[^}]*\})?)[^\S\r\n]*(?=[^\r\n])/g, '$1\n');
  out = out.replace(/([^\r\n])[^\S\r\n]*(\\end\{[a-zA-Z*]+\})/g, '$1\n$2');
  out = out.replace(/\\\\([^\S\r\n]*(?:\[[^\]]*\])?)\s*(?=[^\r\n])/g, '\\\\$1\n');

  const lines = out.split(/\r?\n/);
  let depth = 0;
  const formatted = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (formatted.length && formatted[formatted.length - 1] !== '') formatted.push('');
      continue;
    }
    if (/^\\end\{[a-zA-Z*]+\}/.test(trimmed)) {
      depth = Math.max(0, depth - 1);
    }
    formatted.push(`${'  '.repeat(depth)}${trimmed}`);
    if (/^\\begin\{[a-zA-Z*]+\}/.test(trimmed) && !/\\end\{[a-zA-Z*]+\}/.test(trimmed)) {
      depth++;
    }
  }
  return formatted.join('\n').trim();
}
