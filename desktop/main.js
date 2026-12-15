const { app, BrowserWindow, WebContentsView, ipcMain, Menu, shell, globalShortcut, screen, desktopCapturer, dialog, session, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { createPinManager } = require('./pin-manager');
const { createSnapManager } = require('./snap-manager');
const { registerDesktopIpcHandlers } = require('./ipc-handlers');
const { createBackdropManager } = require('./backdrop-manager');
const { createHeaderBlurManager } = require('./header-blur-manager');
const { createBackdropSampler } = require('./backdrop-sampler');
const { createForumController } = require('./forum-window');
const { createDesktopUpdater } = require('./updater');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
}
if (process.platform === 'win32') {
  app.setAppUserModelId('com.etherealspectrum.mathglass.desktop');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let workAreaMaximized = false;
let desktopFullscreen = false;
let clampingMaximizeBounds = false;
let globalPinRegistered = false;
let clampWindowBoundsFn = b => b;
let resetDragSession = () => { };
const backdropManager = createBackdropManager({ platform: process.platform });

function setWorkAreaMaximized(flag) {
  workAreaMaximized = Boolean(flag);
}

function isDesktopFullscreenActive() {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && (desktopFullscreen || mainWindow.isFullScreen()));
}

function isFullOrMaximized() {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && (isDesktopFullscreenActive() || workAreaMaximized || mainWindow.isMaximized()));
}

function syncDesktopTaskbar() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    backdropManager.restoreTaskbar();
    return;
  }
  const shouldHide = isDesktopFullscreenActive() && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused();
  backdropManager.syncFullscreenTaskbar(mainWindow, shouldHide);
}

const headerBlurManager = createHeaderBlurManager({
  BrowserWindow,
  winDwm: backdropManager.getWinDwm(),
  getMainWindow: () => mainWindow,
  getState: () => backdropManager.getState(),
  isPinned: () => pinManager.isPinned(),
  isMinimized: () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMinimized()),
});

const pinManager = createPinManager({
  getWindow: () => mainWindow,
  onStateChange: () => {
    emitWindowState();
    headerBlurManager.syncPosition();
  },
});

const snapManager = createSnapManager({
  BrowserWindow,
  screen,
  getWindow: () => mainWindow,
  isFullOrMaximized,
  setWorkAreaMaximized,
  onFullscreenChange: active => {
    desktopFullscreen = Boolean(active);
    syncDesktopTaskbar();
  },
  syncWindowLockState,
  emitWindowState: () => {
    emitWindowState();
    applyDesktopBlurState();
  },
});

const backdropSampler = createBackdropSampler({
  desktopCapturer,
  screen,
  getWindow: () => mainWindow,
});

function applyDesktopBlurState(nextState) {
  const fs = isDesktopFullscreenActive();
  const cornerRound = !fs && !isFullOrMaximized() && !snapManager.getCurrentZone();
  backdropManager.apply(mainWindow, { ...(nextState || {}), cornerRound, fullscreen: fs });
  headerBlurManager.sync();
  backdropSampler.nudge(150);
}

function resolveWebAsset(...segments) {
  const candidates = [
    path.join(__dirname, 'web', ...segments),
    process.resourcesPath ? path.join(process.resourcesPath, 'web', ...segments) : null,
    path.join(__dirname, '..', ...segments),
    path.join(__dirname, ...segments),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

const forumController = createForumController({
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  shell,
  session,
  ipcMain,
  webContents,
  resolveWebAsset,
  getMainWindow: () => mainWindow,
});

const desktopUpdater = createDesktopUpdater({
  app,
  net: require('electron').net,
  shell,
  getMainWindow: () => mainWindow,
  beforeQuitForUpdate: () => {
    try { forumController.destroy(); } catch { }
    try { backdropManager.restoreTaskbar(); } catch { }
    try { headerBlurManager.destroy(); } catch { }
    try { pinManager.clearTimers(); } catch { }
    try { snapManager.destroyPreview(); } catch { }
    try { backdropSampler.stop(); } catch { }
    try { globalShortcut.unregisterAll(); } catch { }
    try {
      BrowserWindow.getAllWindows().forEach(w => {
        try { if (w && !w.isDestroyed()) w.destroy(); } catch { }
      });
    } catch { }
    try { app.releaseSingleInstanceLock(); } catch { }
  },
});

function extractForumArgUrl(argv = []) {
  for (const arg of argv) {
    if (typeof arg !== 'string') continue;
    if (arg === '--open-forum') return 'https://www.mathematica.gr/forum/';
    if (/^https:\/\/www\.mathematica\.gr\/forum\//i.test(arg)) return arg;
  }
  return '';
}

async function loadBoundsClamp() {
  try {
    const modPath = resolveWebAsset('js', 'desktop', 'bounds-clamp.js');
    if (fs.existsSync(modPath)) {
      const mod = await import(pathToFileURL(modPath).href);
      if (typeof mod.clampWindowBounds === 'function') {
        clampWindowBoundsFn = mod.clampWindowBounds;
      }
    }
  } catch (err) {
    console.warn('[desktop] Failed to load bounds-clamp.js:', err);
  }
}

// Always keep native resizable/movable unlocked so Windows DWM and Taskbar live previews never jam.
function syncWindowLockState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.setResizable(true); } catch { }
  if (typeof mainWindow.setMovable === 'function') {
    try { mainWindow.setMovable(true); } catch { }
  }
}

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const fs = isDesktopFullscreenActive();
  mainWindow.webContents.send('mathglass:window-state', {
    maximized: !fs && isFullOrMaximized(),
    fullscreen: fs,
    snapped: Boolean(snapManager.getCurrentZone()),
    snapZone: snapManager.getCurrentZone(),
    alwaysOnTop: pinManager.isPinned(),
  });
}

function clampToNearestDisplay(bounds) {
  const display = screen.getDisplayMatching(bounds);
  return clampWindowBoundsFn(bounds, display);
}

function createWindow() {
  const iconPath = ['icon256.png', 'icon128.png']
    .map(name => resolveWebAsset('icons', name))
    .find(p => fs.existsSync(p));
  const wa = screen.getPrimaryDisplay()?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
  const initW = Math.min(wa.width, Math.max(580, Math.min(920, wa.width - 24)));
  const initH = Math.min(wa.height, Math.max(420, Math.min(700, wa.height - 24)));
  const initX = Math.round(wa.x + Math.max(0, (wa.width - initW) / 2));
  const initY = Math.round(wa.y + Math.max(0, (wa.height - initH) / 2));

  backdropManager.resetWindowState();
  const win = new BrowserWindow({
    x: initX, y: initY, width: initW, height: initH,
    minWidth: 580, minHeight: 420,
    frame: false, transparent: true, backgroundColor: '#00000000',
    roundedCorners: true, thickFrame: false, hasShadow: false,
    resizable: true, autoHideMenuBar: true, show: false,
    title: 'MathGlass — Επεξεργαστής LaTeX & phpBB',
    icon: iconPath,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  mainWindow = win;

  const ses = win.webContents.session;
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.resourceType === 'image') {
      const headers = { ...details.requestHeaders };
      delete headers.Origin; delete headers.origin; delete headers.Referer; delete headers.referer;
      if (!headers.Accept && !headers.accept) headers.Accept = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';
      callback({ requestHeaders: headers }); return;
    }
    callback({ requestHeaders: details.requestHeaders });
  });
  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.resourceType === 'image') {
      const headers = { ...(details.responseHeaders || {}) };
      headers['cross-origin-resource-policy'] = ['cross-origin'];
      if (!headers['access-control-allow-origin'] && !headers['Access-Control-Allow-Origin']) headers['access-control-allow-origin'] = ['*'];
      callback({ responseHeaders: headers }); return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });

  win.loadFile(resolveWebAsset('popup.html'), { query: { mode: 'desktop' } });

  win.webContents.on('did-finish-load', () => {
    try { win.webContents.setVisualZoomLevelLimits(1, 1); } catch { }
  });

  win.once('ready-to-show', () => {
    applyDesktopBlurState();
    win.show();
    applyDesktopBlurState();
    syncWindowLockState();
    emitWindowState();
    backdropSampler.nudge(120);
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (globalPinRegistered && input.alt && input.shift && !(input.control || input.meta) && input.code === 'KeyP') {
      event.preventDefault();
      return;
    }
    if ((input.control || input.meta) && !input.alt && !input.shift && input.code === 'KeyF') {
      event.preventDefault();
      win.webContents.send('mathglass:shortcut', { code: 'KeyF', key: 'f', ctrlKey: true, altKey: false, shiftKey: false });
      return;
    }
    if ((input.code === 'F11' || input.key === 'F11') && !(input.control || input.meta) && !input.alt && !input.shift) {
      event.preventDefault();
      win.webContents.send('mathglass:shortcut', {
        code: 'F11',
        key: 'F11',
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
      });
      return;
    }
    if ((input.code === 'Enter' || input.code === 'NumpadEnter' || input.key === 'Enter') && input.alt && !input.meta && !input.shift) {
      event.preventDefault();
      win.webContents.send('mathglass:shortcut', {
        code: input.code || 'Enter',
        key: 'Enter',
        ctrlKey: Boolean(input.control),
        altKey: true,
        altGrKey: Boolean(input.control && input.alt),
        shiftKey: false,
      });
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    try {
      const { fileURLToPath } = require('url');
      if (/^file:\/\//i.test(url)) {
        const requested = path.resolve(fileURLToPath(url));
        const guidePath = path.resolve(resolveWebAsset('ai-ocr-guide.html'));
        if (requested === guidePath && fs.existsSync(guidePath)) {
          const guideWin = new BrowserWindow({
            width: 900,
            height: 740,
            minWidth: 540,
            minHeight: 420,
            autoHideMenuBar: true,
            backgroundColor: '#111319',
            title: 'Αναλυτικός Οδηγός AI & OCR — MathGlass',
            icon: iconPath,
            webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
          });
          guideWin.webContents.setWindowOpenHandler(({ url: extUrl }) => {
            if (/^https?:\/\//i.test(extUrl)) shell.openExternal(extUrl);
            return { action: 'deny' };
          });
          guideWin.loadFile(guidePath);
        }
      }
    } catch { }
    return { action: 'deny' };
  });

  const onStateChange = () => {
    syncWindowLockState();
    emitWindowState();
    applyDesktopBlurState();
  };
  win.on('maximize', () => {
    if (isDesktopFullscreenActive()) return;
    workAreaMaximized = true;
    const cur = win.getBounds();
    const wa = screen.getDisplayMatching(cur)?.workArea;
    if (wa && (cur.width > wa.width || cur.height > wa.height || cur.x < wa.x || cur.y < wa.y)) {
      clampingMaximizeBounds = true;
      try { win.setBounds(wa, false); } finally { clampingMaximizeBounds = false; }
    }
    onStateChange();
  });
  win.on('unmaximize', () => {
    if (!clampingMaximizeBounds) workAreaMaximized = false;
    onStateChange();
  });
  win.on('enter-full-screen', () => {
    desktopFullscreen = true;
    workAreaMaximized = false;
    const display = screen.getDisplayMatching(win.getBounds());
    if (display?.bounds) {
      try { win.setBounds(display.bounds, false); } catch { }
    }
    syncDesktopTaskbar();
    onStateChange();
  });
  win.on('leave-full-screen', () => {
    desktopFullscreen = false;
    snapManager.clearPreFullscreenState?.();
    syncDesktopTaskbar();
    onStateChange();
  });
  win.on('moved', () => {
    headerBlurManager.syncPosition();
    backdropSampler.nudge(180);
  });
  win.on('resized', () => {
    applyDesktopBlurState();
  });
  win.on('will-resize', event => { if (isFullOrMaximized()) event.preventDefault(); });
  win.on('will-move', (event, newBounds) => {
    if (isFullOrMaximized()) { event.preventDefault(); return; }
    const clamped = clampToNearestDisplay(newBounds);
    if (clamped.x !== newBounds.x || clamped.y !== newBounds.y) {
      event.preventDefault();
      win.setBounds(clamped, false);
    }
  });
  win.on('blur', () => {
    backdropManager.restoreTaskbar();
    if (pinManager.isPinned()) pinManager.scheduleBlurReinforcement();
  });
  win.on('focus', () => {
    syncDesktopTaskbar();
    if (pinManager.isPinned()) pinManager.applyAggressive(false);
    headerBlurManager.syncPosition();
    backdropSampler.nudge(150);
  });
  win.on('minimize', () => {
    backdropManager.restoreTaskbar();
    headerBlurManager.hide();
  });
  win.on('hide', () => {
    backdropManager.restoreTaskbar();
    headerBlurManager.hide();
  });
  win.on('show', () => {
    applyDesktopBlurState();
    syncDesktopTaskbar();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
    headerBlurManager.syncPosition();
  });
  win.on('restore', () => {
    applyDesktopBlurState();
    syncWindowLockState();
    syncDesktopTaskbar();
    emitWindowState();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
    headerBlurManager.syncPosition();
  });
  win.on('always-on-top-changed', (_e, isOnTop) => {
    if (pinManager.isReasserting()) return;
    if (pinManager.isPinned() && !isOnTop) {
      pinManager.applyAggressive(true);
      headerBlurManager.syncPosition();
      return;
    }
    emitWindowState();
    headerBlurManager.syncPosition();
  });
  win.on('closed', () => {
    if (mainWindow !== win) return;
    desktopFullscreen = false;
    backdropManager.restoreTaskbar();
    headerBlurManager.destroy();
    pinManager.reset();
    snapManager.destroyPreview();
    snapManager.clearCurrentZone();
    snapManager.clearPreFullscreenState?.();
    backdropSampler.stop();
    resetDragSession();
    mainWindow = null;
  });
}

resetDragSession = registerDesktopIpcHandlers({
  ipcMain,
  screen,
  dialog,
  pathToFileURL,
  getMainWindow: () => mainWindow,
  isFullOrMaximized,
  isDesktopFullscreenActive,
  setWorkAreaMaximized,
  syncWindowLockState,
  emitWindowState,
  clampToNearestDisplay,
  clampWindowBoundsFn: () => clampWindowBoundsFn,
  pinManager,
  snapManager,
  applyDesktopBlurState,
  headerBlurManager,
  backdropSampler,
  openForumWindow: url => forumController.openForumWindow(url),
  toggleForumWindow: url => forumController.toggleForumWindow(url),
  getSharedPrefs: keys => forumController.getSharedPrefs(keys),
  syncSharedPrefs: patch => forumController.syncSharedPrefs(patch, 'desktop'),
  desktopUpdater,
});

if (gotSingleInstanceLock) {
  app.on('second-instance', (_event, argv) => {
    const forumUrl = extractForumArgUrl(argv);
    if (forumUrl) {
      forumController.openForumWindow(forumUrl);
      return;
    }
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
  });

  app.whenReady().then(async () => {
    await loadBoundsClamp();
    Menu.setApplicationMenu(null);
    createWindow();
    const initialForumUrl = extractForumArgUrl(process.argv);
    if (initialForumUrl) {
      forumController.openForumWindow(initialForumUrl);
    }
    try {
      globalPinRegistered = globalShortcut.register('Alt+Shift+P', () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        pinManager.setPinned(!pinManager.isPinned(), { fromGlobalShortcut: true });
      });
    } catch {
      globalPinRegistered = false;
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('will-quit', () => {
    forumController.destroy();
    backdropManager.restoreTaskbar();
    headerBlurManager.destroy();
    pinManager.clearTimers();
    snapManager.destroyPreview();
    backdropSampler.stop();
    try { globalShortcut.unregisterAll(); } catch { }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
