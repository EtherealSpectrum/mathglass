const http = require('http');
const fs = require('fs');
const path = require('path');

const FORUM_DEFAULT_URL = 'https://www.mathematica.gr/forum/';
const FORUM_PARTITION = 'persist:mathglass-forum';
const CHROME_HEIGHT = 84;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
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
      return u.searchParams.has('p') && String(u.searchParams.get('p') || '').trim().length > 0;
    }
    if (u.pathname === '/forum/posting.php') {
      return (
        u.searchParams.get('mode') === 'reply' &&
        u.searchParams.has('t') &&
        String(u.searchParams.get('t') || '').trim().length > 0
      );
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
      u.searchParams.get('mode') === 'reply' &&
      u.searchParams.has('t') &&
      String(u.searchParams.get('t') || '').trim().length > 0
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

function createForumController({
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  shell,
  session,
  ipcMain,
  webContents,
  resolveWebAsset,
}) {
  let forumWindow = null;
  let chromeView = null;
  let tabs = [];
  let activeTabId = null;
  let nextTabId = 1;
  let reloadSeq = 0;
  let staticServer = null;
  let staticBaseUrl = '';
  let hooksInstalled = false;
  const assetCache = new Map();

  function readWebText(...segments) {
    const key = segments.join('/');
    if (assetCache.has(key)) return assetCache.get(key);
    const fullPath = resolveWebAsset(...segments);
    if (!fs.existsSync(fullPath)) return '';
    const text = fs.readFileSync(fullPath, 'utf8');
    assetCache.set(key, text);
    return text;
  }

  function resolveWebRootDir() {
    const popupPath = resolveWebAsset('popup.html');
    return path.dirname(popupPath);
  }

  function getStorageFilePath() {
    return path.join(app.getPath('userData'), 'mathglass-inline-prefs.json');
  }

  function readStorageAll() {
    try {
      const fp = getStorageFilePath();
      if (!fs.existsSync(fp)) return {};
      const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeStoragePatch(patch) {
    if (!patch || typeof patch !== 'object') return;
    try {
      const fp = getStorageFilePath();
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      const cur = readStorageAll();
      Object.assign(cur, patch);
      fs.writeFileSync(fp, JSON.stringify(cur, null, 2), 'utf8');
    } catch { }
  }

  function getCurrentTheme() {
    const all = readStorageAll();
    return all.latex_theme === 'light' ? 'light' : 'dark';
  }

  function getSavedLastUrl() {
    const all = readStorageAll();
    const u = all.forumLastUrl;
    if (typeof u === 'string' && /^https?:\/\//i.test(u)) return u;
    return FORUM_DEFAULT_URL;
  }

  function persistLastUrl(url) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      writeStoragePatch({ forumLastUrl: url });
    }
  }

  function getActiveTab() {
    return tabs.find(t => t.id === activeTabId) || null;
  }

  function layoutForumViews() {
    if (!forumWindow || forumWindow.isDestroyed()) return;
    const [w, h] = forumWindow.getContentSize();
    const width = Math.max(320, w || 1180);
    const height = Math.max(240, h || 820);
    const ch = Math.min(CHROME_HEIGHT, Math.max(60, height - 100));
    if (chromeView && !chromeView.webContents.isDestroyed()) {
      chromeView.setBounds({ x: 0, y: 0, width, height: ch });
    }
    for (const tab of tabs) {
      if (!tab.view || tab.view.webContents.isDestroyed()) continue;
      tab.view.setBounds({ x: 0, y: ch, width, height: Math.max(100, height - ch) });
      tab.view.setVisible(tab.id === activeTabId);
    }
  }

  function pushChromeState() {
    if (!chromeView || chromeView.webContents.isDestroyed()) return;
    const active = getActiveTab();
    const wc = active?.view?.webContents;
    const wcValid = Boolean(wc && !wc.isDestroyed());
    const navHist = wcValid ? wc.navigationHistory : null;
    const canGoBack = Boolean(navHist ? navHist.canGoBack?.() : wc?.canGoBack?.());
    const canGoForward = Boolean(navHist ? navHist.canGoForward?.() : wc?.canGoForward?.());
    const rawUrl = active ? (active.isBlank ? 'about:blank' : active.url) : 'about:blank';
    chromeView.webContents.send('mathglass:forum-chrome-state', {
      theme: getCurrentTheme(),
      activeTabId,
      url: rawUrl,
      isBlank: Boolean(active?.isBlank || isBlankUrl(rawUrl)),
      isLoading: Boolean(active?.isLoading),
      reloadSeq,
      canGoBack,
      canGoForward,
      tabs: tabs.map(t => ({
        id: t.id,
        title: t.title || 'Νέα καρτέλα',
        url: t.url,
        isLoading: Boolean(t.isLoading),
      })),
    });
  }

  function activateTab(tabId) {
    const tab = tabs.find(t => t.id === tabId);
    if (!tab) return;
    activeTabId = tab.id;
    if (!tab.isBlank && /^https?:\/\//i.test(tab.url)) {
      persistLastUrl(tab.url);
    }
    layoutForumViews();
    pushChromeState();
    try {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.focus();
    } catch { }
  }

  function closeTab(tabId) {
    const idx = tabs.findIndex(t => t.id === tabId);
    if (idx === -1) return;
    const [removed] = tabs.splice(idx, 1);
    if (removed?.view) {
      try {
        if (forumWindow && !forumWindow.isDestroyed()) {
          forumWindow.contentView.removeChildView(removed.view);
        }
      } catch { }
      try {
        if (!removed.view.webContents.isDestroyed()) {
          removed.view.webContents.close();
        }
      } catch { }
      removed.view = null;
    }
    if (!tabs.length) {
      if (forumWindow && !forumWindow.isDestroyed()) forumWindow.close();
      return;
    }
    if (activeTabId === tabId) {
      const next = tabs[Math.min(idx, tabs.length - 1)];
      activeTabId = next.id;
    }
    layoutForumViews();
    pushChromeState();
  }

  function loadTabUrl(tab, rawUrl) {
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
    const normalized = normalizeWebUrl(rawUrl, 'about:blank');
    if (isBlankUrl(normalized)) {
      tab.isBlank = true;
      tab.isLoading = false;
      tab.url = 'about:blank';
      tab.title = 'Νέα καρτέλα';
      tab.view.webContents.loadURL(buildNewTabDataUrl(getCurrentTheme())).catch(() => { });
      pushChromeState();
      return;
    }
    tab.isBlank = false;
    tab.isLoading = true;
    tab.url = normalized;
    try {
      const u = new URL(normalized);
      tab.title = u.hostname.replace(/^www\./, '');
    } catch {
      tab.title = normalized;
    }
    persistLastUrl(normalized);
    pushChromeState();
    tab.view.webContents.loadURL(normalized).catch(() => { });
  }

  function reloadActiveTab() {
    const active = getActiveTab();
    const wc = active?.view?.webContents;
    if (!active || !wc || wc.isDestroyed()) return false;
    reloadSeq += 1;
    if (active.isBlank) {
      loadTabUrl(active, 'about:blank');
      pushChromeState();
    } else {
      active.isLoading = true;
      pushChromeState();
      wc.reload();
    }
    return true;
  }

  function attachTabShortcuts(wc) {
    if (!wc || wc.isDestroyed()) return;
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const mod = Boolean(input.control || input.meta);
      if (input.alt && !mod && !input.shift && input.code === 'KeyW') {
        event.preventDefault();
        toggleForumWindow();
        return;
      }
      if (mod && !input.alt && !input.shift && input.code === 'KeyR') {
        event.preventDefault();
        reloadActiveTab();
        return;
      }
      if (mod && !input.alt && !input.shift && input.code === 'KeyT') {
        event.preventDefault();
        createTab('about:blank', true);
        return;
      }
      if (mod && !input.alt && !input.shift && input.code === 'KeyW') {
        event.preventDefault();
        if (activeTabId) closeTab(activeTabId);
        return;
      }
      if (input.alt && !mod && !input.shift && input.code === 'ArrowLeft') {
        event.preventDefault();
        const t = getActiveTab();
        if (t?.view?.webContents?.canGoBack?.()) t.view.webContents.goBack();
        return;
      }
      if (input.alt && !mod && !input.shift && input.code === 'ArrowRight') {
        event.preventDefault();
        const t = getActiveTab();
        if (t?.view?.webContents?.canGoForward?.()) t.view.webContents.goForward();
      }
    });
  }

  function createTab(initialUrl = 'about:blank', activate = true) {
    if (!forumWindow || forumWindow.isDestroyed()) return null;
    const ViewCtor = WebContentsView || require('electron').WebContentsView;
    const view = new ViewCtor({
      webPreferences: {
        partition: FORUM_PARTITION,
        preload: path.join(__dirname, 'forum-preload.js'),
        additionalArguments: [`--mathglass-inline-base=${staticBaseUrl}`],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    const tab = {
      id: `tab-${nextTabId++}`,
      url: 'about:blank',
      title: 'Νέα καρτέλα',
      isBlank: true,
      isLoading: false,
      view,
    };
    tabs.push(tab);
    forumWindow.contentView.addChildView(view);

    const wc = view.webContents;
    attachTabShortcuts(wc);

    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url)) {
        createTab(url, true);
      }
      return { action: 'deny' };
    });

    const syncFromNavigation = url => {
      if (isBlankUrl(url)) {
        tab.isBlank = true;
        tab.url = 'about:blank';
        tab.title = 'Νέα καρτέλα';
      } else {
        tab.isBlank = false;
        tab.url = url;
        persistLastUrl(url);
      }
      pushChromeState();
    };

    wc.on('dom-ready', () => {
      const u = wc.getURL();
      if (isTargetOverrideUrl(u)) {
        const blockerJs = readWebText('js', 'content', 'mathematica-katex-blocker.js');
        if (blockerJs) wc.executeJavaScript(blockerJs, true).catch(() => { });
      }
    });

    wc.on('page-title-updated', (_e, title) => {
      if (tab.isBlank) tab.title = 'Νέα καρτέλα';
      else if (typeof title === 'string' && title.trim()) tab.title = title.trim();
      pushChromeState();
    });

    wc.on('did-navigate', (_e, url) => {
      syncFromNavigation(url);
    });

    wc.on('did-navigate-in-page', (_e, url) => {
      syncFromNavigation(url);
      injectForCurrentUrl(wc);
    });

    wc.on('did-start-loading', () => {
      if (!tab.isBlank) {
        tab.isLoading = true;
        pushChromeState();
      }
    });

    wc.on('did-stop-loading', () => {
      tab.isLoading = false;
      pushChromeState();
    });

    wc.on('did-fail-load', () => {
      tab.isLoading = false;
      pushChromeState();
    });

    wc.on('did-finish-load', () => {
      tab.isLoading = false;
      const u = wc.getURL();
      if (!isBlankUrl(u)) {
        tab.isBlank = false;
        tab.url = u;
        const t = wc.getTitle();
        if (t && t.trim()) tab.title = t.trim();
        persistLastUrl(u);
      }
      pushChromeState();
      injectForCurrentUrl(wc);
    });

    if (activate) activeTabId = tab.id;
    layoutForumViews();
    loadTabUrl(tab, initialUrl);
    return tab;
  }

  function ensureStaticServer() {
    if (staticServer && staticBaseUrl) {
      return Promise.resolve(staticBaseUrl);
    }
    const webRoot = path.resolve(resolveWebRootDir());
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
          let rel = decodeURIComponent(reqUrl.pathname || '/');
          if (rel === '/' || rel === '') rel = '/popup.html';
          const safeRel = path.posix.normalize(rel).replace(/^\/+/, '');
          const candidate = path.resolve(webRoot, safeRel);
          const rootPrefix = webRoot.endsWith(path.sep) ? webRoot : webRoot + path.sep;
          if (candidate !== webRoot && !candidate.startsWith(rootPrefix)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
          }
          if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          const ext = path.extname(candidate).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          });
          fs.createReadStream(candidate).pipe(res);
        } catch {
          res.writeHead(500);
          res.end('Internal Error');
        }
      });
      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        staticServer = server;
        staticBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve(staticBaseUrl);
      });
    });
  }

  function registerStorageIpc() {
    ipcMain.handle('mathglass:forum-storage-get', (_e, keys) => {
      const all = readStorageAll();
      if (!keys) return all;
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (Object.prototype.hasOwnProperty.call(all, k)) out[k] = all[k];
      }
      return out;
    });

    ipcMain.handle('mathglass:forum-storage-set', (_e, patch) => {
      writeStoragePatch(patch);
      if (patch && Object.prototype.hasOwnProperty.call(patch, 'latex_theme')) {
        pushChromeState();
      }
      return true;
    });

    ipcMain.on('mathglass:forum-chrome-ready', () => {
      pushChromeState();
    });

    ipcMain.on('mathglass:forum-chrome-action', (_e, action) => {
      if (!action || typeof action !== 'object') return;
      const active = getActiveTab();
      const wc = active?.view?.webContents;
      switch (action.type) {
        case 'new-tab':
          createTab('about:blank', true);
          break;
        case 'activate-tab':
          activateTab(action.tabId);
          break;
        case 'close-tab':
          closeTab(action.tabId);
          break;
        case 'back':
          if (wc && !wc.isDestroyed() && (wc.navigationHistory?.canGoBack?.() || wc.canGoBack?.())) {
            wc.goBack();
          }
          break;
        case 'forward':
          if (wc && !wc.isDestroyed() && (wc.navigationHistory?.canGoForward?.() || wc.canGoForward?.())) {
            wc.goForward();
          }
          break;
        case 'reload':
          reloadActiveTab();
          break;
        case 'home':
          if (active) loadTabUrl(active, FORUM_DEFAULT_URL);
          else createTab(FORUM_DEFAULT_URL, true);
          break;
        case 'navigate': {
          const target = active || createTab('about:blank', true);
          if (target) loadTabUrl(target, action.url);
          break;
        }
        case 'open-external': {
          const cur = active && !active.isBlank ? active.url : FORUM_DEFAULT_URL;
          if (/^https?:\/\//i.test(cur)) shell.openExternal(cur);
          break;
        }
        case 'close-browser':
          if (forumWindow && !forumWindow.isDestroyed()) forumWindow.close();
          break;
        case 'popup-menu': {
          if (!forumWindow || forumWindow.isDestroyed()) break;
          const menu = Menu.buildFromTemplate([
            { label: 'Νέα καρτέλα (Ctrl+T)', click: () => createTab('about:blank', true) },
            { label: 'Ανανέωση καρτέλας (Ctrl+R)', click: () => reloadActiveTab() },
            { label: 'Αρχική mathematica.gr', click: () => { const t = getActiveTab() || createTab('about:blank', true); if (t) loadTabUrl(t, FORUM_DEFAULT_URL); } },
            { label: 'Άνοιγμα σε εξωτερικό browser', click: () => { const cur = active && !active.isBlank ? active.url : FORUM_DEFAULT_URL; if (/^https?:\/\//i.test(cur)) shell.openExternal(cur); } },
            { type: 'separator' },
            { label: 'Κλείσιμο τρέχουσας καρτέλας (Ctrl+W)', click: () => { if (activeTabId) closeTab(activeTabId); } },
            { label: 'Κλείσιμο Λειτουργίας Web (Alt+W)', click: () => { if (forumWindow && !forumWindow.isDestroyed()) forumWindow.close(); } },
          ]);
          menu.popup({ window: forumWindow });
          break;
        }
      }
    });
  }

  function installSessionHooks(ses) {
    if (hooksInstalled || !ses) return;
    hooksInstalled = true;

    ses.webRequest.onBeforeRequest({ urls: ['https://cdn.jsdelivr.net/*katex*', 'http://cdn.jsdelivr.net/*katex*'] }, (details, callback) => {
      let curUrl = '';
      try {
        const targetWc = details?.webContentsId && webContents?.fromId ? webContents.fromId(details.webContentsId) : null;
        if (targetWc && !targetWc.isDestroyed()) curUrl = targetWc.getURL();
        else {
          const active = getActiveTab();
          if (active?.view && !active.view.webContents.isDestroyed()) curUrl = active.view.webContents.getURL();
        }
      } catch { }
      if (isTargetOverrideUrl(curUrl)) {
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    });

    ses.webRequest.onHeadersReceived({ urls: ['https://www.mathematica.gr/*', 'http://127.0.0.1/*'] }, (details, callback) => {
      const headers = { ...(details.responseHeaders || {}) };
      if (details.url.startsWith('https://www.mathematica.gr/')) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'content-security-policy' && Array.isArray(headers[key])) {
            headers[key] = headers[key].map(policy => {
              if (!/frame-src/i.test(policy)) return policy;
              return policy.replace(/frame-src\s+([^;]+)/i, (_, vals) => `frame-src ${vals} ${staticBaseUrl}`);
            });
          }
        }
      }
      callback({ responseHeaders: headers });
    });
  }

  async function injectForCurrentUrl(wc) {
    if (!wc || wc.isDestroyed()) return;
    const currentUrl = wc.getURL();
    if (!isTargetOverrideUrl(currentUrl)) return;

    const overrideCss = readWebText('css', 'mathematica-latex-override.css');
    const blockerJs = readWebText('js', 'content', 'mathematica-katex-blocker.js');
    const mjConfigJs = readWebText('js', 'content', 'mathematica-mathjax-config.js');
    const mjBundleJs = readWebText('lib', 'mathjax', 'tex-svg-full.js');
    const overrideJs = readWebText('js', 'content', 'mathematica-latex-override.js');

    try {
      if (blockerJs) await wc.executeJavaScript(blockerJs, true).catch(() => { });
      if (overrideCss) await wc.insertCSS(overrideCss).catch(() => { });
      const hasMathJax = await wc.executeJavaScript('Boolean(window.MathJax && typeof window.MathJax.tex2svg === "function")', true).catch(() => false);
      if (!hasMathJax && mjConfigJs && mjBundleJs) {
        await wc.executeJavaScript(`${mjConfigJs}\n${mjBundleJs}`, true);
      }
      if (overrideJs) {
        await wc.executeJavaScript(overrideJs, true);
      }
    } catch (err) {
      console.warn('[desktop-forum] Failed injecting LaTeX override:', err);
    }

    if (isTargetReplyUrl(currentUrl)) {
      const inlineCss = readWebText('css', 'inline-mathematica.css');
      const inlineJs = readWebText('js', 'content', 'mathematica-inline.js');
      try {
        if (inlineCss) await wc.insertCSS(inlineCss).catch(() => { });
        if (inlineJs) await wc.executeJavaScript(inlineJs, true);
      } catch (err) {
        console.warn('[desktop-forum] Failed injecting inline MathGlass panel:', err);
      }
    }
  }

  async function openForumWindow(targetUrl = '') {
    const hasExplicit = typeof targetUrl === 'string' && targetUrl.trim().length > 0;
    const initialUrl = hasExplicit ? normalizeWebUrl(targetUrl, FORUM_DEFAULT_URL) : getSavedLastUrl();
    await ensureStaticServer();

    if (forumWindow && !forumWindow.isDestroyed()) {
      if (forumWindow.isMinimized()) forumWindow.restore();
      forumWindow.show();
      forumWindow.focus();
      if (hasExplicit) {
        const active = getActiveTab() || createTab(initialUrl, true);
        if (active && active.url !== initialUrl) loadTabUrl(active, initialUrl);
      }
      pushChromeState();
      return forumWindow;
    }

    const forumSession = session.fromPartition(FORUM_PARTITION);
    installSessionHooks(forumSession);

    const iconPath = ['icon256.png', 'icon128.png']
      .map(name => resolveWebAsset('icons', name))
      .find(p => fs.existsSync(p));

    const ViewCtor = WebContentsView || require('electron').WebContentsView;
    const win = new BrowserWindow({
      width: 1180,
      height: 820,
      minWidth: 720,
      minHeight: 540,
      title: 'MathGlass Web — mathematica.gr',
      icon: iconPath,
      autoHideMenuBar: true,
    });
    win.setMenuBarVisibility(false);
    forumWindow = win;

    chromeView = new ViewCtor({
      webPreferences: {
        preload: path.join(__dirname, 'forum-chrome-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    win.contentView.addChildView(chromeView);
    attachTabShortcuts(chromeView.webContents);
    chromeView.webContents.loadFile(path.join(__dirname, 'forum-chrome.html')).catch(() => { });

    win.on('resize', () => layoutForumViews());
    win.on('closed', () => {
      for (const tab of tabs) {
        try {
          if (tab.view && !tab.view.webContents.isDestroyed()) {
            tab.view.webContents.close();
          }
        } catch { }
      }
      tabs = [];
      activeTabId = null;
      try {
        if (chromeView && !chromeView.webContents.isDestroyed()) {
          chromeView.webContents.close();
        }
      } catch { }
      chromeView = null;
      if (forumWindow === win) forumWindow = null;
    });

    createTab(initialUrl, true);
    layoutForumViews();
    return win;
  }

  function toggleForumWindow(targetUrl = '') {
    if (forumWindow && !forumWindow.isDestroyed()) {
      if (forumWindow.isMinimized() || !forumWindow.isVisible()) {
        forumWindow.restore();
        forumWindow.show();
        forumWindow.focus();
        return forumWindow;
      }
      forumWindow.close();
      return null;
    }
    return openForumWindow(targetUrl);
  }

  function destroy() {
    if (forumWindow && !forumWindow.isDestroyed()) {
      try { forumWindow.close(); } catch { }
      forumWindow = null;
    }
    if (staticServer) {
      try { staticServer.close(); } catch { }
      staticServer = null;
      staticBaseUrl = '';
    }
  }

  registerStorageIpc();

  return {
    openForumWindow,
    toggleForumWindow,
    destroy,
  };
}

module.exports = {
  createForumController,
  isTargetOverrideUrl,
  isTargetReplyUrl,
};
