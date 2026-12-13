const SNAP_LABELS = {
  left: 'Μισό Αριστερά (1/2)',
  right: 'Μισό Δεξιά (1/2)',
  'top-left': 'Πάνω Αριστερά (1/4)',
  'bottom-left': 'Κάτω Αριστερά (1/4)',
  'top-right': 'Πάνω Δεξιά (1/4)',
  'bottom-right': 'Κάτω Δεξιά (1/4)',
  maximize: 'Μεγιστοποίηση',
};

function getSnapTargetRect(zone, wa) {
  if (!zone || !wa) return null;
  const halfW = Math.floor(wa.width / 2);
  const rightW = wa.width - halfW;
  const halfH = Math.floor(wa.height / 2);
  const botH = wa.height - halfH;
  switch (zone) {
    case 'left': return { x: wa.x, y: wa.y, width: halfW, height: wa.height };
    case 'right': return { x: wa.x + halfW, y: wa.y, width: rightW, height: wa.height };
    case 'top-left': return { x: wa.x, y: wa.y, width: halfW, height: halfH };
    case 'bottom-left': return { x: wa.x, y: wa.y + halfH, width: halfW, height: botH };
    case 'top-right': return { x: wa.x + halfW, y: wa.y, width: rightW, height: halfH };
    case 'bottom-right': return { x: wa.x + halfW, y: wa.y + halfH, width: rightW, height: botH };
    case 'maximize': return { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
    default: return null;
  }
}

function detectSnapZoneFromCursor(cursor, wa, vx = 0, vy = 0) {
  const leftThresh = vx < -0.5 ? 24 : 12;
  const rightThresh = vx > 0.5 ? 24 : 12;
  const topThresh = vy < -0.5 ? 18 : 10;

  const atLeft = cursor.x <= wa.x + leftThresh;
  const atRight = cursor.x >= wa.x + wa.width - rightThresh;
  const atTop = cursor.y <= wa.y + topThresh;

  const cornerY = Math.min(180, Math.round(wa.height * 0.28));
  const cornerX = Math.min(220, Math.round(wa.width * 0.20));

  if (atLeft) {
    if (cursor.y <= wa.y + cornerY) return 'top-left';
    if (cursor.y >= wa.y + wa.height - cornerY) return 'bottom-left';
    return 'left';
  }
  if (atRight) {
    if (cursor.y <= wa.y + cornerY) return 'top-right';
    if (cursor.y >= wa.y + wa.height - cornerY) return 'bottom-right';
    return 'right';
  }
  if (atTop) {
    if (cursor.x <= wa.x + cornerX) return 'top-left';
    if (cursor.x >= wa.x + wa.width - cornerX) return 'top-right';
    return 'maximize';
  }
  return null;
}

/**
 * Manages Electron Aero-Snap preview overlay and classic maximize/restore snap zones.
 *
 * @param {{ BrowserWindow: typeof Electron.BrowserWindow, screen: Electron.Screen, getWindow: () => Electron.BrowserWindow | null, isFullOrMaximized: () => boolean, syncWindowLockState: () => void, emitWindowState: () => void }} deps
 * @returns {object} Snap manager API.
 */
function createSnapManager({ BrowserWindow, screen, getWindow, isFullOrMaximized, syncWindowLockState, emitWindowState, setWorkAreaMaximized, onFullscreenChange }) {
  let snapPreviewWindow = null;
  let currentSnapZone = null;
  let preSnapBounds = null;
  let preFullscreenState = null;

  function ensurePreviewWindow() {
    if (snapPreviewWindow && !snapPreviewWindow.isDestroyed()) return snapPreviewWindow;
    snapPreviewWindow = new BrowserWindow({
      frame: false,
      transparent: true,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      show: false,
      alwaysOnTop: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    try { snapPreviewWindow.setIgnoreMouseEvents(true, { forward: true }); } catch { }
    const previewHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{width:100%;height:100%;background:transparent;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
      .box{position:fixed;inset:6px;border-radius:14px;border:2px solid rgba(139,123,255,0.9);background:rgba(139,123,255,0.16);display:flex;align-items:flex-end;justify-content:flex-start;padding:12px 14px}
      .tag{padding:4px 10px;border-radius:6px;background:rgba(15,18,25,0.82);color:#f3f5f8;font-size:12px;font-weight:600;border:1px solid rgba(255,255,255,0.14)}
    </style></head><body><div class="box"><span class="tag" id="t"></span></div></body></html>`;
    snapPreviewWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(previewHtml));
    snapPreviewWindow._lastZone = null;
    snapPreviewWindow.on('closed', () => { snapPreviewWindow = null; });
    return snapPreviewWindow;
  }

  function showPreview(zone, wa) {
    const rect = getSnapTargetRect(zone, wa);
    if (!rect) { hidePreview(); return; }
    const pWin = ensurePreviewWindow();
    pWin.setBounds(rect, false);
    if (pWin._lastZone !== zone) {
      pWin._lastZone = zone;
      const label = SNAP_LABELS[zone] || '';
      pWin.webContents.executeJavaScript(`document.getElementById('t').textContent = ${JSON.stringify(label)};`).catch(() => { });
    }
    if (!pWin.isVisible()) {
      try { pWin.setAlwaysOnTop(true, 'floating'); } catch { }
      if (typeof pWin.showInactive === 'function') pWin.showInactive();
      else pWin.show();
      const mainWin = getWindow();
      if (mainWin && !mainWin.isDestroyed() && typeof mainWin.moveTop === 'function') {
        try { mainWin.moveTop(); } catch { }
      }
    }
  }

  function hidePreview() {
    if (!snapPreviewWindow || snapPreviewWindow.isDestroyed()) return;
    snapPreviewWindow._lastZone = null;
    if (snapPreviewWindow.isVisible()) {
      try { snapPreviewWindow.hide(); } catch { }
    }
  }

  function exitFullscreen({ restoreBounds = true } = {}) {
    const win = getWindow();
    if (!win || win.isDestroyed()) {
      preFullscreenState = null;
      return;
    }
    const prev = preFullscreenState;
    preFullscreenState = null;
    if (typeof win.setFullScreen === 'function' && win.isFullScreen?.()) {
      win.setFullScreen(false);
    }
    onFullscreenChange?.(false);

    if (restoreBounds) {
      if (prev?.wasSnapped && prev.snapZone) {
        applyZone(prev.snapZone);
        return;
      }
      if (prev?.wasMaximized) {
        try { win.setResizable(true); } catch { }
        win.maximize();
        setWorkAreaMaximized?.(true);
        const cur = win.getBounds();
        const wa = screen.getDisplayMatching(cur)?.workArea;
        if (wa && (cur.width > wa.width || cur.height > wa.height || cur.x < wa.x || cur.y < wa.y)) {
          win.setBounds(wa, false);
        }
      } else {
        const restoreRect = prev?.bounds || preSnapBounds;
        setWorkAreaMaximized?.(false);
        if (win.isMaximized?.()) win.unmaximize();
        if (restoreRect && typeof win.setBounds === 'function') {
          win.setBounds(restoreRect, true);
        }
      }
    }
    syncWindowLockState();
    emitWindowState();
  }

  function toggleFullscreen() {
    const win = getWindow();
    if (!win || win.isDestroyed()) return false;
    const isCurrentlyFs = Boolean(win.isFullScreen?.() || preFullscreenState?.active);
    if (isCurrentlyFs) {
      exitFullscreen({ restoreBounds: true });
      return false;
    }

    hidePreview();
    const wasMaximized = Boolean(isFullOrMaximized() && !win.isFullScreen?.());
    const wasSnapped = Boolean(currentSnapZone);
    const snapZone = currentSnapZone;
    const bounds = (!wasMaximized && !wasSnapped) ? win.getBounds() : preSnapBounds;
    if (!wasMaximized && !wasSnapped) preSnapBounds = bounds;
    preFullscreenState = { active: true, wasMaximized, wasSnapped, snapZone, bounds };

    currentSnapZone = null;
    setWorkAreaMaximized?.(false);
    try { win.setMinimumSize(480, 400); } catch { }
    try { win.setResizable(true); } catch { }
    if (typeof win.setMovable === 'function') try { win.setMovable(true); } catch { }

    const display = screen.getDisplayMatching(win.getBounds());
    if (typeof win.setFullScreen === 'function') win.setFullScreen(true);
    if (display?.bounds && typeof win.setBounds === 'function') {
      try { win.setBounds(display.bounds, false); } catch { }
    }
    onFullscreenChange?.(true);
    syncWindowLockState();
    emitWindowState();
    return true;
  }

  function applyZone(zone, displayHint) {
    const win = getWindow();
    if (!win || win.isDestroyed() || !zone) return;

    if (zone === 'maximize') {
      if (win.isFullScreen?.() || preFullscreenState?.active) {
        exitFullscreen({ restoreBounds: true });
        return;
      }
      if (isFullOrMaximized()) {
        setWorkAreaMaximized?.(false);
        try { win.setResizable(true); } catch { }
        if (typeof win.setMovable === 'function') try { win.setMovable(true); } catch { }
        if (win.isMaximized()) win.unmaximize();
        currentSnapZone = null;
        const restoreRect = preSnapBounds;
        if (restoreRect && typeof win.setBounds === 'function') {
          if (!win.isMaximized()) {
            win.setBounds(restoreRect, true);
          }
          setTimeout(() => {
            if (win.isDestroyed() || isFullOrMaximized()) return;
            const cur = win.getBounds();
            const wa = screen.getDisplayMatching(cur)?.workArea;
            if (wa && cur.width >= wa.width - 4 && cur.height >= wa.height - 4) {
              win.setBounds(restoreRect, true);
              emitWindowState();
            }
          }, 40);
        }
      } else {
        if (!currentSnapZone && !isFullOrMaximized()) preSnapBounds = win.getBounds();
        currentSnapZone = null;
        try { win.setResizable(true); } catch { }
        win.maximize();
        setWorkAreaMaximized?.(true);
        const cur = win.getBounds();
        const wa = (displayHint || screen.getDisplayMatching(cur))?.workArea;
        if (wa && (cur.width > wa.width || cur.height > wa.height || cur.x < wa.x || cur.y < wa.y)) {
          win.setBounds(wa, false);
        }
      }
      syncWindowLockState();
      emitWindowState();
      return;
    }

    const display = displayHint || screen.getDisplayMatching(win.getBounds());
    const wa = display?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
    const rect = getSnapTargetRect(zone, wa);
    if (!rect) return;

    if (win.isFullScreen?.() || preFullscreenState?.active) {
      preFullscreenState = null;
      if (typeof win.setFullScreen === 'function' && win.isFullScreen?.()) win.setFullScreen(false);
      onFullscreenChange?.(false);
    }

    if (!currentSnapZone && !isFullOrMaximized()) preSnapBounds = win.getBounds();
    currentSnapZone = null;
    setWorkAreaMaximized?.(false);
    try { win.setMinimumSize(480, 400); } catch { }
    if (isFullOrMaximized()) {
      try { win.setResizable(true); } catch { }
      if (typeof win.setMovable === 'function') try { win.setMovable(true); } catch { }
      if (win.isMaximized()) win.unmaximize();
    }
    try { win.setMinimumSize(Math.min(480, rect.width), Math.min(400, rect.height)); } catch { }
    currentSnapZone = zone;
    win.setBounds(rect, true);
    syncWindowLockState();
    emitWindowState();
  }

  function destroyPreview() {
    hidePreview();
    if (snapPreviewWindow && !snapPreviewWindow.isDestroyed()) {
      try { snapPreviewWindow.destroy(); } catch { }
    }
    snapPreviewWindow = null;
  }

  return {
    SNAP_LABELS,
    detectSnapZoneFromCursor,
    showPreview,
    hidePreview,
    applyZone,
    toggleFullscreen,
    exitFullscreen,
    clearPreFullscreenState: () => { preFullscreenState = null; },
    destroyPreview,
    getCurrentZone: () => currentSnapZone,
    clearCurrentZone: () => { currentSnapZone = null; },
    getPreSnapBounds: () => preSnapBounds,
  };
}

module.exports = { createSnapManager };
