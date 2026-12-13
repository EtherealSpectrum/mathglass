import { KEYS } from '../core/constants.js';
import { $, on } from '../core/dom.js';
import { get, set, mirrorGet } from '../core/storage.js';
import { tokenizeHybridLatex } from './notepad/index.js';

let syntaxEnabled = true;
const editors = [];

function escAttr(str) {
  return String(str)
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\t/g, '&#9;');
}

function tokSpan(cls, text) {
  if (!text) return '';
  const norm = String(text).replace(/\r\n?/g, '\n');
  const attrCls = cls ? `sh-tok ${cls}` : 'sh-tok';
  if (!norm.includes('\n')) {
    return `<span class="${attrCls}" data-t="${escAttr(norm)}"></span>`;
  }
  return norm.split('\n').map(part =>
    part ? `<span class="${attrCls}" data-t="${escAttr(part)}"></span>` : ''
  ).join('\n');
}

function tokenizeLatex(code) {
  const tokens = [];
  let i = 0;
  const n = code.length;
  const braceStack = [];
  const unmatched = new Set();

  for (let k = 0; k < n; k++) {
    if (code[k] === '\\') { k++; continue; }
    if (code[k] === '%') { while (k < n && code[k] !== '\n') k++; continue; }
    if (code[k] === '{') braceStack.push(k);
    else if (code[k] === '}') {
      if (braceStack.length === 0) unmatched.add(k);
      else braceStack.pop();
    }
  }
  for (const idx of braceStack) unmatched.add(idx);

  while (i < n) {
    const ch = code[i];
    if (ch === '%') {
      let end = i + 1;
      while (end < n && code[end] !== '\n') end++;
      tokens.push(tokSpan('sh-comment', code.slice(i, end)));
      i = end; continue;
    }
    if (ch === '\\') {
      if (code.startsWith('\\begin', i) || code.startsWith('\\end', i)) {
        const m = code.slice(i).match(/^\\(?:begin|end)\{[^}]*\}/);
        if (m) { tokens.push(tokSpan('sh-env', m[0])); i += m[0].length; continue; }
      }
      if (i + 1 < n && /[a-zA-Z@]+/.test(code[i + 1])) {
        let end = i + 2;
        while (end < n && /[a-zA-Z@]+/.test(code[end])) end++;
        tokens.push(tokSpan('sh-cmd', code.slice(i, end)));
        i = end; continue;
      }
      if (i + 1 < n) {
        const pair = code.slice(i, i + 2);
        tokens.push(tokSpan(pair === '\\\\' ? 'sh-op' : 'sh-cmd', pair));
        i += 2; continue;
      }
      tokens.push(tokSpan('sh-err', '\\')); i++; continue;
    }
    if (ch === '{' || ch === '}') { tokens.push(tokSpan(unmatched.has(i) ? 'sh-err' : 'sh-brace', ch)); i++; continue; }
    if (ch === '[' || ch === ']') { tokens.push(tokSpan('sh-bracket', ch)); i++; continue; }
    if (ch === '$') { tokens.push(tokSpan('sh-delim', '$')); i++; continue; }
    if ('&^_~'.includes(ch)) { tokens.push(tokSpan('sh-op', ch)); i++; continue; }
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < n && /[0-9.]/.test(code[end])) end++;
      tokens.push(tokSpan('sh-num', code.slice(i, end)));
      i = end; continue;
    }
    let end = i + 1;
    while (end < n && !'%\\{}[]$&^_~'.includes(code[end]) && !/[0-9]/.test(code[end])) end++;
    tokens.push(tokSpan('', code.slice(i, end)));
    i = end;
  }
  return tokens.join('');
}

const BBCODE_TAG_RE = /(\[(?:\/?(?:b|i|u|s|quote|code|list|img|url|size|color|center|ggb|hide|tex|latex|table|tr|th|td)|\*)(?:=[^\]]*)?\])/gi;

function highlightBbcodeText(text) {
  return text.split(BBCODE_TAG_RE).map((part, idx) => {
    if (!part) return '';
    if (idx % 2 === 1) return tokSpan('sh-bbtag', part);
    return part.split(/(\\\$)/g).map((seg, sIdx) => {
      if (!seg) return '';
      return sIdx % 2 === 1 ? tokSpan('sh-comment', seg) : tokSpan('', seg);
    }).join('');
  }).join('');
}

function syncScrollbarPadding(ta, pre, entry = null) {
  if (!ta || !pre) return;
  const key = `${ta.offsetWidth}:${ta.clientWidth}:${pre.offsetWidth}:${pre.clientWidth}:${ta.style.fontSize}`;
  if (entry && entry.sbKey === key) return;
  if (entry) entry.sbKey = key;
  const taCs = getComputedStyle(ta);
  const preCs = getComputedStyle(pre);
  const taBorderW = (parseFloat(taCs.borderLeftWidth) || 0) + (parseFloat(taCs.borderRightWidth) || 0);
  const preBorderW = (parseFloat(preCs.borderLeftWidth) || 0) + (parseFloat(preCs.borderRightWidth) || 0);
  const taSb = Math.max(0, ta.offsetWidth - ta.clientWidth - taBorderW);
  const preSb = Math.max(0, pre.offsetWidth - pre.clientWidth - preBorderW);
  const deltaSb = taSb - preSb;
  const basePr = parseFloat(taCs.paddingRight) || 0;
  pre.style.paddingRight = deltaSb !== 0 ? `${Math.max(0, basePr + deltaSb)}px` : '';
}

function renderHighlight(ta, pre, mode, entry = null) {
  if (!ta || !pre) return;
  if (!syntaxEnabled) {
    if (!entry || entry.lastHtml !== '') {
      pre.innerHTML = '';
      if (entry) entry.lastHtml = '';
    }
    return;
  }
  const val = (ta.value || '').replace(/\r\n?/g, '\n');
  let html = '';
  if (mode === 'latex') {
    html = tokenizeLatex(val);
  } else {
    html = tokenizeHybridLatex(val).map(seg => {
      if (seg.type === 'text') return highlightBbcodeText(seg.content);
      if (seg.type === 'code') {
        const raw = seg.raw || `[code]${seg.content}[/code]`;
        const openTag = raw.slice(0, 6);
        const closeTag = raw.slice(-7);
        return tokSpan('sh-bbtag', openTag) + tokSpan('', seg.content) + tokSpan('sh-bbtag', closeTag);
      }
      return `<span class="sh-math-bg">${tokSpan('sh-delim', seg.openDelim || '$')}${tokenizeLatex(seg.content)}${tokSpan('sh-delim', seg.closeDelim || '$')}</span>`;
    }).join('');
  }
  if (html.startsWith('\n')) html = '<span class="sh-tok" data-t=""></span>' + html;
  const fullHtml = html + (val.endsWith('\n') ? ' ' : '');
  if (!entry || entry.lastHtml !== fullHtml) {
    pre.innerHTML = fullHtml;
    if (entry) entry.lastHtml = fullHtml;
  }
  syncScrollbarPadding(ta, pre, entry);
  pre.scrollTop = ta.scrollTop;
  pre.scrollLeft = ta.scrollLeft;
}

function attachEditor(taId, preId, mode, sig) {
  const ta = $(taId), pre = $(preId);
  if (!ta || !pre) return;
  pre.style.fontSize = ta.style.fontSize || '';
  const entry = { ta, pre, mode, lastHtml: null, sbKey: '' };
  editors.push(entry);
  on(ta, 'input', () => renderHighlight(ta, pre, mode, entry), false, sig);
  on(ta, 'scroll', () => { pre.scrollTop = ta.scrollTop; pre.scrollLeft = ta.scrollLeft; }, { passive: true }, sig);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      entry.sbKey = '';
      syncScrollbarPadding(ta, pre, entry);
      pre.scrollTop = ta.scrollTop;
      pre.scrollLeft = ta.scrollLeft;
    });
    ro.observe(ta);
    sig.addEventListener('abort', () => ro.disconnect(), { once: true });
  }
  renderHighlight(ta, pre, mode, entry);
}

export function refreshAll() {
  document.documentElement.setAttribute('data-syntax', syntaxEnabled ? 'true' : 'false');
  const btn = $('#syntax-highlight-toggle');
  if (btn) {
    btn.classList.toggle('active', syntaxEnabled);
    btn.setAttribute('aria-pressed', String(syntaxEnabled));
    btn.textContent = syntaxEnabled ? 'Χρωματισμός Σύνταξης: ΕΝΕΡΓΟΣ' : 'Χρωματισμός Σύνταξης: ΑΝΕΝΕΡΓΟΣ';
  }
  for (const ed of editors) {
    ed.sbKey = '';
    renderHighlight(ed.ta, ed.pre, ed.mode, ed);
  }
}

export function syncFontFromTextarea(taId) {
  const entry = editors.find(e => e.ta.id === taId);
  if (!entry) return;
  entry.pre.style.fontSize = entry.ta.style.fontSize || '';
  entry.sbKey = '';
  refreshAll();
}

export function isSyntaxHighlightEnabled() {
  return syntaxEnabled;
}

export function setSyntaxHighlightEnabled(enabled, shouldPersist = true) {
  syntaxEnabled = enabled !== false;
  if (shouldPersist) set(KEYS.syntaxHighlight, syntaxEnabled);
  refreshAll();
}

export function init(ac) {
  const sig = ac.signal;
  const cached = mirrorGet(KEYS.syntaxHighlight, 'bool');
  if (typeof cached === 'boolean') syntaxEnabled = cached;
  attachEditor('#latex-input', '#latex-highlight', 'latex', sig);
  attachEditor('#notepad-input', '#notepad-highlight', 'hybrid', sig);
  refreshAll();
  if (typeof window !== 'undefined') {
    window.__getSyntaxHighlightEnabled = isSyntaxHighlightEnabled;
    window.__setSyntaxHighlightEnabled = setSyntaxHighlightEnabled;
  }
  get([KEYS.syntaxHighlight]).then(r => {
    if (typeof r[KEYS.syntaxHighlight] === 'boolean') { syntaxEnabled = r[KEYS.syntaxHighlight]; refreshAll(); }
  });
  const btn = $('#syntax-highlight-toggle');
  if (btn) on(btn, 'click', () => { setSyntaxHighlightEnabled(!syntaxEnabled, true); }, false, sig);
}
