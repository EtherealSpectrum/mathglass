import { DEFAULTS } from '../core/constants.js';
import { $, on } from '../core/dom.js';

const DEFAULT_FORUM_URL = DEFAULTS.forumLastUrl || 'https://www.mathematica.gr/forum/';

let overlayEl = null;
let cardEl = null;
let dragBtnEl = null;
let copyBtnEl = null;
let codeInputEl = null;
let statusNoteEl = null;
let forumLinkEl = null;
let webOpen = false;
let statusTimer = null;

export function normalizeWebUrl(rawUrl, fallback = 'about:blank') {
  const s = String(rawUrl || '').trim();
  if (!s) return fallback;
  if (s.toLowerCase() === 'about:blank') return 'about:blank';
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
    const parsed = new URL(withProto);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch { }
  return fallback;
}

export function isTargetForumOverrideUrl(rawUrl) {
  try {
    const u = new URL(rawUrl, 'https://www.mathematica.gr');
    if (u.protocol !== 'https:' || u.hostname !== 'www.mathematica.gr') return false;
    if (u.pathname === '/forum/' && u.search === '') return true;
    if (u.pathname === '/forum/viewtopic.php') {
      return ['p', 't', 'f'].some(
        k => u.searchParams.has(k) && String(u.searchParams.get(k) || '').trim().length > 0
      );
    }
    if (u.pathname === '/forum/posting.php') {
      return u.searchParams.has('mode') && String(u.searchParams.get('mode') || '').trim().length > 0;
    }
    return false;
  } catch {
    return false;
  }
}

export function isTargetForumReplyUrl(rawUrl) {
  try {
    const u = new URL(rawUrl, 'https://www.mathematica.gr');
    return (
      u.protocol === 'https:' &&
      u.hostname === 'www.mathematica.gr' &&
      u.pathname === '/forum/posting.php' &&
      u.searchParams.has('mode') &&
      String(u.searchParams.get('mode') || '').trim().length > 0
    );
  } catch {
    return false;
  }
}

export function buildBookmarkletHref() {
  const origin = (typeof location !== 'undefined' && location.origin) ? location.origin : '';
  const loaderUrl = JSON.stringify(`${origin}/api/bookmarklet.js`);
  return `javascript:(()=>{if(window.__mgBmBoot)return window.__mgBmBoot();var d=document,s=d.createElement('script');s.src=${loaderUrl};s.onerror=function(){var b=d.getElementById('mg-bm-err');if(b)b.remove();b=d.createElement('div');b.id='mg-bm-err';b.style.cssText='position:fixed;bottom:16px;right:16px;z-index:2147483647;max-width:360px;padding:12px 16px;border-radius:12px;background:#1f222a;color:#fff;border:1px solid #8b7bff;font:13px/1.45 system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45)';b.textContent='MathGlass: Αδυναμία φόρτωσης. Χρησιμοποιήστε τη δημοσιευμένη διεύθυνση (Shared URL) της εφαρμογής.';setTimeout(function(){b.remove()},7500);(d.body||d.documentElement).appendChild(b);};(d.head||d.documentElement).appendChild(s);})();`;
}

async function copyTextSafe(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }
}

function showStatusMessage(msg, isOk = false) {
  if (!statusNoteEl) return;
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  statusNoteEl.textContent = msg;
  statusNoteEl.classList.toggle('is-ok', Boolean(isOk));
  statusNoteEl.classList.toggle('is-visible', Boolean(msg));
  if (msg) {
    statusTimer = setTimeout(() => {
      if (statusNoteEl) {
        statusNoteEl.textContent = '';
        statusNoteEl.classList.remove('is-visible', 'is-ok');
      }
      statusTimer = null;
    }, 4500);
  }
}

function refreshBookmarkletPayload(targetUrl = '') {
  const code = buildBookmarkletHref();
  if (dragBtnEl) {
    dragBtnEl.setAttribute('href', code);
    dragBtnEl.setAttribute('title', 'Σ MathGlass στο Φόρουμ');
    dragBtnEl.textContent = 'Σ MathGlass στο Φόρουμ';
  }
  if (codeInputEl) codeInputEl.value = code;
  if (forumLinkEl) {
    const cleanDest = normalizeWebUrl(targetUrl, DEFAULT_FORUM_URL);
    forumLinkEl.setAttribute('href', cleanDest === 'about:blank' ? DEFAULT_FORUM_URL : cleanDest);
  }
}

function ensureMounted() {
  if (overlayEl && document.body.contains(overlayEl)) return;

  overlayEl = document.createElement('section');
  overlayEl.id = 'mg-web-browser';
  overlayEl.className = 'mg-bm-backdrop';
  overlayEl.setAttribute('role', 'dialog');
  overlayEl.setAttribute('aria-modal', 'true');
  overlayEl.setAttribute('aria-labelledby', 'mg-bm-modal-title');
  overlayEl.setAttribute('aria-hidden', 'true');

  overlayEl.innerHTML = `
    <div class="mg-bm-card" id="mg-bm-modal">
      <div class="mg-bm-header">
        <div class="mg-bm-title-wrap">
          <span class="mg-bm-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </span>
          <div>
            <h3 id="mg-bm-modal-title">Μαγικός Σελιδοδείκτης — mathematica.gr</h3>
            <p class="mg-bm-subtitle">Χρησιμοποιήστε το MathGlass απευθείας μέσα στο φόρουμ με 1 κλικ</p>
          </div>
        </div>
        <button type="button" class="mg-bm-close" id="mg-bm-close-btn" title="Κλείσιμο (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>

      <div class="mg-bm-features" aria-label="Δυνατότητες σελιδοδείκτη">
        <span class="mg-bm-feature">Αιωρούμενο MathGlass</span>
        <span class="mg-bm-feature">Διαφάνεια &amp; Blur τζαμαρίας</span>
        <span class="mg-bm-feature">Απόδοση LaTeX &amp; Πάνελ Απάντησης</span>
      </div>

      <div class="mg-bm-box">
        <a href="#" id="mg-bm-drag-btn" class="mg-bm-drag-pill" draggable="true" title="Σ MathGlass στο Φόρουμ">Σ MathGlass στο Φόρουμ</a>
        <button type="button" class="mg-bm-copy-btn" id="mg-bm-copy-btn">Αντιγραφή σελιδοδείκτη</button>
      </div>

      <div class="mg-bm-status" id="mg-bm-status-note" aria-live="polite"></div>

      <ol class="mg-bm-steps">
        <li>
          <strong>Αποθηκεύστε τον στη Γραμμή Σελιδοδεικτών:</strong>
          <span>Σύρετε το κουμπί <strong>«Σ MathGlass στο Φόρουμ»</strong> στη γραμμή σελιδοδεικτών σας (<code>Ctrl+Shift+B</code> για εμφάνιση).</span>
        </li>
        <li>
          <strong>Ενεργοποιήστε τον μέσα στο φόρουμ:</strong>
          <span>Ανοίξτε το <strong>mathematica.gr</strong> και πατήστε τον σελιδοδείκτη μία φορά. Από εκεί και πέρα παραμένει ενεργός σε κάθε σελίδα και απάντηση.</span>
        </li>
      </ol>

      <details class="mg-bm-manual">
        <summary>Εναλλακτική προσθήκη με Αντιγραφή / Επικόλληση (Ctrl+D)</summary>
        <div class="mg-bm-manual-body">
          <p>Πατήστε <strong>Αντιγραφή σελιδοδείκτη</strong>, δημιουργήστε έναν νέο σελιδοδείκτη (<code>Ctrl+D</code> → Περισσότερα) και επικολλήστε τον κώδικα στο πεδίο <strong>URL</strong>:</p>
          <input type="text" readonly class="mg-bm-code-input" id="mg-bm-code-input" aria-label="Κώδικας σελιδοδείκτη">
        </div>
      </details>

      <div class="mg-bm-footer">
        <a href="${DEFAULT_FORUM_URL}" target="_blank" rel="noopener noreferrer" class="mg-bm-forum-btn" id="mg-bm-open-forum">
          Άνοιγμα mathematica.gr/forum/ ↗
        </a>
        <button type="button" class="mg-bm-done-btn" id="mg-bm-done-btn">Κλείσιμο</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlayEl);
  cardEl = $('#mg-bm-modal');
  dragBtnEl = $('#mg-bm-drag-btn');
  copyBtnEl = $('#mg-bm-copy-btn');
  codeInputEl = $('#mg-bm-code-input');
  statusNoteEl = $('#mg-bm-status-note');
  forumLinkEl = $('#mg-bm-open-forum');

  refreshBookmarkletPayload();

  overlayEl.addEventListener('click', e => {
    if (e.target === overlayEl) closeWebBrowser();
  });

  $('#mg-bm-close-btn')?.addEventListener('click', () => closeWebBrowser());
  $('#mg-bm-done-btn')?.addEventListener('click', () => closeWebBrowser());

  dragBtnEl?.addEventListener('dragstart', () => {
    const code = buildBookmarkletHref();
    if (dragBtnEl.getAttribute('href') !== code) {
      dragBtnEl.setAttribute('href', code);
    }
  });

  dragBtnEl?.addEventListener('dragend', () => {
    showStatusMessage('Έτοιμο! Όταν είστε στο mathematica.gr, πατήστε τον σελιδοδείκτη «Σ MathGlass στο Φόρουμ».', true);
  });

  dragBtnEl?.addEventListener('click', async e => {
    e.preventDefault();
    const copied = await copyTextSafe(buildBookmarkletHref());
    showStatusMessage(
      copied
        ? 'Σύρετε αυτό το κουμπί στη Γραμμή Σελιδοδεικτών (Ctrl+Shift+B). Αντιγράφηκε και στο πρόχειρο!'
        : 'Σύρετε αυτό το κουμπί επάνω στη Γραμμή Σελιδοδεικτών (Ctrl+Shift+B).',
      copied
    );
  });

  copyBtnEl?.addEventListener('click', async () => {
    const code = buildBookmarkletHref();
    const copied = await copyTextSafe(code);
    if (codeInputEl) codeInputEl.value = code;
    if (copyBtnEl) {
      const orig = 'Αντιγραφή σελιδοδείκτη';
      copyBtnEl.textContent = copied ? '✓ Αντιγράφηκε!' : 'Αποτυχία αντιγραφής';
      setTimeout(() => {
        if (copyBtnEl) copyBtnEl.textContent = orig;
      }, 2200);
    }
    if (copied) {
      showStatusMessage('Ο σελιδοδείκτης αντιγράφηκε! Επικολλήστε τον στο πεδίο URL ενός νέου σελιδοδείκτη (Ctrl+D).', true);
    }
  });

  codeInputEl?.addEventListener('focus', () => {
    try { codeInputEl.select(); } catch { }
  });
  codeInputEl?.addEventListener('click', () => {
    try { codeInputEl.select(); } catch { }
  });
}

export function syncWebBrowserPrefs() {
  // Bookmarklet runs on mathematica.gr and reads live preferences from the embedded MathGlass frame.
}

export function isWebBrowserOpen() {
  return webOpen;
}

export async function openWebBrowser(explicitUrl = '') {
  ensureMounted();
  refreshBookmarkletPayload(explicitUrl);
  webOpen = true;
  document.documentElement.setAttribute('data-web-mode', 'true');
  document.body.classList.add('web-mode-open');
  window.__enterMobileWebMode?.();
  overlayEl.classList.add('active');
  overlayEl.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    try { cardEl?.querySelector('#mg-bm-copy-btn')?.focus(); } catch { }
  });
  return true;
}

export function closeWebBrowser() {
  if (!webOpen) return false;
  webOpen = false;
  if (overlayEl) {
    overlayEl.classList.remove('active');
    overlayEl.setAttribute('aria-hidden', 'true');
  }
  document.documentElement.setAttribute('data-web-mode', 'false');
  document.body.classList.remove('web-mode-open');
  window.__exitMobileWebMode?.();
  requestAnimationFrame(() => window.__focusActiveEditor?.());
  return true;
}

export async function toggleWebBrowser(explicitUrl = '') {
  if (webOpen) return closeWebBrowser();
  await openWebBrowser(explicitUrl);
  return true;
}

export function initWebBrowser(ac) {
  window.__isWebBrowserOpen = isWebBrowserOpen;
  window.__openWebBrowser = openWebBrowser;
  window.__closeWebBrowser = closeWebBrowser;
  window.__toggleWebBrowser = toggleWebBrowser;
  window.__syncWebBrowserPrefs = syncWebBrowserPrefs;

  on(document, 'keydown', e => {
    if (!webOpen) return;
    const code = e.code || '';
    const hasAlt = Boolean(e.altKey);
    const hasCtrl = Boolean(e.ctrlKey || e.metaKey);
    if (e.key === 'Escape' || code === 'Escape' || (hasAlt && !hasCtrl && !e.shiftKey && code === 'KeyW')) {
      e.preventDefault();
      e.stopPropagation();
      closeWebBrowser();
    }
  }, true, ac?.signal);

  ac?.signal?.addEventListener?.('abort', () => {
    webOpen = false;
    if (statusTimer) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    document.documentElement.setAttribute('data-web-mode', 'false');
    document.body.classList.remove('web-mode-open');
    overlayEl?.remove();
    overlayEl = null;
    cardEl = null;
    dragBtnEl = null;
    copyBtnEl = null;
    codeInputEl = null;
    statusNoteEl = null;
    forumLinkEl = null;
    if (window.__syncWebBrowserPrefs) delete window.__syncWebBrowserPrefs;
  }, { once: true });
}
