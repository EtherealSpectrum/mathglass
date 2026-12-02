const { app, BrowserWindow, ipcMain, Menu, shell, globalShortcut, screen, desktopCapturer, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { createPinManager } = require('./pin-manager');
const { createSnapManager } = require('./snap-manager');
const { registerDesktopIpcHandlers } = require('./ipc-handlers');
const { createBackdropManager } = require('./backdrop-manager');
const { createHeaderBlurManager } = require('./header-blur-manager');
const { createBackdropSampler } = require('./backdrop-sampler');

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
let clampingMaximizeBounds = false;
let globalPinRegistered = false;
let clampWindowBoundsFn = b => b;
let resetDragSession = () => { };
const backdropManager = createBackdropManager({ platform: process.platform });

function setWorkAreaMaximized(flag) {
  workAreaMaximized = Boolean(flag);
}

function isFullOrMaximized() {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && (workAreaMaximized || mainWindow.isMaximized() || mainWindow.isFullScreen()));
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

let externalFullscreenActive = false;
let fullscreenMonitorTimer = null;

function isDesktopFullscreenActive() {
  const winFs = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  return winFs || externalFullscreenActive;
}

function stopFullscreenMonitor() {
  if (fullscreenMonitorTimer) {
    clearInterval(fullscreenMonitorTimer);
    fullscreenMonitorTimer = null;
  }
}

function getIgnoredDisplayHwnds() {
  const hwnd = headerBlurManager.getHwnd();
  return hwnd ? [hwnd] : [];
}

function syncFullscreenTaskbarState() {
  if (process.platform !== 'win32') return;
  const shouldHide = Boolean(
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    !mainWindow.isMinimized() &&
    isDesktopFullscreenActive()
  );
  backdropManager.syncFullscreenTaskbar(mainWindow, shouldHide);
}

function checkExternalFullscreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const detected = backdropManager.isDisplayFullscreen(mainWindow, getIgnoredDisplayHwnds());
  if (detected !== externalFullscreenActive) {
    externalFullscreenActive = detected;
    emitWindowState();
    applyDesktopBlurState();
    return;
  }
  syncFullscreenTaskbarState();
}

function syncFullscreenMonitor() {
  const shouldWatch = Boolean(
    process.platform === 'win32' &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    !mainWindow.isMinimized()
  );
  if (shouldWatch) {
    if (!fullscreenMonitorTimer) {
      fullscreenMonitorTimer = setInterval(checkExternalFullscreen, 250);
    }
  } else {
    stopFullscreenMonitor();
    if (externalFullscreenActive) externalFullscreenActive = false;
    backdropManager.restoreTaskbar();
  }
}

function applyDesktopBlurState(nextState) {
  const cornerRound = !isFullOrMaximized() && !snapManager.getCurrentZone();
  if (process.platform === 'win32' && mainWindow && !mainWindow.isDestroyed()) {
    externalFullscreenActive = backdropManager.isDisplayFullscreen(mainWindow, getIgnoredDisplayHwnds());
  }
  const fullscreen = isDesktopFullscreenActive();
  backdropManager.apply(mainWindow, { ...(nextState || {}), cornerRound, fullscreen });
  headerBlurManager.sync();
  syncFullscreenMonitor();
  syncFullscreenTaskbarState();
  backdropSampler.nudge(0);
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

// Keep native resizable/movable unlocked so Windows DWM maximize/unmaximize never jams.
function syncWindowLockState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try { mainWindow.setResizable(true); } catch { }
  if (typeof mainWindow.setMovable === 'function') {
    try { mainWindow.setMovable(true); } catch { }
  }
}

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('mathglass:window-state', {
    maximized: isFullOrMaximized(),
    fullscreen: isDesktopFullscreenActive(),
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
    backdropSampler.nudge(0);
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
    if ((input.code === 'F11' || input.key === 'F11') && !input.alt && !input.shift) {
      event.preventDefault();
      win.webContents.send('mathglass:shortcut', {
        code: 'F11',
        key: 'F11',
        ctrlKey: Boolean(input.control || input.meta),
        altKey: false,
        shiftKey: false,
      });
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  const onStateChange = () => {
    syncWindowLockState();
    emitWindowState();
    applyDesktopBlurState();
  };
  win.on('maximize', () => {
    if (!win.isFullScreen()) {
      workAreaMaximized = true;
      const cur = win.getBounds();
      const wa = screen.getDisplayMatching(cur)?.workArea;
      if (wa && (cur.width > wa.width || cur.height > wa.height || cur.x < wa.x || cur.y < wa.y)) {
        clampingMaximizeBounds = true;
        try { win.setBounds(wa, false); } finally { clampingMaximizeBounds = false; }
      }
    }
    onStateChange();
  });
  win.on('unmaximize', () => {
    if (!clampingMaximizeBounds) workAreaMaximized = false;
    onStateChange();
  });
  win.on('enter-full-screen', () => {
    workAreaMaximized = false;
    onStateChange();
  });
  win.on('leave-full-screen', onStateChange);
  win.on('moved', () => {
    checkExternalFullscreen();
    headerBlurManager.syncPosition();
    backdropSampler.nudge(0);
  });
  win.on('resized', () => {
    applyDesktopBlurState();
    backdropSampler.nudge(0);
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
    checkExternalFullscreen();
    if (pinManager.isPinned()) pinManager.scheduleBlurReinforcement();
    headerBlurManager.syncPosition();
    syncFullscreenTaskbarState();
  });
  win.on('focus', () => {
    checkExternalFullscreen();
    if (pinManager.isPinned()) pinManager.applyAggressive(false);
    headerBlurManager.syncPosition();
    syncFullscreenTaskbarState();
    backdropSampler.nudge(0);
  });
  win.on('minimize', () => {
    headerBlurManager.hide();
    syncFullscreenMonitor();
    backdropManager.restoreTaskbar();
  });
  win.on('hide', () => {
    headerBlurManager.hide();
    syncFullscreenMonitor();
    backdropManager.restoreTaskbar();
  });
  win.on('show', () => {
    applyDesktopBlurState();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
    headerBlurManager.syncPosition();
    backdropSampler.nudge(0);
  });
  win.on('restore', () => {
    applyDesktopBlurState();
    syncWindowLockState();
    emitWindowState();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
    headerBlurManager.syncPosition();
    backdropSampler.nudge(0);
  });
  win.on('always-on-top-changed', (_e, isOnTop) => {
    if (pinManager.isReasserting()) return;
    if (pinManager.isPinned() && !isOnTop) {
      pinManager.applyAggressive(true);
      headerBlurManager.syncPosition();
      syncFullscreenTaskbarState();
      return;
    }
    emitWindowState();
    headerBlurManager.syncPosition();
    syncFullscreenTaskbarState();
  });
  win.on('closed', () => {
    if (mainWindow !== win) return;
    stopFullscreenMonitor();
    externalFullscreenActive = false;
    backdropManager.restoreTaskbar();
    headerBlurManager.destroy();
    pinManager.reset();
    snapManager.destroyPreview();
    snapManager.clearCurrentZone();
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
});

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
  });

  app.whenReady().then(async () => {
    await loadBoundsClamp();
    Menu.setApplicationMenu(null);
    createWindow();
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

  app.on('before-quit', () => {
    backdropManager.restoreTaskbar();
  });

  app.on('will-quit', () => {
    stopFullscreenMonitor();
    backdropManager.restoreTaskbar();
    headerBlurManager.destroy();
    pinManager.clearTimers();
    snapManager.destroyPreview();
    backdropSampler.stop();
    try { globalShortcut.unregisterAll(); } catch { }
  });

  process.once('exit', () => {
    try { backdropManager.restoreTaskbar(); } catch { }
  });

  app.on('window-all-closed', () => {
    backdropManager.restoreTaskbar();
    if (process.platform !== 'darwin') app.quit();
  });
}
