const http = require('http');
const fs = require('fs');
const path = require('path');
const {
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
} = require('./forum-utils');
const { createForumInjector } = require('./forum-injector');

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
  getMainWindow,
}) {
  let forumWindow = null;
  let chromeView = null;
  let tabs = [];
  let activeTabId = null;
  let nextTabId = 1;
  let reloadSeq = 0;
  let staticServer = null;
  let staticBaseUrl = '';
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

  function isForumOverrideEnabled() {
    return readStorageAll().latex_forum_override_enabled !== false;
  }

  function getActiveTab() {
    return tabs.find(t => t.id === activeTabId) || null;
  }

  const injector = createForumInjector({
    readWebText,
    readStorageAll,
    isForumOverrideEnabled,
    getTabs: () => tabs,
    getActiveTab,
    webContents,
    getStaticBaseUrl: () => staticBaseUrl,
  });

  function getSharedPrefs(keys) {
    const all = readStorageAll();
    if (!keys) return all;
    const list = Array.isArray(keys) ? keys : [keys];
    const out = {};
    for (const k of list) {
      if (Object.prototype.hasOwnProperty.call(all, k)) out[k] = all[k];
    }
    return out;
  }

  function syncSharedPrefs(patch, source = 'desktop') {
    if (!patch || typeof patch !== 'object') return;
    writeStoragePatch(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'latex_theme')) {
      pushChromeState();
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'latex_math_engine')) {
      const eng = normalizeMathEngine(patch.latex_math_engine);
      injector.pushEngineToForumTabs(eng);
      if (source !== 'desktop') {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed()) {
          win.webContents.send('mathglass:shared-prefs-changed', { latex_math_engine: eng });
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'latex_busytex_fallback_engine')) {
      const fb = normalizeBusyTexFallback(patch.latex_busytex_fallback_engine);
      injector.pushBusyTexFallbackToForumTabs(fb);
      if (source !== 'desktop') {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed()) {
          win.webContents.send('mathglass:shared-prefs-changed', { latex_busytex_fallback_engine: fb });
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'latex_forum_override_enabled')) {
      const on = patch.latex_forum_override_enabled !== false;
      injector.pushForumOverrideToForumTabs(on);
      if (source !== 'desktop') {
        const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
        if (win && !win.isDestroyed()) {
          win.webContents.send('mathglass:shared-prefs-changed', { latex_forum_override_enabled: on });
        }
      }
    }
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
      if (isTargetOverrideUrl(u) && isForumOverrideEnabled()) {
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
      injector.injectForCurrentUrl(wc);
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
      injector.injectForCurrentUrl(wc);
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
          const stat = fs.existsSync(candidate) ? fs.statSync(candidate) : null;
          if (!stat || stat.isDirectory()) {
            res.writeHead(404);
            res.end('Not found');
            return;
          }
          const totalSize = stat.size;
          const ext = path.extname(candidate).toLowerCase();
          const baseHeaders = {
            'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff',
          };
          const rangeHeader = typeof req.headers?.range === 'string' ? req.headers.range.trim() : '';
          if (rangeHeader) {
            const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
            if (!m || (!m[1] && !m[2]) || totalSize === 0) {
              res.writeHead(416, {
                ...baseHeaders,
                'Content-Range': `bytes */${totalSize}`,
              });
              res.end();
              return;
            }
            let start = m[1] ? Number.parseInt(m[1], 10) : 0;
            let end = m[2] ? Number.parseInt(m[2], 10) : (totalSize - 1);
            if (!m[1] && m[2]) {
              const suffix = Number.parseInt(m[2], 10);
              start = Math.max(0, totalSize - suffix);
              end = totalSize - 1;
            }
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
              res.writeHead(416, {
                ...baseHeaders,
                'Content-Range': `bytes */${totalSize}`,
              });
              res.end();
              return;
            }
            end = Math.min(end, totalSize - 1);
            const chunkLen = (end - start) + 1;
            res.writeHead(206, {
              ...baseHeaders,
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Content-Length': String(chunkLen),
            });
            if (req.method === 'HEAD') {
              res.end();
              return;
            }
            fs.createReadStream(candidate, { start, end }).pipe(res);
            return;
          }
          res.writeHead(200, {
            ...baseHeaders,
            'Content-Length': String(totalSize),
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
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
      return getSharedPrefs(keys);
    });

    ipcMain.handle('mathglass:forum-storage-set', (_e, patch) => {
      syncSharedPrefs(patch, 'forum');
      return true;
    });

    ipcMain.on('mathglass:forum-override-enabled-sync', event => {
      event.returnValue = isForumOverrideEnabled();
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
    injector.installSessionHooks(forumSession);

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
    getSharedPrefs,
    syncSharedPrefs,
    destroy,
  };
}

module.exports = {
  createForumController,
  isTargetOverrideUrl,
  isTargetReplyUrl,
};
