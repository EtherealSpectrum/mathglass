const { readHwndValue } = require('./win-dwm');

/**
 * Manages a lightweight, non-focusable, click-through Acrylic/Vibrancy glass strip
 * aligned directly behind MathGlass's `.standalone-header` when transparency >= 90%
 * (`themeLocked === true`) and main-window Blur is OFF (`blur === false`) outside fullscreen.
 *
 * Why a dedicated header glass window:
 * Inside a `transparent: true` Electron window with `DWMSBT_NONE` (`blur === false`),
 * CSS `backdrop-filter` cannot blur external OS/browser windows behind the HWND.
 * Placing a tiny click-through Acrylic window strictly beneath the header rect blurs
 * the entire Header Bar natively at 90% & 100% without blurring or occluding `<video>` below.
 */
function createHeaderBlurManager({
  BrowserWindow,
  winDwm,
  getMainWindow,
  getState,
  isPinned = () => false,
  isMinimized = () => false,
  platform = process.platform,
} = {}) {
  let headerWin = null;
  let lastAlwaysOnTop = null;
  let lastRoundCorners = null;
  let lastBoundsKey = '';

  function shouldShow() {
    const mainWin = getMainWindow?.();
    if (!mainWin || (typeof mainWin.isDestroyed === 'function' && mainWin.isDestroyed())) return false;
    if (typeof mainWin.isVisible === 'function' && !mainWin.isVisible()) return false;
    if (isMinimized?.() || (typeof mainWin.isMinimized === 'function' && mainWin.isMinimized())) return false;
    const st = getState?.();
    if (!st || st.readerMode) return false;
    return Boolean(st.transparent && st.themeLocked && !st.blur);
  }

  function computeHeaderBounds(mainWin, st) {
    const b = mainWin.getBounds();
    const rawH = Number(st?.headerHeight) > 0 ? Math.round(Number(st.headerHeight)) : 42;
    const height = Math.max(24, Math.min(Math.max(24, b.height || 42), rawH));
    return {
      x: Math.round(b.x),
      y: Math.round(b.y),
      width: Math.max(120, Math.round(b.width)),
      height,
    };
  }

  function ensureWindow(bounds, pinned) {
    if (headerWin && (!headerWin.isDestroyed || !headerWin.isDestroyed())) return headerWin;
    headerWin = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      roundedCorners: true,
      thickFrame: false,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      focusable: false,
      skipTaskbar: true,
      show: false,
      alwaysOnTop: Boolean(pinned),
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    lastAlwaysOnTop = Boolean(pinned);
    lastRoundCorners = null;
    lastBoundsKey = '';
    try { headerWin.setIgnoreMouseEvents?.(true); } catch { }
    const html = '<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0}html,body{width:100%;height:100%;background:transparent;overflow:hidden}</style></head><body></body></html>';
    try { headerWin.loadURL?.('data:text/html;charset=utf-8,' + encodeURIComponent(html)); } catch { }
    headerWin.on?.('closed', () => {
      headerWin = null;
      lastAlwaysOnTop = null;
      lastRoundCorners = null;
      lastBoundsKey = '';
    });
    return headerWin;
  }

  function syncAlwaysOnTop(win, pinned) {
    const nextPinned = Boolean(pinned);
    if (lastAlwaysOnTop === nextPinned) return;
    lastAlwaysOnTop = nextPinned;
    try {
      if (nextPinned) win.setAlwaysOnTop?.(true, 'screen-saver', 1);
      else win.setAlwaysOnTop?.(false);
    } catch { }
  }

  function syncBackdrop(win, roundCorners, force = false) {
    if (!force && lastRoundCorners === roundCorners) return;
    lastRoundCorners = roundCorners;
    if (platform === 'darwin' && typeof win.setVibrancy === 'function') {
      try { win.setVibrancy('hud'); } catch { }
      return;
    }
    if (platform === 'win32' && winDwm && typeof winDwm.applyDwmBackdrop === 'function') {
      winDwm.applyDwmBackdrop(win, {
        acrylic: true,
        roundCorners: Boolean(roundCorners),
        nonOccluding: true,
        noBorder: true,
        forceRegion: Boolean(force),
      });
    }
  }

  function sync() {
    if (!shouldShow()) {
      hide();
      return false;
    }
    const mainWin = getMainWindow();
    const st = getState();
    const pinned = Boolean(isPinned?.());
    const bounds = computeHeaderBounds(mainWin, st);
    const roundCorners = st.cornerRound !== false;
    const win = ensureWindow(bounds, pinned);
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return false;

    const boundsKey = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
    const targetBounds = boundsKey !== lastBoundsKey ? bounds : null;
    lastBoundsKey = boundsKey;

    syncAlwaysOnTop(win, pinned);

    if (winDwm && typeof winDwm.placeWindowBehind === 'function') {
      winDwm.placeWindowBehind(win, mainWin, targetBounds);
    } else {
      if (targetBounds) {
        try { win.setBounds?.(targetBounds, false); } catch { }
      }
      if (typeof win.isVisible === 'function' && !win.isVisible()) {
        try {
          if (typeof win.showInactive === 'function') win.showInactive();
          else win.show?.();
        } catch { }
      }
      try { mainWin.moveTop?.(); } catch { }
    }
    syncBackdrop(win, roundCorners, Boolean(targetBounds));
    return true;
  }

  function syncPosition() {
    if (!shouldShow()) {
      hide();
      return false;
    }
    if (!headerWin || (typeof headerWin.isDestroyed === 'function' && headerWin.isDestroyed())) {
      return sync();
    }
    const mainWin = getMainWindow();
    const st = getState();
    const pinned = Boolean(isPinned?.());
    const bounds = computeHeaderBounds(mainWin, st);
    const roundCorners = st.cornerRound !== false;
    const pinChanged = lastAlwaysOnTop !== pinned;
    syncAlwaysOnTop(headerWin, pinned);

    const boundsKey = `${bounds.x},${bounds.y},${bounds.width},${bounds.height}`;
    const targetBounds = boundsKey !== lastBoundsKey ? bounds : null;
    lastBoundsKey = boundsKey;
    const needReposition = Boolean(targetBounds || pinChanged || (typeof headerWin.isVisible === 'function' && !headerWin.isVisible()));

    if (needReposition) {
      if (winDwm && typeof winDwm.placeWindowBehind === 'function') {
        winDwm.placeWindowBehind(headerWin, mainWin, targetBounds);
      } else if (targetBounds) {
        try { headerWin.setBounds?.(targetBounds, false); } catch { }
      }
    }
    if (targetBounds) {
      syncBackdrop(headerWin, roundCorners, true);
    }
    return true;
  }

  function hide() {
    if (!headerWin || (typeof headerWin.isDestroyed === 'function' && headerWin.isDestroyed())) return;
    lastBoundsKey = '';
    if (typeof headerWin.isVisible !== 'function' || headerWin.isVisible()) {
      try { headerWin.hide?.(); } catch { }
    }
  }

  function destroy() {
    if (!headerWin) return;
    try {
      if (typeof headerWin.isDestroyed !== 'function' || !headerWin.isDestroyed()) {
        if (typeof headerWin.destroy === 'function') headerWin.destroy();
        else headerWin.close?.();
      }
    } catch { }
    headerWin = null;
    lastAlwaysOnTop = null;
    lastRoundCorners = null;
    lastBoundsKey = '';
  }

  function getHwnd() {
    if (!headerWin || (typeof headerWin.isDestroyed === 'function' && headerWin.isDestroyed())) return null;
    if (typeof headerWin.getNativeWindowHandle !== 'function') return null;
    return readHwndValue(headerWin.getNativeWindowHandle());
  }

  return {
    sync,
    syncPosition,
    hide,
    destroy,
    getHwnd,
    shouldShow,
    getWindow: () => headerWin,
  };
}

module.exports = { createHeaderBlurManager };
