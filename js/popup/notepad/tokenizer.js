import { extractAllMathRangesForNav } from '../../core/latex/index.js';
import { npState } from './state.js';

function findClosingDelimiter(chunk, start, delim) {
  let idx = start;
  const n = chunk.length;
  while (idx < n) {
    if (chunk[idx] === '\\' && delim !== '\\)' && delim !== '\\]' && delim !== '[/tex]' && delim !== '[/latex]') {
      idx += 2;
      continue;
    }
    if (delim === '[/tex]' || delim === '[/latex]') {
      if (chunk.slice(idx, idx + delim.length).toLowerCase() === delim) return idx;
    } else if (chunk.startsWith(delim, idx)) {
      return idx;
    }
    idx++;
  }
  return -1;
}

function findSingleDollarEnd(chunk, start) {
  let idx = start;
  const n = chunk.length;
  while (idx < n) {
    if (chunk[idx] === '\\') { idx += 2; continue; }
    if (chunk[idx] === '\n' && chunk[idx + 1] === '\n') return -1;
    if (chunk[idx] === '$' && chunk[idx + 1] !== '$') return idx;
    if (chunk[idx] === '$' && chunk[idx + 1] === '$') return -1;
    idx++;
  }
  return -1;
}

function isOwnLine(chunk, startIdx, endIdx) {
  let l = startIdx - 1;
  while (l >= 0 && (chunk[l] === ' ' || chunk[l] === '\t')) l--;
  const atStart = l < 0 || chunk[l] === '\n';
  let r = endIdx;
  while (r < chunk.length && (chunk[r] === ' ' || chunk[r] === '\t')) r++;
  const atEnd = r >= chunk.length || chunk[r] === '\n' || chunk[r] === '\r';
  return atStart && atEnd;
}

/**
 * Scans a non-`[code]` chunk for math delimiters (`$`, `$$`, `\[...\]`, `\(...)`, `[tex]`, `[latex]`).
 * @param {string} chunk
 * @param {number} baseOffset
 * @param {Array<object>} tokens
 * @returns {void}
 */
export function scanLatexChunk(chunk, baseOffset, tokens) {
  let textBuf = '';
  let textStart = baseOffset;
  let i = 0;
  const n = chunk.length;

  const flushText = endIdx => {
    if (textBuf) {
      tokens.push({ type: 'text', content: textBuf, raw: textBuf, start: textStart, end: baseOffset + endIdx });
      textBuf = '';
    }
  };
  const pushTextChar = (ch, idx) => {
    if (!textBuf) textStart = baseOffset + idx;
    textBuf += ch;
  };

  while (i < n) {
    if (chunk[i] === '\\' && chunk[i + 1] === '$') { pushTextChar('\\$', i); i += 2; continue; }

    if (chunk[i] === '[' && chunk.slice(i, i + 5).toLowerCase() === '[tex]') {
      const end = findClosingDelimiter(chunk, i + 5, '[/tex]');
      if (end !== -1) {
        flushText(i);
        const inner = chunk.slice(i + 5, end);
        const disp = isOwnLine(chunk, i, end + 6) || inner.includes('\n') || inner.includes('\\displaystyle') ||
          /\\begin\{(?:cases|aligned|pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix|matrix|array|gather|split)\}/.test(inner);
        tokens.push({
          type: 'math', display: disp, content: inner, raw: chunk.slice(i, end + 6),
          openDelim: chunk.slice(i, i + 5), closeDelim: chunk.slice(end, end + 6),
          start: baseOffset + i, end: baseOffset + end + 6,
          contentStart: baseOffset + i + 5, contentEnd: baseOffset + end,
        });
        i = end + 6; continue;
      }
    }

    if (chunk[i] === '[' && chunk.slice(i, i + 7).toLowerCase() === '[latex]') {
      const end = findClosingDelimiter(chunk, i + 7, '[/latex]');
      if (end !== -1) {
        flushText(i);
        tokens.push({
          type: 'math', display: true, content: chunk.slice(i + 7, end), raw: chunk.slice(i, end + 8),
          openDelim: chunk.slice(i, i + 7), closeDelim: chunk.slice(end, end + 8),
          start: baseOffset + i, end: baseOffset + end + 8,
          contentStart: baseOffset + i + 7, contentEnd: baseOffset + end,
        });
        i = end + 8; continue;
      }
    }

    if (chunk[i] === '$' && chunk[i + 1] === '$') {
      if (chunk.slice(i, i + 4) === '$$$$') {
        flushText(i);
        tokens.push({
          type: 'math', display: true, content: '', raw: '$$$$', openDelim: '$$', closeDelim: '$$',
          start: baseOffset + i, end: baseOffset + i + 4, contentStart: baseOffset + i + 2, contentEnd: baseOffset + i + 2,
        });
        i += 4; continue;
      }
      const isFollowedByBreak = i + 2 >= n || /^[\s\r\n.,;:!?)\]\[]/.test(chunk[i + 2]);
      let ddCount = 0;
      if (isFollowedByBreak) {
        for (let p = i; p < n;) {
          if (chunk[p] === '\\') { p += 2; continue; }
          if (chunk[p] === '$' && chunk[p + 1] === '$') { ddCount++; p += 2; continue; }
          p++;
        }
      }
      const end = (isFollowedByBreak && (ddCount % 2) === 1) ? -1 : findClosingDelimiter(chunk, i + 2, '$$');
      if (end !== -1) {
        flushText(i);
        tokens.push({
          type: 'math', display: true, content: chunk.slice(i + 2, end), raw: chunk.slice(i, end + 2),
          openDelim: '$$', closeDelim: '$$',
          start: baseOffset + i, end: baseOffset + end + 2, contentStart: baseOffset + i + 2, contentEnd: baseOffset + end,
        });
        i = end + 2; continue;
      }
      if (isFollowedByBreak) {
        flushText(i);
        tokens.push({
          type: 'math', display: false, content: '', raw: '$$', emptyInline: true, openDelim: '$', closeDelim: '$',
          start: baseOffset + i, end: baseOffset + i + 2, contentStart: baseOffset + i + 1, contentEnd: baseOffset + i + 1,
        });
        i += 2; continue;
      }
    }

    if (chunk[i] === '\\' && chunk[i + 1] === '[') {
      const end = findClosingDelimiter(chunk, i + 2, '\\]');
      if (end !== -1) {
        flushText(i);
        tokens.push({
          type: 'math', display: true, content: chunk.slice(i + 2, end), raw: chunk.slice(i, end + 2),
          openDelim: '\\[', closeDelim: '\\]',
          start: baseOffset + i, end: baseOffset + end + 2, contentStart: baseOffset + i + 2, contentEnd: baseOffset + end,
        });
        i = end + 2; continue;
      }
    }

    if (chunk[i] === '\\' && chunk[i + 1] === '(') {
      const end = findClosingDelimiter(chunk, i + 2, '\\)');
      if (end !== -1) {
        flushText(i);
        tokens.push({
          type: 'math', display: false, content: chunk.slice(i + 2, end), raw: chunk.slice(i, end + 2),
          openDelim: '\\(', closeDelim: '\\)',
          start: baseOffset + i, end: baseOffset + end + 2, contentStart: baseOffset + i + 2, contentEnd: baseOffset + end,
        });
        i = end + 2; continue;
      }
    }

    if (chunk[i] === '$' && chunk[i + 1] !== '$') {
      const end = findSingleDollarEnd(chunk, i + 1);
      if (end !== -1 && end > i + 1) {
        flushText(i);
        tokens.push({
          type: 'math', display: false, content: chunk.slice(i + 1, end), raw: chunk.slice(i, end + 1),
          openDelim: '$', closeDelim: '$',
          start: baseOffset + i, end: baseOffset + end + 1, contentStart: baseOffset + i + 1, contentEnd: baseOffset + end,
        });
        i = end + 1; continue;
      }
    }

    pushTextChar(chunk[i], i);
    i++;
  }
  flushText(i);
}

/**
 * Tokenizes hybrid phpBB + LaTeX document into `text`, `math`, and `code` tokens.
 * @param {string} input
 * @returns {Array<object>}
 */
export function tokenizeHybridLatex(input) {
  if (typeof input !== 'string') return [];
  const cache = npState.hybridTokenCache;
  if (cache.has(input)) {
    const cached = cache.get(input);
    cache.delete(input);
    cache.set(input, cached);
    return cached;
  }
  const tokens = [];
  const codeRe = /\[code\]([\s\S]*?)\[\/code\]/gi;
  let lastIdx = 0;
  let m;
  while ((m = codeRe.exec(input)) !== null) {
    if (m.index > lastIdx) scanLatexChunk(input.slice(lastIdx, m.index), lastIdx, tokens);
    tokens.push({ type: 'code', content: m[1], raw: m[0], start: m.index, end: m.index + m[0].length });
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < input.length) scanLatexChunk(input.slice(lastIdx), lastIdx, tokens);
  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(input, tokens);
  return tokens;
}

/**
 * Returns whether the cursor position lies inside an open or closed KaTeX math span.
 * @param {string} input
 * @param {number} cursorPos
 * @returns {boolean}
 */
export function isCursorInsideKaTeX(input, cursorPos) {
  const pos = Math.max(0, Math.min(input.length, cursorPos));
  const tokens = tokenizeHybridLatex(input);
  for (const tok of tokens) {
    if (tok.type === 'code' && pos >= tok.start && pos <= tok.end) return false;
    if (tok.type === 'math' && pos >= tok.contentStart && pos <= tok.contentEnd) return true;
  }
  const activeText = tokens.find(t => t.type === 'text' && pos >= t.start && pos <= t.end);
  if (!activeText) return false;
  const chunk = activeText.content;
  const localPos = pos - activeText.start;
  for (let i = 0; i < localPos; i++) {
    if (chunk[i] === '\\' && chunk[i + 1] === '$') { i++; continue; }
    if (chunk[i] === '[' && chunk.slice(i, i + 5).toLowerCase() === '[tex]' && localPos >= i + 5) return true;
    if (chunk[i] === '[' && chunk.slice(i, i + 7).toLowerCase() === '[latex]' && localPos >= i + 7) return true;
    if (chunk[i] === '$' && chunk[i + 1] === '$' && localPos >= i + 1) return true;
    if (chunk[i] === '\\' && (chunk[i + 1] === '[' || chunk[i + 1] === '(') && localPos >= i + 2) return true;
    if (chunk[i] === '$' && chunk[i + 1] !== '$' && localPos >= i + 1 && !chunk.slice(i + 1, localPos).includes('\n\n')) return true;
  }
  return false;
}

/**
 * Finds the math range containing `pos`.
 * @param {string} src
 * @param {number} pos
 * @returns {object | null}
 */
export function findMathTokenAt(src, pos) {
  const ranges = extractAllMathRangesForNav(tokenizeHybridLatex(src));
  return ranges.find(r => pos >= r.contentStart && pos <= r.contentEnd) || null;
}

/**
 * Finds the math token enclosing `[start, end]`.
 * @param {string} src
 * @param {number} start
 * @param {number} end
 * @returns {object | null}
 */
export function findMathTokenForRange(src, start, end) {
  if (start === end) return findMathTokenAt(src, start);
  const tokens = tokenizeHybridLatex(src);
  return tokens.find(t => t.type === 'math' && start >= t.start && end <= t.end && start <= t.contentEnd && end >= t.contentStart) || null;
}

/**
 * Finds a `[code]...[/code]` token containing `pos`.
 * @param {string} src
 * @param {number} pos
 * @returns {object | null}
 */
export function findCodeTokenAt(src, pos) {
  return tokenizeHybridLatex(src).find(t => t.type === 'code' && pos >= t.start && pos <= t.end) || null;
}
