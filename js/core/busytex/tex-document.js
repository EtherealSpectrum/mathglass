import { translateLatexErrorToGreek, extractLatexErrorPosition, locateLatexErrorOffset } from '../errors.js';
import { EXTENSIBLE_ARROW_DEFS, GREEK_UNICODE_MAP } from './greek-map.js';

export const BASE_FONT_PT = 10;
export const PAGE_PAD_PT = 8;

const TOP_LEVEL_MATH_ENV_RE = /^\s*\\begin\s*\{\s*(align\*?|gather\*?|multline\*?|eqnarray\*?|equation\*?|flalign\*?|alignat\*?|displaymath|tabular\*?|tabularx|center|flushleft|flushright|itemize|enumerate|description|quote|quotation|minipage|proof)\s*\}/;
const TOP_LEVEL_PURE_MATH_ENV_RE = /^\s*\\begin\s*\{\s*(align\*?|gather\*?|multline\*?|eqnarray\*?|equation\*?|flalign\*?|alignat\*?|displaymath)\s*\}/;
const LEADING_STYLE_BEFORE_ENV_RE = /^(?:\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle)\s*)+(?=\\begin\s*\{)/;

export function resolveRootAssetUrl(relFromRoot, relFromHere) {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      return new URL(relFromHere, import.meta.url).href.replace(/\/+$/, '');
    }
  } catch { }
  const base = (typeof document !== 'undefined' && document.baseURI)
    || (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href)
    || '';
  if (base) {
    try {
      return new URL(relFromRoot, base).href.replace(/\/+$/, '');
    } catch { }
  }
  return String(relFromRoot || '').replace(/\/+$/, '');
}

function hexToRgbTuple(hex) {
  let clean = String(hex || '').replace(/^#/, '').trim();
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = (parseInt(clean.slice(0, 2), 16) / 255).toFixed(3);
  const g = (parseInt(clean.slice(2, 4), 16) / 255).toFixed(3);
  const b = (parseInt(clean.slice(4, 6), 16) / 255).toFixed(3);
  return `${r},${g},${b}`;
}

export function colorToRgbTuple(color) {
  const raw = String(color || '').trim();
  if (!raw) return null;
  const rgbMatch = raw.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*[\d.]+)?\s*\)$/i);
  if (rgbMatch) {
    const r = (Math.max(0, Math.min(255, Number(rgbMatch[1]) || 0)) / 255).toFixed(3);
    const g = (Math.max(0, Math.min(255, Number(rgbMatch[2]) || 0)) / 255).toFixed(3);
    const b = (Math.max(0, Math.min(255, Number(rgbMatch[3]) || 0)) / 255).toFixed(3);
    return `${r},${g},${b}`;
  }
  return hexToRgbTuple(raw);
}

function stripOuterMathDelimiters(raw) {
  const s = String(raw ?? '').trim();
  if (s.startsWith('\\[') && s.endsWith('\\]') && s.indexOf('\\]', 2) === s.length - 2) {
    return s.slice(2, -2).trim();
  }
  if (s.startsWith('\\(') && s.endsWith('\\)') && s.indexOf('\\)', 2) === s.length - 2) {
    return s.slice(2, -2).trim();
  }
  return s;
}

function preprocessTexForPdflatex(rawTex) {
  let out = stripOuterMathDelimiters(rawTex);
  out = out.replace(/\r\n?/g, '\n');
  out = out.replace(/\u00A0/g, ' ').replace(/[\u200B-\u200D\uFEFF]/g, '');

  out = out.replace(/\\(color|textcolor|colorbox)\s*\{\s*(#[0-9a-fA-F]{3,6})\s*\}/g, (full, cmd, hex) => {
    const rgb = hexToRgbTuple(hex);
    return rgb ? `\\${cmd}[rgb]{${rgb}}` : full;
  });

  out = out.replace(/\\fcolorbox\s*\{\s*(#[0-9a-fA-F]{3,6})\s*\}\s*\{\s*(#[0-9a-fA-F]{3,6})\s*\}/g, (full, h1, h2) => {
    const rgb1 = hexToRgbTuple(h1);
    const rgb2 = hexToRgbTuple(h2);
    return (rgb1 && rgb2) ? `\\fcolorbox[rgb]{${rgb1}}{${rgb2}}` : full;
  });

  return out;
}

export function buildBusyTexDocument(rawTex, options = {}) {
  const {
    displayMode = true,
    scale = 1,
    fleqn = false,
    textColor = null,
  } = options;

  const trimmed = String(rawTex ?? '').trim();
  let processed = preprocessTexForPdflatex(trimmed);
  const envCandidate = processed.replace(LEADING_STYLE_BEFORE_ENV_RE, '');
  const isTopEnv = TOP_LEVEL_MATH_ENV_RE.test(envCandidate);
  if (isTopEnv) {
    processed = envCandidate;
  }
  if (!isTopEnv || TOP_LEVEL_PURE_MATH_ENV_RE.test(processed)) {
    processed = processed.replace(/(?:[ \t]*\n){2,}/g, '\n');
    processed = processed.replace(/\\par(?![A-Za-z])/g, ' ');
  }
  const scaleFactor = Number.isFinite(scale) && scale > 0 ? Number(scale) : 1;
  const needsScaleBox = Math.abs(scaleFactor - 1) > 0.005;
  const rgbTuple = colorToRgbTuple(textColor);
  const useColor = Boolean(rgbTuple && rgbTuple !== '0.000,0.000,0.000');

  const hasDcases = /\\begin\s*\{\s*dcases\*?\s*\}/.test(processed);
  const pkgs = ['amsmath', 'amssymb', 'amsfonts'];
  if (/\\begin\s*\{\s*proof\s*\}/.test(processed)) pkgs.push('amsthm');
  if (/\\begin\s*\{\s*CD\s*\}/.test(processed)) pkgs.push('amscd');
  if (hasDcases || /\\begin\s*\{\s*(?:tabular\*?|array)\s*\}/.test(processed)) pkgs.push('array');
  if (/\\begin\s*\{\s*tabularx\s*\}/.test(processed)) pkgs.push('tabularx');
  if (useColor || /\\(?:text|f?color|colorbox)\b/.test(processed)) pkgs.push('color');
  if (needsScaleBox || /\\(?:includegraphics|scalebox|resizebox|rotatebox|reflectbox)\b/.test(processed)) pkgs.push('graphicx');
  if (/\\bm\b/.test(processed)) pkgs.push('bm');
  if (/\\(?:Box|Diamond|leadsto|lhd|rhd|unlhd|unrhd|mho|Join|sqsubset|sqsupset)\b/.test(processed)) pkgs.push('latexsym');

  const extArrowLines = [];
  for (const [cmd, defLine] of EXTENSIBLE_ARROW_DEFS) {
    if (processed.includes(cmd)) {
      extArrowLines.push(defLine);
    }
  }

  const hasNonAscii = /[^\x00-\x7F]/.test(processed);
  const unicodeLines = [];
  if (hasNonAscii) {
    const seenUnicode = new Set();
    for (const ch of processed) {
      if (ch.charCodeAt(0) < 128 || seenUnicode.has(ch)) continue;
      seenUnicode.add(ch);
      const decl = GREEK_UNICODE_MAP.get(ch);
      if (decl) unicodeLines.push(decl);
    }
  }

  const preambleLines = [
    `\\documentclass[${BASE_FONT_PT}pt${fleqn ? ',fleqn' : ''}]{article}`,
    ...(hasNonAscii ? ['\\usepackage[utf8]{inputenc}'] : []),
    `\\usepackage{${pkgs.join(',')}}`,
    ...(processed.includes('\\mathscr') ? ['\\usepackage[mathscr]{euscript}'] : []),
    ...(extArrowLines.length > 0 ? ['\\makeatletter', ...extArrowLines, '\\makeatother'] : []),
    ...(hasDcases ? ['\\newenvironment{dcases}{\\left\\{\\renewcommand{\\arraystretch}{1.2}\\begin{array}{@{}>{\\displaystyle}l@{\\quad}>{\\displaystyle}l@{}}}{\\end{array}\\right.}'] : []),
    ...(processed.includes('\\rot') ? ['\\providecommand{\\rot}{\\operatorname{rot}}'] : []),
    ...(processed.includes('\\erf') ? ['\\providecommand{\\erf}{\\operatorname{erf}}'] : []),
    ...(processed.includes('\\grad') ? ['\\providecommand{\\grad}{\\operatorname{grad}}'] : []),
    ...(processed.includes('\\Si') ? ['\\providecommand{\\Si}{\\operatorname{Si}}'] : []),
    ...(processed.includes('\\Ci') ? ['\\providecommand{\\Ci}{\\operatorname{Ci}}'] : []),
    ...(processed.includes('\\Ei') ? ['\\providecommand{\\Ei}{\\operatorname{Ei}}'] : []),
    ...(processed.includes('\\Li') ? ['\\providecommand{\\Li}{\\operatorname{Li}}'] : []),
    ...(processed.includes('\\tg') ? ['\\providecommand{\\tg}{\\operatorname{tg}}'] : []),
    ...(processed.includes('\\ctg') ? ['\\providecommand{\\ctg}{\\operatorname{ctg}}'] : []),
    ...(processed.includes('\\arctg') ? ['\\providecommand{\\arctg}{\\operatorname{arctg}}'] : []),
    ...(processed.includes('\\arcctg') ? ['\\providecommand{\\arcctg}{\\operatorname{arcctg}}'] : []),
    ...(processed.includes('\\lt') ? ['\\providecommand{\\lt}{<}'] : []),
    ...(processed.includes('\\gt') ? ['\\providecommand{\\gt}{>}'] : []),
    ...(processed.includes('\\arccot') ? ['\\providecommand{\\arccot}{\\operatorname{arccot}}'] : []),
    ...(processed.includes('\\arcsec') ? ['\\providecommand{\\arcsec}{\\operatorname{arcsec}}'] : []),
    ...(processed.includes('\\arccsc') ? ['\\providecommand{\\arccsc}{\\operatorname{arccsc}}'] : []),
    ...(processed.includes('\\sech') ? ['\\providecommand{\\sech}{\\operatorname{sech}}'] : []),
    ...(processed.includes('\\csch') ? ['\\providecommand{\\csch}{\\operatorname{csch}}'] : []),
    ...(processed.includes('\\sgn') ? ['\\providecommand{\\sgn}{\\operatorname{sgn}}'] : []),
    ...(processed.includes('\\degree') ? ['\\providecommand{\\degree}{^{\\circ}}'] : []),
    ...(processed.includes('\\coloneqq') ? ['\\providecommand{\\coloneqq}{\\mathrel{\\mathop:}=}'] : []),
    ...(processed.includes('\\eqqcolon') ? ['\\providecommand{\\eqqcolon}{=\\mathrel{\\mathop:}}'] : []),
    ...(processed.includes('\\Coloneqq') ? ['\\providecommand{\\Coloneqq}{\\mathrel{\\mathop{::}}=}'] : []),
    ...(processed.includes('\\Eqqcolon') ? ['\\providecommand{\\Eqqcolon}{=\\mathrel{\\mathop{::}}}'] : []),
    ...(/\\coloneq(?![A-Za-z])/.test(processed) ? ['\\providecommand{\\coloneq}{\\mathrel{\\mathop:}-}'] : []),
    ...(/\\eqcolon(?![A-Za-z])/.test(processed) ? ['\\providecommand{\\eqcolon}{-\\mathrel{\\mathop:}}'] : []),
    ...(processed.includes('\\prescript') ? ['\\providecommand{\\prescript}[3]{\\mathord{}{^{#1}_{#2}}#3}'] : []),
    ...(processed.includes('\\llbracket') ? ['\\providecommand{\\llbracket}{\\mathopen{\\lbrack\\mkern-2.5mu\\lbrack}}'] : []),
    ...(processed.includes('\\rrbracket') ? ['\\providecommand{\\rrbracket}{\\mathclose{\\rbrack\\mkern-2.5mu\\rbrack}}'] : []),
    ...(processed.includes('\\dd') ? ['\\providecommand{\\dd}{\\mathrm{d}}'] : []),
    ...(processed.includes('\\ket') ? ['\\providecommand{\\ket}[1]{\\left|#1\\right\\rangle}'] : []),
    ...(processed.includes('\\bra') ? ['\\providecommand{\\bra}[1]{\\left\\langle#1\\right|}'] : []),
    ...(processed.includes('\\braket') ? ['\\providecommand{\\braket}[2]{\\left\\langle#1\\middle|#2\\right\\rangle}'] : []),
    ...unicodeLines,
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{0pt}',
    '\\setlength{\\topskip}{0pt}',
    '\\setlength{\\hoffset}{0pt}',
    '\\setlength{\\voffset}{0pt}',
    '\\setlength{\\oddsidemargin}{0pt}',
    '\\setlength{\\evensidemargin}{0pt}',
    '\\setlength{\\topmargin}{0pt}',
    '\\setlength{\\headheight}{0pt}',
    '\\setlength{\\headsep}{0pt}',
    '\\setlength{\\footskip}{0pt}',
    '\\setlength{\\textwidth}{1000pt}',
    '\\setlength{\\textheight}{1200pt}',
    '\\newsavebox{\\mgbox}',
    '\\begin{document}',
  ];

  const userLineOffset = preambleLines.length;

  if (isTopEnv) {
    const colorLine = useColor ? `\\color[rgb]{${rgbTuple}}\n` : '';
    const innerContent = needsScaleBox
      ? `\\scalebox{${scaleFactor.toFixed(3)}}{\\begin{minipage}{960pt}\n${colorLine}${processed}\n\\end{minipage}}`
      : `\\begin{minipage}{960pt}\n${colorLine}${processed}\n\\end{minipage}`;
    const doc = [
      ...preambleLines,
      '\\pdfpagewidth=1100pt',
      '\\pdfpageheight=1400pt',
      `\\pdfhorigin=${PAGE_PAD_PT}pt`,
      `\\pdfvorigin=${PAGE_PAD_PT}pt`,
      innerContent,
      '\\end{document}',
      '',
    ].join('\n');
    return { texDocument: doc, userStartLine: userLineOffset + 5, processed };
  }

  const trailingLineComment = /(?:^|\n)(?:[^%\n\\]|\\.)*%[^\n]*$/.test(processed);
  const mathBody = trailingLineComment ? `${processed}\n` : processed;
  const baseMathExpr = displayMode ? `$\\displaystyle ${mathBody}$` : `$${mathBody}$`;
  const mathExpr = useColor ? `{\\color[rgb]{${rgbTuple}}${baseMathExpr}}` : baseMathExpr;
  const boxBody = needsScaleBox ? `\\scalebox{${scaleFactor.toFixed(3)}}{${mathExpr}}` : mathExpr;

  const doc = [
    ...preambleLines,
    '\\sbox{\\mgbox}{%',
    boxBody,
    '}%',
    '\\typeout{MGBOX:\\the\\wd\\mgbox:\\the\\ht\\mgbox:\\the\\dp\\mgbox}%',
    `\\pdfpagewidth=\\dimexpr\\wd\\mgbox+${PAGE_PAD_PT * 2}pt\\relax`,
    `\\pdfpageheight=\\dimexpr\\ht\\mgbox+\\dp\\mgbox+${PAGE_PAD_PT * 2}pt\\relax`,
    `\\pdfhorigin=${PAGE_PAD_PT}pt`,
    `\\pdfvorigin=${PAGE_PAD_PT}pt`,
    '\\noindent\\usebox{\\mgbox}%',
    '\\end{document}',
    '',
  ].join('\n');

  return { texDocument: doc, userStartLine: userLineOffset + 2, processed };
}

export function parseBusyTexLogError(logText, rawTex) {
  const log = String(logText || '');
  const src = String(rawTex || '');
  const bangMatch = log.match(/^!\s+([^\r\n]+)(?:\r?\n([^\r\n]+))?/m);

  let rawMsg = bangMatch ? bangMatch[1].trim() : 'Σφάλμα μεταγλώττισης BusyTeX (pdfLaTeX).';
  const contextLine = bangMatch?.[2]?.trim() || '';

  let tokenHint = '';
  let lineCtxClean = '';
  const tailAfterBang = bangMatch && typeof bangMatch.index === 'number'
    ? log.slice(bangMatch.index)
    : log;
  const lineErrMatch = tailAfterBang.match(/\bl\.(\d+)\s+([^\r\n]*)/);
  if (lineErrMatch) {
    const rawCtx = lineErrMatch[2].trim();
    lineCtxClean = rawCtx
      .replace(/^\.\.\./, '')
      .replace(/^\{\\color\[rgb\]\{[^}]+\}/, '')
      .replace(/^\$\\displaystyle\s*/, '')
      .replace(/^\$/, '')
      .trimStart();
    const lastCmd = rawCtx.match(/(\\[A-Za-z@]+|\\.)\s*$/);
    if (lastCmd) tokenHint = lastCmd[1];
  }

  rawMsg = rawMsg.replace(/^Package\s+[^\s]+\s+Error:\s*/i, '').replace(/\.$/, '').trim();

  if (/^Undefined control sequence$/i.test(rawMsg) && tokenHint) {
    rawMsg = `Undefined control sequence ${tokenHint}`;
  } else if (/^Missing \$ inserted$/i.test(rawMsg)) {
    rawMsg = 'Missing $ or math mode syntax error';
  } else if (/^Display math should end with \$\$$/i.test(rawMsg)) {
    rawMsg = 'Display math should end with $$';
  } else if (/^Extra \}, or forgotten \$$/i.test(rawMsg)) {
    rawMsg = 'Extra close brace or missing open brace';
  } else if (/^Too many \}'s$/i.test(rawMsg)) {
    rawMsg = "Too many }'s";
  } else if (/^Missing \} inserted$/i.test(rawMsg)) {
    rawMsg = 'Missing close brace';
  } else if (/^Missing \{ inserted$/i.test(rawMsg)) {
    rawMsg = 'Missing { inserted';
  } else if (/^Missing \\endgroup inserted$/i.test(rawMsg)) {
    rawMsg = 'Missing \\endgroup inserted';
  } else if (/^Extra \\right$/i.test(rawMsg)) {
    rawMsg = 'Extra \\right';
  } else if (/^Missing \\right\.? inserted/i.test(rawMsg)) {
    rawMsg = 'Missing \\right.';
  } else if (/^Extra alignment tab has been changed to \\cr$/i.test(rawMsg)) {
    rawMsg = 'Extra alignment tab has been changed to \\cr';
  } else if (/^Illegal unit of measure/i.test(rawMsg)) {
    rawMsg = 'Illegal unit of measure';
  } else if (/^Missing number,\s*treated as zero$/i.test(rawMsg)) {
    rawMsg = 'Missing number, treated as zero';
  } else if (/^LaTeX Error:\s*\\begin\{([^}]+)\}.*ended by\s*\\end\{([^}]+)\}/i.test(rawMsg)) {
    const m = rawMsg.match(/\\begin\{([^}]+)\}.*ended by\s*\\end\{([^}]+)\}/i);
    if (m) rawMsg = `\\begin{${m[1]}} ended with \\end{${m[2]}}`;
  } else if (/^LaTeX Error:\s*Environment\s+([^\s]+)\s+undefined/i.test(rawMsg)) {
    const m = rawMsg.match(/Environment\s+([^\s]+)\s+undefined/i);
    if (m) rawMsg = `Unknown environment '${m[1]}'`;
  } else if (/^LaTeX Error:\s*Missing \\begin\{document\}/i.test(rawMsg)) {
    rawMsg = 'Missing \\begin{document}';
  } else if (/^LaTeX Error:\s*Lonely \\item/i.test(rawMsg)) {
    rawMsg = 'Lonely \\item--perhaps a missing list environment';
  } else if (/^LaTeX Error:\s*Something's wrong--perhaps a missing \\item/i.test(rawMsg)) {
    rawMsg = "Something's wrong--perhaps a missing \\item";
  } else if (/^LaTeX Error:\s*(.+)$/i.test(rawMsg)) {
    rawMsg = rawMsg.replace(/^LaTeX Error:\s*/i, '').trim();
  } else if (/^Illegal pream-token \(([^)]+)\)/i.test(rawMsg)) {
    const m = rawMsg.match(/^Illegal pream-token \(([^)]+)\)/i);
    if (m) rawMsg = `Illegal pream-token (${m[1]})`;
  } else if (/^Erroneous nesting of equation structures/i.test(rawMsg)) {
    rawMsg = 'Erroneous nesting of equation structures';
  } else if (/^\{subarray\} can contain only one column/i.test(rawMsg)) {
    rawMsg = '{subarray} can contain only one column';
  } else if (contextLine && !rawMsg.includes(contextLine) && contextLine.length < 60 && !contextLine.startsWith('l.') && !contextLine.startsWith('(')) {
    rawMsg = `${rawMsg} (${contextLine})`;
  }

  const greekMsg = translateLatexErrorToGreek(rawMsg);
  const err = new Error(greekMsg);
  err.rawMessage = rawMsg;
  err.greekMessage = greekMsg;
  const isEofBraceMsg = /Missing close brace|Extra open brace|Display math should end with \$\$/i.test(rawMsg);
  if (!isEofBraceMsg && lineCtxClean && src) {
    const ctxIdx = src.indexOf(lineCtxClean);
    if (ctxIdx !== -1 && lineCtxClean.length >= 2) {
      const trimmedEnd = lineCtxClean.trimEnd();
      if (tokenHint && trimmedEnd.endsWith(tokenHint)) {
        err.position = ctxIdx + trimmedEnd.length - tokenHint.length;
      } else if (/[\^_&\}']$/.test(trimmedEnd)) {
        err.position = ctxIdx + trimmedEnd.length - 1;
      } else {
        let p = ctxIdx + lineCtxClean.length;
        while (p < src.length && (src[p] === ' ' || src[p] === '\t')) p++;
        err.position = p;
      }
    }
  }
  if (typeof err.position !== 'number') {
    const located = locateLatexErrorOffset({ message: rawMsg, rawMessage: rawMsg }, src);
    if (located !== null) err.position = located;
  }
  if (typeof err.position !== 'number' && tokenHint && src) {
    const idx = src.indexOf(tokenHint);
    if (idx !== -1) err.position = idx;
  }
  if (typeof err.position !== 'number') {
    const pos = extractLatexErrorPosition({ message: rawMsg, rawMessage: rawMsg }, src);
    if (typeof pos === 'number' && !Number.isNaN(pos)) {
      err.position = pos;
    }
  }
  err.busytexLog = log;
  return err;
}

export function parseMgBoxMetrics(logText) {
  const m = String(logText || '').match(/MGBOX:([0-9.-]+)pt:([0-9.-]+)pt:([0-9.-]+)pt/);
  if (!m) return null;
  const wdPt = parseFloat(m[1]);
  const htPt = parseFloat(m[2]);
  const dpPt = parseFloat(m[3]);
  if (!Number.isFinite(wdPt) || !Number.isFinite(htPt) || !Number.isFinite(dpPt)) return null;
  return { wdPt, htPt, dpPt };
}

export function hasUnbalancedOrIncompleteTex(rawTex) {
  const s = String(rawTex ?? '').trim();
  if (!s) return false;

  let tailSlashes = 0;
  for (let k = s.length - 1; k >= 0 && s[k] === '\\'; k--) tailSlashes++;
  if (tailSlashes % 2 === 1) return true;

  let braceDepth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '{') braceDepth++;
    else if (ch === '}') {
      braceDepth--;
      if (braceDepth < 0) return true;
    }
  }
  if (braceDepth !== 0) return true;

  const envStack = [];
  const envRe = /\\(begin|end)\s*\{([^{}]+)\}/g;
  let m;
  while ((m = envRe.exec(s)) !== null) {
    let slashCount = 0;
    for (let k = m.index - 1; k >= 0 && s[k] === '\\'; k--) slashCount++;
    if (slashCount % 2 === 1) continue;
    const name = m[2].trim();
    if (m[1] === 'begin') {
      envStack.push(name);
    } else if (envStack.length === 0 || envStack[envStack.length - 1] !== name) {
      return true;
    } else {
      envStack.pop();
    }
  }
  return envStack.length > 0;
}

export function canKeepStaleBusyTexPreview(prevSrc, nextSrc) {
  const a = String(prevSrc ?? '').trim();
  const b = String(nextSrc ?? '').trim();
  if (!a || !b) return false;
  if (a === b) return true;

  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);

  let prefix = 0;
  while (prefix < minLen && a.charCodeAt(prefix) === b.charCodeAt(prefix)) {
    prefix++;
  }
  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    a.charCodeAt(a.length - 1 - suffix) === b.charCodeAt(b.length - 1 - suffix)
  ) {
    suffix++;
  }

  const common = prefix + suffix;
  if (minLen > 1 && common < 2) return false;
  if (common < Math.max(1, Math.ceil(minLen * 0.5))) return false;
  if (common < Math.ceil(a.length * 0.35)) return false;
  if ((maxLen - common) > Math.max(60, Math.round(a.length * 1.5))) return false;

  return true;
}
