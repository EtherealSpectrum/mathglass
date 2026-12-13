const FORUM_DEFAULT_URL = 'https://www.mathematica.gr/forum/';
const FORUM_PARTITION = 'persist:mathglass-forum';
const CHROME_HEIGHT = 84;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function isTargetOverrideUrl(rawUrl) {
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

function isTargetReplyUrl(rawUrl) {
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

function isBlankUrl(rawUrl) {
  const s = String(rawUrl || '').trim().toLowerCase();
  return !s || s === 'about:blank' || s.startsWith('data:text/html');
}

function normalizeWebUrl(rawUrl, fallback = FORUM_DEFAULT_URL) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return fallback;
  const trimmed = rawUrl.trim();
  if (trimmed.toLowerCase() === 'about:blank') return 'about:blank';
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const u = new URL(withProto);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.href;
    }
  } catch { }
  return fallback;
}

function normalizeMathEngine(val) {
  if (val === 'katex') return 'katex';
  if (val === 'classic') return 'classic';
  if (val === 'cm') return 'cm';
  if (val === 'busytex') return 'busytex';
  return 'latex';
}

function normalizeBusyTexFallback(val) {
  if (val === 'none' || val === 'off' || val === false) return 'none';
  if (val === 'latex') return 'latex';
  if (val === 'katex') return 'katex';
  if (val === 'cm') return 'cm';
  return 'classic';
}

function buildNewTabDataUrl(theme = 'dark') {
  const isLight = theme === 'light';
  const bg = isLight ? '#f4f6fb' : '#161822';
  const cardBg = isLight ? '#ffffff' : '#202434';
  const ink = isLight ? '#111318' : '#eceef2';
  const soft = isLight ? '#4b5563' : '#9aa2b4';
  const line = isLight ? 'rgba(17,18,20,0.14)' : 'rgba(255,255,255,0.12)';
  const accent = isLight ? '#5b4cf0' : '#8b7bff';
  const html = `<!DOCTYPE html><html lang="el"><head><meta charset="UTF-8"><title>Νέα καρτέλα</title><style>
    body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:${bg};color:${ink};font-family:"Segoe UI","Noto Sans",system-ui,sans-serif}
    .card{max-width:420px;padding:24px 26px;border-radius:16px;background:${cardBg};border:1px solid ${line};text-align:center;box-shadow:0 16px 40px rgba(0,0,0,0.22)}
    h2{margin:0 0 8px;font-size:18px}
    p{margin:0 0 18px;font-size:13px;line-height:1.5;color:${soft}}
    a{display:inline-flex;align-items:center;justify-content:center;padding:10px 18px;border-radius:10px;background:${accent};color:#fff;text-decoration:none;font-size:13px;font-weight:600}
    a:hover{filter:brightness(1.08)}
  </style></head><body><div class="card"><h2>Νέα Καρτέλα · MathGlass Web</h2><p>Πληκτρολογήστε οποιαδήποτε διεύθυνση στη γραμμή URL επάνω ή ανοίξτε το φόρουμ mathematica.gr.</p><a href="${FORUM_DEFAULT_URL}">Άνοιγμα mathematica.gr</a></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

module.exports = {
  FORUM_DEFAULT_URL,
  FORUM_PARTITION,
  CHROME_HEIGHT,
  MIME_TYPES,
  isTargetOverrideUrl,
  isTargetReplyUrl,
  isBlankUrl,
  normalizeWebUrl,
  normalizeMathEngine,
  normalizeBusyTexFallback,
  buildNewTabDataUrl,
};
