const { shell, net } = require('electron');

/**
 * Registers all Electron `ipcMain` channels for window actions, dragging, snapping,
 * display-clamped resizing, external URLs, and proxied image fetches.
 *
 * @param {object} deps
 * @returns {() => void} Reset handler for active drag session state.
 */
function registerDesktopIpcHandlers({
  ipcMain,
  screen,
  dialog,
  pathToFileURL,
  getMainWindow,
  isFullOrMaximized,
  isDesktopFullscreenActive,
  setWorkAreaMaximized,
  syncWindowLockState,
  emitWindowState,
  clampToNearestDisplay,
  clampWindowBoundsFn,
  pinManager,
  snapManager,
  applyDesktopBlurState,
  headerBlurManager,
  backdropSampler,
  openForumWindow,
  toggleForumWindow,
  getSharedPrefs,
  syncSharedPrefs,
  desktopUpdater,
}) {
  let dragSession = null;

  ipcMain.on('mathglass:set-blur', (_e, payload) => {
    if (payload && typeof payload === 'object') applyDesktopBlurState?.(payload);
  });

  ipcMain.on('mathglass:set-sampler-config', (_e, cfg) => {
    if (cfg && typeof cfg === 'object') backdropSampler?.updateConfig?.(cfg);
  });

  ipcMain.on('mathglass:win-action', (_e, action) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') snapManager.applyZone('maximize');
    else if (action === 'fullscreen') snapManager.toggleFullscreen();
    else if (action === 'pin') pinManager.setPinned(!pinManager.isPinned());
    else if (action === 'close') win.close();
  });

  ipcMain.on('mathglass:drag-start', () => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getBounds();
    dragSession = {
      grabDx: cursor.x - bounds.x,
      grabDy: cursor.y - bounds.y,
      startCursorX: cursor.x,
      startCursorY: cursor.y,
      lastCursorX: cursor.x,
      lastCursorY: cursor.y,
      lastSampleAt: Date.now(),
      startBounds: bounds,
      snappedOnStart: Boolean(snapManager.getCurrentZone()),
      maxOnStart: isFullOrMaximized(),
      hoveredZone: null,
      activeDisplay: screen.getDisplayNearestPoint(cursor),
    };
  });

  ipcMain.on('mathglass:drag-move', () => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || !dragSession) return;
    const cursor = screen.getCursorScreenPoint();
    const now = Date.now();
    const dt = Math.max(8, now - dragSession.lastSampleAt);
    const vx = (cursor.x - dragSession.lastCursorX) / dt;
    const vy = (cursor.y - dragSession.lastCursorY) / dt;
    dragSession.lastCursorX = cursor.x;
    dragSession.lastCursorY = cursor.y;
    dragSession.lastSampleAt = now;

    if (dragSession.maxOnStart || dragSession.snappedOnStart) {
      if (Math.hypot(cursor.x - dragSession.startCursorX, cursor.y - dragSession.startCursorY) < 6) return;
      const pre = snapManager.getPreSnapBounds();
      const targetW = Math.max(480, pre?.width || 920);
      const targetH = Math.max(400, pre?.height || 700);
      const ratioX = dragSession.startBounds.width > 0
        ? Math.max(0.1, Math.min(0.9, dragSession.grabDx / dragSession.startBounds.width))
        : 0.5;
      dragSession.grabDx = Math.round(targetW * ratioX);
      dragSession.grabDy = Math.min(Math.max(dragSession.grabDy, 10), 34);
      dragSession.maxOnStart = false;
      dragSession.snappedOnStart = false;
      snapManager.clearCurrentZone();

      if (isDesktopFullscreenActive?.()) {
        snapManager.exitFullscreen?.({ restoreBounds: false });
      } else if (isFullOrMaximized()) {
        setWorkAreaMaximized?.(false);
        try { win.setResizable(true); } catch { }
        if (typeof win.setMovable === 'function') try { win.setMovable(true); } catch { }
        if (win.isMaximized()) win.unmaximize();
      }
      try { win.setMinimumSize(480, 400); } catch { }
      dragSession.startBounds = clampToNearestDisplay({
        x: Math.round(cursor.x - dragSession.grabDx),
        y: Math.round(cursor.y - dragSession.grabDy),
        width: targetW,
        height: targetH,
      });
      win.setBounds(dragSession.startBounds, false);
      syncWindowLockState();
      emitWindowState();
    }

    const nextBounds = clampToNearestDisplay({
      x: Math.round(cursor.x - dragSession.grabDx),
      y: Math.round(cursor.y - dragSession.grabDy),
      width: dragSession.startBounds.width,
      height: dragSession.startBounds.height,
    });
    win.setBounds(nextBounds, false);
    headerBlurManager?.syncPosition?.();
    backdropSampler?.nudge?.(180);

    const display = screen.getDisplayNearestPoint(cursor);
    const wa = display?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
    const zone = snapManager.detectSnapZoneFromCursor(cursor, wa, vx, vy);
    dragSession.hoveredZone = zone;
    dragSession.activeDisplay = display;
    if (zone) snapManager.showPreview(zone, wa);
    else snapManager.hidePreview();
  });

  ipcMain.on('mathglass:drag-end', () => {
    if (!dragSession) { snapManager.hidePreview(); return; }
    const { hoveredZone, activeDisplay } = dragSession;
    dragSession = null;
    snapManager.hidePreview();
    if (hoveredZone) snapManager.applyZone(hoveredZone, activeDisplay);
    headerBlurManager?.syncPosition?.();
    backdropSampler?.nudge?.(120);
  });

  ipcMain.on('mathglass:snap-zone', (_e, zone) => {
    snapManager.hidePreview();
    if (typeof zone === 'string' && snapManager.SNAP_LABELS[zone]) snapManager.applyZone(zone);
  });

  ipcMain.on('mathglass:resize-bounds', (_e, bounds) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || isFullOrMaximized() || !bounds || typeof bounds !== 'object') return;
    if (snapManager.getCurrentZone()) {
      snapManager.clearCurrentZone();
      try { win.setMinimumSize(480, 400); } catch { }
      emitWindowState();
    }
    const x = Math.round(Number(bounds.x));
    const y = Math.round(Number(bounds.y));
    const width = Math.max(480, Math.round(Number(bounds.width)));
    const height = Math.max(400, Math.round(Number(bounds.height)));
    if ([x, y, width, height].every(Number.isFinite)) {
      win.setBounds(clampToNearestDisplay({ x, y, width, height }), false);
      headerBlurManager?.syncPosition?.();
      backdropSampler?.nudge?.(180);
    }
  });

  ipcMain.on('mathglass:set-window-size', (_e, opts) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed() || !opts || typeof opts !== 'object') return;
    if (opts.maximize) {
      if (!isFullOrMaximized()) snapManager.applyZone('maximize');
      return;
    }
    if (isDesktopFullscreenActive?.()) {
      snapManager.exitFullscreen?.({ restoreBounds: false });
    } else if (isFullOrMaximized()) {
      setWorkAreaMaximized?.(false);
      try { win.setResizable(true); } catch { }
      if (typeof win.setMovable === 'function') try { win.setMovable(true); } catch { }
      if (win.isMaximized()) win.unmaximize();
    }
    const display = screen.getDisplayMatching(win.getBounds());
    const wa = display?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
    const targetW = Math.min(wa.width, Math.max(480, Math.round(Number(opts.width) || 920)));
    const targetH = Math.min(wa.height, Math.max(400, Math.round(Number(opts.height) || 700)));
    const x = Math.round(wa.x + Math.max(0, (wa.width - targetW) / 2));
    const y = Math.round(wa.y + Math.max(0, (wa.height - targetH) / 2));
    win.setBounds(clampWindowBoundsFn()({ x, y, width: targetW, height: targetH }, display), true);
    syncWindowLockState();
    emitWindowState();
    applyDesktopBlurState?.();
  });

  ipcMain.handle('mathglass:get-bounds', () => {
    const win = getMainWindow();
    return win && !win.isDestroyed() ? win.getBounds() : null;
  });

  ipcMain.handle('mathglass:get-state', () => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return { maximized: false, fullscreen: false, snapped: false, snapZone: null, alwaysOnTop: false };
    const fs = Boolean(isDesktopFullscreenActive?.());
    return {
      maximized: !fs && isFullOrMaximized(),
      fullscreen: fs,
      snapped: Boolean(snapManager.getCurrentZone()),
      snapZone: snapManager.getCurrentZone(),
      alwaysOnTop: pinManager.isPinned(),
    };
  });

  ipcMain.on('mathglass:open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  ipcMain.on('mathglass:open-forum', (_e, url) => {
    openForumWindow?.(typeof url === 'string' ? url : undefined);
  });

  ipcMain.on('mathglass:toggle-forum', (_e, url) => {
    toggleForumWindow?.(typeof url === 'string' ? url : undefined);
  });

  ipcMain.handle('mathglass:get-shared-prefs', (_e, keys) => {
    return getSharedPrefs?.(keys) || {};
  });

  ipcMain.on('mathglass:sync-shared-prefs', (_e, patch) => {
    if (patch && typeof patch === 'object') syncSharedPrefs?.(patch);
  });

  ipcMain.handle('mathglass:fetch-image-data-url', async (_e, rawUrl) => {
    if (typeof rawUrl !== 'string' || !/^https?:\/\//i.test(rawUrl)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const fetchFn = (net && typeof net.fetch === 'function') ? net.fetch.bind(net) : fetch;
      const res = await fetchFn(rawUrl, {
        signal: controller.signal,
        referrerPolicy: 'no-referrer',
        redirect: 'follow',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'User-Agent': 'Mozilla/5.0 MathGlass-Desktop',
        },
      });
      if (!res.ok) return null;
      let ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const ab = await res.arrayBuffer();
      if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) return null;
      const buf = Buffer.from(ab);
      if (!ct || ct === 'application/octet-stream' || ct === 'binary/octet-stream') {
        if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) ct = 'image/png';
        else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ct = 'image/jpeg';
        else if (buf.subarray(0, 4).toString('ascii') === 'GIF8') ct = 'image/gif';
        else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') ct = 'image/webp';
        else if (buf.subarray(0, 2).toString('ascii') === 'BM') ct = 'image/bmp';
        else if (/<svg[\s>]/i.test(buf.subarray(0, 256).toString('utf8'))) ct = 'image/svg+xml';
        else if (/\.jpe?g(?:$|[?#])/i.test(rawUrl)) ct = 'image/jpeg';
        else if (/\.webp(?:$|[?#])/i.test(rawUrl)) ct = 'image/webp';
        else if (/\.gif(?:$|[?#])/i.test(rawUrl)) ct = 'image/gif';
        else if (/\.svg(?:$|[?#])/i.test(rawUrl)) ct = 'image/svg+xml';
        else if (/\.png(?:$|[?#])/i.test(rawUrl)) ct = 'image/png';
      }
      if (!ct || !ct.startsWith('image/')) return null;
      return `data:${ct};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  });

  ipcMain.handle('mathglass:pick-local-image', async () => {
    if (!dialog || typeof dialog.showOpenDialog !== 'function') return '';
    const win = getMainWindow();
    try {
      const res = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, {
        title: 'Επιλογή τοπικής εικόνας',
        properties: ['openFile'],
        filters: [
          { name: 'Εικόνες', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] },
        ],
      });
      if (res.canceled || !res.filePaths?.[0]) return '';
      const fp = res.filePaths[0];
      return typeof pathToFileURL === 'function' ? pathToFileURL(fp).href : `file:///${fp.replace(/\\/g, '/').replace(/ /g, '%20')}`;
    } catch {
      return '';
    }
  });

  ipcMain.handle('mathglass:get-update-capabilities', () => {
    return desktopUpdater?.getUpdateCapabilities?.() || { supported: false, isPortable: false, canAutoUpdateInPlace: false };
  });

  ipcMain.handle('mathglass:download-and-install-update', (_e, payload) => {
    if (!desktopUpdater?.downloadAndInstallUpdate) {
      throw new Error('Δεν είναι διαθέσιμος ο ενσωματωμένος updater Desktop.');
    }
    return desktopUpdater.downloadAndInstallUpdate(payload);
  });

  return () => { dragSession = null; };
}

module.exports = { registerDesktopIpcHandlers };
