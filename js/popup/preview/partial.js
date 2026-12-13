// Partial render — δείχνει το έγκυρο κομμάτι + error tail (κόκκινο κείμενο).
//
// Χρησιμοποιείται όταν το πλήρες LaTeX έχει σφάλμα:
//   1. Δοκιμάζει το αυτούσιο
//   2. Δοκιμάζει balanced candidate (με ghost tokens)
//   3. Κάνει δυαδική αναζήτηση για το μεγαλύτερο έγκυρο prefix
//   4. Δείχνει το υπόλοιπο ως .katex-error-tail
import { renderToString as renderMathToString } from '../../core/math-engine.js';
import { injectLatexCaret } from './caret.js';
import { buildBalancedCandidate } from './balanced.js';

function isRenderedValid(html) {
  return Boolean(
    html &&
    (html.includes('<mjx-container') || html.includes('class="katex"')) &&
    !html.includes('data-mml-node="merror"') &&
    !html.includes('<mjx-merror')
  );
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderPartialLatexHtml(src, err, alignLeft, displayMode = true, isLightOverride = null, cursorOffset = null, engineOverride = null) {
  const leadLen = src.length - src.trimStart().length;
  const trimmed = src.trim();
  if (!trimmed) return '';
  const engOpt = engineOverride ? { engine: engineOverride } : {};
  const isLight = isLightOverride !== null
    ? Boolean(isLightOverride)
    : document.documentElement.getAttribute('data-theme') === 'light';
  const errorColor = isLight ? '#dc2626' : '#f28b82';

  const localCursor = typeof cursorOffset === 'number'
    ? clamp(cursorOffset - leadLen, 0, trimmed.length)
    : null;

  const tryVariants = localCursor !== null
    ? [injectLatexCaret(trimmed, localCursor, { errorColor }), trimmed]
    : [trimmed];

  for (const variant of tryVariants) {
    try {
      const nonThrowingHtml = renderMathToString(variant, {
        ...engOpt,
        throwOnError: true,
        displayMode,
        fleqn: alignLeft,
        errorColor,
      });
      if (isRenderedValid(nonThrowingHtml)) {
        return nonThrowingHtml;
      }
    } catch {
      // Συνέχεια με αυτόματη εξισορρόπηση αγκυλών/περιβαλλόντων
    }

    const ghost = `{\\color{${errorColor}}{\\square}}`;
    let candidate = buildBalancedCandidate(variant, errorColor);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const html = renderMathToString(candidate, {
          ...engOpt,
          throwOnError: true,
          displayMode,
          fleqn: alignLeft,
          errorColor,
        });
        if (isRenderedValid(html)) {
          return html;
        }
      } catch (balErr) {
        const msg = String(balErr?.rawMessage || balErr?.message || '');
        if (/Expected group|got 'EOF'|Expected '\{'|Missing|argument|Αναμενόταν ομάδα|τέλος εξίσωσης|Λείπει|όρισμα/i.test(msg)) {
          candidate += ghost;
          continue;
        }
        break;
      }
    }
  }

  // Γρήγορη δυαδική αναζήτηση O(log N) πάνω στο καθαρό trimmed
  const errPos = (err && typeof err === 'object' && typeof err.position === 'number' && err.position > 0)
    ? clamp(err.position, 0, trimmed.length)
    : trimmed.length;

  const tryRender = str => {
    if (!str.trim()) return null;
    try {
      return renderMathToString(str, { ...engOpt, throwOnError: true, displayMode, fleqn: alignLeft });
    } catch {
      return null;
    }
  };

  let lo = 1;
  let hi = Math.max(1, errPos);
  let bestPos = 0;
  let bestHtml = null;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const html = tryRender(trimmed.slice(0, mid));
    if (html) {
      bestPos = mid;
      bestHtml = html;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (bestPos < errPos) {
    for (let p = Math.min(errPos, bestPos + 6); p > bestPos; p--) {
      const html = tryRender(trimmed.slice(0, p));
      if (html) {
        bestPos = p;
        bestHtml = html;
        break;
      }
    }
  }

  const tailCaretHtml = '<span class="mg-katex-caret mg-tail-caret" aria-hidden="true"></span>';
  const formatTail = (text, cursorInTail) => {
    if (typeof cursorInTail !== 'number') return escapeHtml(text);
    const off = clamp(cursorInTail, 0, text.length);
    return escapeHtml(text.slice(0, off)) + tailCaretHtml + escapeHtml(text.slice(off));
  };

  if (bestHtml && bestPos > 0) {
    let validHtml = bestHtml;
    if (localCursor !== null && localCursor <= bestPos) {
      try {
        const prefixWithCaret = injectLatexCaret(trimmed.slice(0, bestPos), localCursor, { errorColor });
        const rendered = renderMathToString(prefixWithCaret, { ...engOpt, throwOnError: false, displayMode, fleqn: alignLeft, errorColor });
        if (isRenderedValid(rendered)) validHtml = rendered;
      } catch { }
    }
    const tail = trimmed.slice(bestPos);
    if (!tail) return validHtml;
    const tailCursor = (localCursor !== null && localCursor > bestPos) ? (localCursor - bestPos) : null;
    return `<div class="katex-partial-combo${alignLeft ? ' is-align-left' : ''}"><span class="katex-partial-valid">${validHtml}</span><span class="katex-error-tail">${formatTail(tail, tailCursor)}</span></div>`;
  }

  return `<span class="katex-error-tail is-solo">${formatTail(trimmed, localCursor)}</span>`;
}