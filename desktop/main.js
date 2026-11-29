const { app, BrowserWindow, ipcMain, Menu, shell, globalShortcut, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { createPinManager } = require('./pin-manager');
const { createSnapManager } = require('./snap-manager');
const { registerDesktopIpcHandlers } = require('./ipc-handlers');
const { createBackdropManager } = require('./backdrop-manager');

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
let globalPinRegistered = false;
let clampWindowBoundsFn = b => b;
let resetDragSession = () => { };
const backdropManager = createBackdropManager({ platform: process.platform });

function applyDesktopBlurState(nextState) {
  backdropManager.apply(mainWindow, nextState, {
    onNeedPlainSwap: swapWindowWithoutAcrylic,
  });
}

function swapWindowWithoutAcrylic() {
  if (!mainWindow || mainWindow.isDestroyed()) { backdropManager.setSwapping(false); return; }
  const oldWin = mainWindow;
  createWindow({
    restoreBounds: oldWin.getBounds(),
    restoreMax: oldWin.isMaximized(),
    restoreFull: oldWin.isFullScreen(),
    restorePinned: pinManager.isPinned(),
    restoreSnapZone: snapManager.getCurrentZone(),
    restoreFocus: oldWin.isFocused(),
    swapFromWindow: oldWin,
  });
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

function isFullOrMaximized() {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && (mainWindow.isMaximized() || mainWindow.isFullScreen()));
}

function syncWindowLockState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const locked = isFullOrMaximized();
  try { mainWindow.setResizable(!locked); } catch { }
  if (typeof mainWindow.setMovable === 'function') {
    try { mainWindow.setMovable(!locked); } catch { }
  }
}

const pinManager = createPinManager({
  getWindow: () => mainWindow,
  onStateChange: () => emitWindowState(),
});

const snapManager = createSnapManager({
  BrowserWindow,
  screen,
  getWindow: () => mainWindow,
  isFullOrMaximized,
  syncWindowLockState,
  emitWindowState: () => emitWindowState(),
});

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('mathglass:window-state', {
    maximized: isFullOrMaximized(),
    snapped: Boolean(snapManager.getCurrentZone()),
    snapZone: snapManager.getCurrentZone(),
    alwaysOnTop: pinManager.isPinned(),
  });
}

function clampToNearestDisplay(bounds) {
  const display = screen.getDisplayMatching(bounds);
  return clampWindowBoundsFn(bounds, display);
}

function createWindow(opts = {}) {
  const iconCandidate = resolveWebAsset('icons', 'icon128.png');
  const iconPath = fs.existsSync(iconCandidate) ? iconCandidate : undefined;
  const wa = screen.getPrimaryDisplay()?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
  const rb = opts.restoreBounds;
  const initW = rb ? rb.width : Math.min(wa.width, Math.max(580, Math.min(920, wa.width - 24)));
  const initH = rb ? rb.height : Math.min(wa.height, Math.max(420, Math.min(700, wa.height - 24)));
  const initX = rb ? rb.x : Math.round(wa.x + Math.max(0, (wa.width - initW) / 2));
  const initY = rb ? rb.y : Math.round(wa.y + Math.max(0, (wa.height - initH) / 2));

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
    if (opts.restoreFull) win.setFullScreen(true);
    else if (opts.restoreMax) win.maximize();
    else if (opts.restoreSnapZone) snapManager.applyZone(opts.restoreSnapZone);
    if (opts.restorePinned) pinManager.setPinned(true);
    if (opts.restoreFocus === false) win.showInactive();
    else win.show();
    syncWindowLockState();
    emitWindowState();
    if (opts.swapFromWindow && !opts.swapFromWindow.isDestroyed()) opts.swapFromWindow.destroy();
    backdropManager.setSwapping(false);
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
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  const onLockStateChange = () => { syncWindowLockState(); emitWindowState(); applyDesktopBlurState(); };
  win.on('maximize', onLockStateChange);
  win.on('unmaximize', onLockStateChange);
  win.on('enter-full-screen', onLockStateChange);
  win.on('leave-full-screen', onLockStateChange);
  win.on('will-resize', event => { if (isFullOrMaximized()) event.preventDefault(); });
  win.on('will-move', (event, newBounds) => {
    if (isFullOrMaximized()) { event.preventDefault(); return; }
    const clamped = clampToNearestDisplay(newBounds);
    if (clamped.x !== newBounds.x || clamped.y !== newBounds.y) {
      event.preventDefault();
      win.setBounds(clamped, false);
    }
  });
  win.on('blur', () => { if (pinManager.isPinned()) pinManager.scheduleBlurReinforcement(); });
  win.on('focus', () => { if (pinManager.isPinned()) pinManager.applyAggressive(false); });
  win.on('show', () => {
    applyDesktopBlurState();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
  });
  win.on('restore', () => {
    applyDesktopBlurState();
    syncWindowLockState();
    emitWindowState();
    if (pinManager.isPinned()) pinManager.applyAggressive(true);
  });
  win.on('always-on-top-changed', (_e, isOnTop) => {
    if (pinManager.isReasserting()) return;
    if (pinManager.isPinned() && !isOnTop) { pinManager.applyAggressive(true); return; }
    emitWindowState();
  });
  win.on('closed', () => {
    if (mainWindow !== win) return;
    pinManager.reset();
    snapManager.destroyPreview();
    snapManager.clearCurrentZone();
    resetDragSession();
    mainWindow = null;
  });
}

resetDragSession = registerDesktopIpcHandlers({
  ipcMain,
  screen,
  getMainWindow: () => mainWindow,
  isFullOrMaximized,
  syncWindowLockState,
  emitWindowState,
  clampToNearestDisplay,
  clampWindowBoundsFn: () => clampWindowBoundsFn,
  pinManager,
  snapManager,
  applyDesktopBlurState,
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

  app.on('will-quit', () => {
    pinManager.clearTimers();
    snapManager.destroyPreview();
    try { globalShortcut.unregisterAll(); } catch { }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
