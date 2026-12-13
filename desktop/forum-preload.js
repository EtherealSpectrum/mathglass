const { contextBridge, ipcRenderer, webFrame } = require('electron');
const fs = require('fs');
const path = require('path');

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

function getInlineBaseUrl() {
  const arg = process.argv.find(a => typeof a === 'string' && a.startsWith('--mathglass-inline-base='));
  return arg ? arg.slice('--mathglass-inline-base='.length) : '';
}

function resolveBlockerPath() {
  const candidates = [
    path.join(__dirname, 'web', 'js', 'content', 'mathematica-katex-blocker.js'),
    process.resourcesPath ? path.join(process.resourcesPath, 'web', 'js', 'content', 'mathematica-katex-blocker.js') : null,
    path.join(__dirname, '..', 'js', 'content', 'mathematica-katex-blocker.js'),
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || '';
}

// Run early KaTeX blocker in MAIN world before page scripts execute on targeted URLs
try {
  if (typeof window !== 'undefined' && isTargetOverrideUrl(window.location.href)) {
    const overrideEnabled = ipcRenderer.sendSync('mathglass:forum-override-enabled-sync') !== false;
    if (overrideEnabled) {
      const blockerPath = resolveBlockerPath();
      if (blockerPath) {
        const blockerCode = fs.readFileSync(blockerPath, 'utf8');
        webFrame.executeJavaScript(blockerCode, false).catch(() => { });
      }
    }
  }
} catch { }

const inlineBaseUrl = getInlineBaseUrl();

contextBridge.exposeInMainWorld('__mathglassInlineRuntime', {
  getURL(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    if (!inlineBaseUrl) return '';
    return inlineBaseUrl.replace(/\/+$/, '') + '/' + clean;
  },
  storageGet(keys) {
    return ipcRenderer.invoke('mathglass:forum-storage-get', keys);
  },
  storageSet(obj) {
    return ipcRenderer.invoke('mathglass:forum-storage-set', obj);
  },
});
