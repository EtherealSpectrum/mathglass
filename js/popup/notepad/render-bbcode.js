import { escHtml } from './state.js';

export const POS_MARK_RE = /\uFFF0POS:(\d+)\uFFF1/g;
export const CARET_MARK = '\uFFF2CARET\uFFF3';
export const CARET_MARK_RE = /\uFFF2CARET\uFFF3/g;
export const SEL_START_MARK = '\uFFF4SEL_S\uFFF5';
export const SEL_END_MARK = '\uFFF4SEL_E\uFFF5';
export const SEL_MARK_RE = /\uFFF4SEL_[SE]\uFFF5/g;

const BBCODE_SPAN_RE = /\[(?:\/?(?:b|i|u|s|quote|code|list|img|url|size|color|center|ggb|hide|table|tr|th|td)|\*)(?:=[^\]]*)?\]/gi;

export function stripPosMarkers(str) {
  return String(str).replace(POS_MARK_RE, '').replace(CARET_MARK_RE, '').replace(SEL_MARK_RE, '');
}

function safePlainCaretOffset(rawText, localPos) {
  let pos = Math.max(0, Math.min(rawText.length, localPos));
  BBCODE_SPAN_RE.lastIndex = 0;
  let m;
  while ((m = BBCODE_SPAN_RE.exec(rawText)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (pos > start && pos < end) {
      pos = m[0].startsWith('[/') ? start : end;
      break;
    }
  }
  if (pos > 0 && pos < rawText.length && rawText[pos - 1] === '\\' && rawText[pos] === '$') pos++;
  return pos;
}

/**
 * Injects invisible cursor, selection, and position markers into plain phpBB text segments.
 * @param {string} rawText
 * @param {number} baseOffset
 * @param {number | null} [localCaretOffset]
 * @param {{ start: number, end: number } | null} [localSel]
 * @returns {string}
 */
export function annotateTextOffsets(rawText, baseOffset, localCaretOffset = null, localSel = null) {
  const safeCaret = typeof localCaretOffset === 'number' ? safePlainCaretOffset(rawText, localCaretOffset) : null;
  let safeSelStart = null;
  let safeSelEnd = null;
  if (localSel && localSel.end > localSel.start) {
    const ss = safePlainCaretOffset(rawText, localSel.start);
    const se = safePlainCaretOffset(rawText, localSel.end);
    if (se > ss) { safeSelStart = ss; safeSelEnd = se; }
  }
  const markBefore = new Set([0]);
  for (let i = 0; i < rawText.length; i++) {
    if (rawText[i] === '\n') markBefore.add(i + 1);
    else if (rawText[i] === '\\' && rawText[i + 1] === '$') markBefore.add(i + 2);
  }
  BBCODE_SPAN_RE.lastIndex = 0;
  let m;
  while ((m = BBCODE_SPAN_RE.exec(rawText)) !== null) markBefore.add(m.index + m[0].length);

  let out = '';
  for (let i = 0; i <= rawText.length; i++) {
    if (safeSelEnd === i) out += SEL_END_MARK;
    if (markBefore.has(i)) out += `\uFFF0POS:${baseOffset + i}\uFFF1`;
    if (safeCaret === i) out += CARET_MARK;
    if (safeSelStart === i) out += SEL_START_MARK;
    if (i < rawText.length) out += rawText[i];
  }
  return out;
}

function safeColorValue(raw) {
  const clean = stripPosMarkers(raw).trim();
  return /^(?:#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i.test(clean) ? clean : '';
}

/**
 * Validates and normalizes `[img]` sources across HTTP(S), `data:image/*;base64`, `blob:`,
 * `file://`, `capacitor://`, Windows drive paths (`C:\...`), and relative/root-relative paths,
 * rejecting scripts and HTML attribute injection vectors.
 *
 * @param {string} rawSrc
 * @returns {string}
 */
export function resolveSafeImageSrc(rawSrc) {
  let clean = stripPosMarkers(rawSrc).trim();
  if (!clean) return '';
  if (/[<>"'`\r\n\t\x00-\x1f\x7f]/.test(clean)) return '';
  if (/&(?:lt|gt|quot|#39|#x27|#);?/i.test(clean)) return '';
  clean = clean.replace(/&amp;/gi, '&');

  if (clean.startsWith('//')) clean = 'https:' + clean;

  if (/^[A-Za-z]:[\\/]/.test(clean)) {
    return `file:///${clean.replace(/\\/g, '/').replace(/ /g, '%20')}`;
  }

  if (/^data:/i.test(clean)) {
    return /^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(clean) ? clean : '';
  }

  if (/^blob:/i.test(clean)) {
    return /^blob:(?:(?:https?|file|capacitor|chrome-extension|moz-extension):\/\/|null\/)?[^\s<>"']+$/i.test(clean) ? clean : '';
  }

  if (/^file:\/\//i.test(clean)) {
    const fileUrl = clean.replace(/ /g, '%20');
    if (typeof window !== 'undefined') {
      if (typeof window.Capacitor?.convertFileSrc === 'function') {
        try { return window.Capacitor.convertFileSrc(fileUrl); } catch { }
      }
      if (window.MathGlassAndroid && typeof location !== 'undefined' && location.protocol === 'https:') {
        return `https://localhost/_capacitor_file_${fileUrl.replace(/^file:\/\//i, '')}`;
      }
    }
    return fileUrl;
  }

  if (/^(?:https?|capacitor|app):\/\//i.test(clean)) {
    return clean.replace(/ /g, '%20');
  }

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(clean)) return '';

  return clean.replace(/\\/g, '/').replace(/ /g, '%20');
}

function replaceNestedTag(html, openRe, renderFn) {
  let out = html;
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    out = out.replace(openRe, (...args) => { changed = true; return renderFn(...args); });
    if (!changed) break;
  }
  return out;
}

/**
 * Converts phpBB formatting tags (`[b]`, `[size]`, `[color]`, `[url]`, `[img]`, `[quote]`, `[hide]`, `[table]`, `[list]`)
 * into sanitized HTML fragments with slot placeholders preserved.
 *
 * @param {string} combined
 * @param {string[]} slots
 * @param {{ trackCursor: boolean, hasSelection: boolean, caretOffset: number | null }} opts
 * @returns {string}
 */
export function applyBbcodeTags(combined, slots, { trackCursor, hasSelection, caretOffset }) {
  let html = replaceNestedTag(combined, /\[b\]((?:(?!\[b\])[\s\S])*?)\[\/b\]/gi, (_, inner) => `<strong>${inner}</strong>`);
  html = html.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>');
  html = html.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>');
  html = html.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, '<u>$1</u>');
  html = html.replace(/\[s\]([\s\S]*?)\[\/s\]/gi, '<s>$1</s>');
  html = html.replace(/\[center\]([\s\S]*?)\[\/center\]/gi, (_, inner) => `<div class="phpbb-center" style="text-align:center;">${inner.trim()}</div>`);

  for (let pass = 0; pass < 4; pass++) {
    html = html.replace(/\[size=(\d{2,3})\]([\s\S]*?)\[\/size\]/gi, (_, sz, inner) => {
      const pct = Math.max(60, Math.min(250, parseInt(sz, 10) || 100));
      return `<span style="font-size:${pct}%;line-height:1.35;">${inner}</span>`;
    });
    html = html.replace(/\[color=([^\]]+)\]([\s\S]*?)\[\/color\]/gi, (_, col, inner) => {
      const safe = safeColorValue(col);
      return safe ? `<span style="color:${safe};">${inner}</span>` : inner;
    });
  }

  html = html.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, (full, href, label) => {
    const cleanHref = stripPosMarkers(href).trim();
    return /^(?:https?:\/\/|mailto:)[^\s<>"']+$/i.test(cleanHref) ? `<a href="${cleanHref}" target="_blank" rel="noopener noreferrer">${label}</a>` : full;
  });
  html = html.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (full, href) => {
    const cleanHref = stripPosMarkers(href).trim();
    if (!/^(?:https?:\/\/|mailto:)[^\s<>"']+$/i.test(cleanHref)) return full;
    return `${href.includes(SEL_START_MARK) ? SEL_START_MARK : ''}<a href="${cleanHref}" target="_blank" rel="noopener noreferrer">${cleanHref}</a>${href.includes(SEL_END_MARK) ? SEL_END_MARK : ''}${href.includes(CARET_MARK) ? CARET_MARK : ''}`;
  });
  html = html.replace(/\[img(?:=([^\]]*))?\]((?:(?!\[\/?img\b)[\s\S])*?)\[\/img\]/gi, (full, sizeAttr, src) => {
    const cleanSrc = resolveSafeImageSrc(src);
    if (!cleanSrc) return full;
    const cleanSize = sizeAttr ? stripPosMarkers(sizeAttr).trim() : '';
    const dimMatch = cleanSize.match(/^(\d{1,4})x(\d{1,4})$/i);
    const sizeStyle = dimMatch
      ? ` style="width:${dimMatch[1]}px;height:${dimMatch[2]}px;max-width:100%;object-fit:contain;"`
      : (/^\d{1,4}$/.test(cleanSize) ? ` style="width:${cleanSize}px;max-width:100%;height:auto;"` : '');
    return `${src.includes(SEL_START_MARK) ? SEL_START_MARK : ''}<img src="${escHtml(cleanSrc)}" alt="Εικόνα phpBB" referrerpolicy="no-referrer" decoding="async"${sizeStyle}>${src.includes(SEL_END_MARK) ? SEL_END_MARK : ''}${src.includes(CARET_MARK) ? CARET_MARK : ''}`;
  });
  html = html.replace(/\[ggb\]([\s\S]*?)\[\/ggb\]/gi, (_, id) => {
    const hadCaret = CARET_MARK_RE.test(id);
    CARET_MARK_RE.lastIndex = 0;
    return `${id.includes(SEL_START_MARK) ? SEL_START_MARK : ''}<div class="phpbb-ggb">📐 GeoGebra: <b>${escHtml(stripPosMarkers(id).trim())}</b></div>${id.includes(SEL_END_MARK) ? SEL_END_MARK : ''}${hadCaret ? CARET_MARK : ''}`;
  });

  const renderHide = (_m, q1, q2, inner) => `<details class="phpbb-hide"><summary>${stripPosMarkers(q1 || q2 || 'Κρυφό περιεχόμενο (κλικ)')}</summary><div class="phpbb-hide-body">${inner.trim()}</div></details>`;
  html = replaceNestedTag(html, /\[hide(?:=&quot;([^&]*)&quot;|=([^\]]*))?\]((?:(?!\[hide(?:\b|=|\]))[\s\S])*?)\[\/hide\]/gi, renderHide);
  html = html.replace(/\[hide(?:=&quot;([^&]*)&quot;|=([^\]]*))?\]([\s\S]*?)\[\/hide\]/gi, renderHide);

  const renderQuote = (_m, q1, q2, inner) => {
    const author = stripPosMarkers(q1 || q2 || '');
    return `<blockquote class="phpbb-quote">${author ? `<div style="font-size:0.85em;font-weight:700;margin-bottom:3px;">${author} έγραψε:</div>` : ''}${inner.trim()}</blockquote>`;
  };
  html = replaceNestedTag(html, /\[quote(?:=&quot;([^&]*)&quot;|=([^\]]*))?\]((?:(?!\[quote(?:\b|=|\]))[\s\S])*?)\[\/quote\]/gi, renderQuote);
  html = html.replace(/\[quote(?:=&quot;([^&]*)&quot;|=([^\]]*))?\]([\s\S]*?)\[\/quote\]/gi, renderQuote);

  html = html.replace(/\[table\]([\s\S]*?)\[\/table\]/gi, (_, inner) => {
    let clean = inner.replace(/\[tr\]/gi, '<tr>').replace(/\[\/tr\]/gi, '</tr>')
      .replace(/\[th\]/gi, '<th>').replace(/\[\/th\]/gi, '</th>')
      .replace(/\[td\]/gi, '<td>').replace(/\[\/td\]/gi, '</td>');
    let leadSel = '';
    clean = clean.replace(/^(?:\uFFF0POS:\d+\uFFF1|\uFFF2CARET\uFFF3|\uFFF4SEL_[SE]\uFFF5|\s)+(?=<tr)/i, m => {
      const selMarks = m.match(SEL_MARK_RE); if (selMarks) leadSel += selMarks.join(''); return '';
    });
    clean = clean.replace(/(<\/?(?:tr|table)[^>]*>)(\s*(?:\uFFF0POS:\d+\uFFF1|\uFFF2CARET\uFFF3|\uFFF4SEL_[SE]\uFFF5|\s)+)(?=<\/?(?:tr|th|td|table))/gi, (_m, tag, between) => {
      const selMarks = between.match(SEL_MARK_RE); return tag + (selMarks ? selMarks.join('') : '');
    });
    clean = clean.replace(/(<\/tr>)((?:\uFFF4SEL_[SE]\uFFF5)+)(<tr>)/gi, '$1$3$2').replace(/(<tr>)((?:\uFFF4SEL_[SE]\uFFF5)+)(<(?:td|th)>)/gi, '$1$3$2');
    let trailSel = '';
    clean = clean.replace(/(<\/tr>)((?:\uFFF4SEL_[SE]\uFFF5)+)$/i, (_m, tag, marks) => { trailSel = marks; return tag; });
    return `${leadSel}<table class="phpbb-table">${clean}</table>${trailSel}`;
  });

  html = html.replace(/\[list(=1|=a|=i)?\]([\s\S]*?)\[\/list\]/gi, (_, listType, inner) => {
    const tag = listType ? 'ol' : 'ul';
    const typeAttr = listType === '=a' ? ' type="a"' : listType === '=i' ? ' type="i"' : '';
    const chunks = inner.split(/\[\*\]/i);
    let itemsHtml = ''; let leadSel = ''; let trailSel = '';
    if (chunks.length > 1) {
      const preMarks = chunks[0].match(SEL_MARK_RE); if (preMarks) leadSel = preMarks.join('');
      const valid = [];
      for (const rawC of chunks.slice(1)) {
        const c = rawC.trim();
        if (stripPosMarkers(c).length > 0 || c.includes('\uFFF0POS:') || c.includes(CARET_MARK)) valid.push(c);
        else { const stray = c.match(SEL_MARK_RE); if (stray) trailSel += stray.join(''); }
      }
      itemsHtml = valid.map(p => `<li>${p}</li>`).join('');
    } else itemsHtml = `<li>${inner.trim()}</li>`;
    return `${leadSel}<${tag}${typeAttr}>${itemsHtml}</${tag}>${trailSel}`;
  });

  html = html.replace(/@@NP_SLOT_(\d+)@@/g, (_, idx) => slots[Number(idx)] || '');
  html = html.replace(/\r?\n(?=(?:\uFFF0POS:\d+\uFFF1|\uFFF2CARET\uFFF3|\uFFF4SEL_[SE]\uFFF5)*<(?:div class="(?:np-math-display|phpbb-ggb|phpbb-center)"|blockquote\b|pre class="phpbb-code"|details class="phpbb-hide"|ul\b|ol\b|table class="phpbb-table"))/g, '');
  html = html.replace(/(<\/(?:div|blockquote|pre|details|ul|ol|table)>(?:\uFFF0POS:\d+\uFFF1|\uFFF2CARET\uFFF3|\uFFF4SEL_[SE]\uFFF5)*)(?:\r?\n)/g, '$1');

  if (trackCursor) {
    html = html.replace(POS_MARK_RE, '<span class="np-pos" data-pos="$1" aria-hidden="true"></span>');
    html = html.replace(CARET_MARK_RE, !hasSelection && typeof caretOffset === 'number' ? '<span class="mg-np-text-caret" aria-hidden="true"></span>' : '');
  } else {
    html = html.replace(POS_MARK_RE, '').replace(CARET_MARK_RE, '');
  }
  return hasSelection
    ? html.replace(/\uFFF4SEL_S\uFFF5/g, '<span class="np-sel-start" aria-hidden="true"></span>').replace(/\uFFF4SEL_E\uFFF5/g, '<span class="np-sel-end" aria-hidden="true"></span>')
    : html.replace(SEL_MARK_RE, '');
}
