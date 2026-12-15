// chrome.storage.local = κύρια αποθήκη · localStorage = sync mirror
// (το mirror υπάρχει ΜΟΝΟ για το pre-init/ui-init που τρέχουν πριν το await)
import { KEYS } from './constants.js';

function getApi() {
  if (typeof browser !== 'undefined' && browser.storage?.local) return browser.storage.local;
  if (typeof chrome !== 'undefined' && chrome.storage?.local) return chrome.storage.local;
  return null;
}

export function mirrorGet(key, type) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return undefined;
    if (type === 'bool') return raw === 'true';
    if (type === 'num')  { const n = parseFloat(raw); return Number.isNaN(n) ? undefined : n; }
    if (type === 'json') { try { return JSON.parse(raw); } catch { return undefined; } }
    return raw;
  } catch { return undefined; }
}
export function mirrorSet(key, value) {
  try { localStorage.setItem(key, typeof value === 'object' ? JSON.stringify(value) : String(value)); } catch {}
}
function mirrorRemove(key) { try { localStorage.removeItem(key); } catch {} }

export async function get(keys) {
  const api = getApi();
  if (!api) return {};
  return new Promise(res => {
    let settled = false;
    const finish = r => {
      if (settled) return;
      settled = true;
      res(r && typeof r === 'object' ? r : {});
    };
    try {
      const maybePromise = api.get(keys, finish);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(finish, () => finish({}));
      }
    } catch {
      finish({});
    }
  });
}

export function set(key, value) {
  mirrorSet(key, value);
  const api = getApi();
  if (api) {
    try {
      const p = api.set({ [key]: value });
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
    return;
  }
  if (key === KEYS.mathEngine || key === KEYS.busytexFallbackEngine || key === KEYS.forumOverrideEnabled) {
    try {
      if (typeof window !== 'undefined') {
        window.mathglassDesktop?.syncSharedPrefs?.({ [key]: value });
        if (window.MathGlassAndroid?.inlineStorageSet) {
          window.MathGlassAndroid.inlineStorageSet(JSON.stringify({ [key]: value }));
        }
        const isInline = document.documentElement?.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
        const isFloating = document.documentElement?.getAttribute('data-floating-panel') === 'true' || /[?&]mode=floating\b/.test(location.search);
        if ((isInline || isFloating) && window.parent && window.parent !== window) {
          if (key === KEYS.mathEngine) {
            window.parent.postMessage({ type: 'latex-panel-sync-engine', engine: value }, '*');
          } else if (key === KEYS.busytexFallbackEngine) {
            window.parent.postMessage({ type: 'latex-panel-sync-busytex-fallback', fallbackEngine: value }, '*');
          } else if (key === KEYS.forumOverrideEnabled) {
            window.parent.postMessage({ type: 'latex-panel-sync-forum-override', enabled: value !== false }, '*');
          }
        }
      }
    } catch {}
  }
}

export function remove(key) {
  mirrorRemove(key);
  const api = getApi();
  if (api) {
    try {
      const p = api.remove(key);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
  }
}

export function onChanged(cb) {
  const api = getApi();
  if (!api) return () => {};
  const storageRoot = (typeof browser !== 'undefined' && browser.storage)
    ? browser.storage
    : (typeof chrome !== 'undefined' ? chrome.storage : null);
  if (!storageRoot?.onChanged) return () => {};
  const handler = (changes, area) => { if (area === 'local') cb(changes); };
  storageRoot.onChanged.addListener(handler);
  return () => { try { storageRoot.onChanged.removeListener(handler); } catch {} };
}

// Καθαρισμός legacy keys (παλιό boolean transparency / live preview κ.λπ.)
export function cleanupLegacy() {
  try {
    localStorage.removeItem('latex_transparent');
    localStorage.removeItem('latex_editor_text');
    localStorage.removeItem('latex_live_preview');
  } catch {}
}
