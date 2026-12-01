const { createWinDwm } = require('./win-dwm');

/**
 * Manages Windows 11 Acrylic & macOS Vibrancy backdrops **in-place** on the existing
 * BrowserWindow without ever creating or swapping a second window.
 *
 * Why direct Win32 DWM via `koffi`:
 * Electron's `win.setBackgroundMaterial('none')` resets `DwmExtendFrameIntoClientArea`
 * margins to `{0,0,0,0}`, causing Chromium's `transparent: true` swapchain to paint
 * solid white backing and corners. Applying `DwmSetWindowAttribute(DWMWA_SYSTEMBACKDROP_TYPE)`
 * + `DwmSetWindowAttribute(DWMWA_WINDOW_CORNER_PREFERENCE)` + sheet-of-glass `{-1,-1,-1,-1}`
 * margins directly toggles Acrylic ON/OFF inside the same HWND while preserving rounded
 * corners (`8px`) and transparency.
 */
function createBackdropManager({ platform = process.platform, winDwm } = {}) {
  const dwm = winDwm || createWinDwm({ platform });
  const state = {
    blur: null,
    transparent: null,
    cornerRound: true,
    fullscreen: false,
    themeLocked: false,
    panelAlpha: 1,
    headerHeight: 0,
    readerMode: false,
  };
  let winAcrylicApplied = false;

  function resetWindowState() {
    winAcrylicApplied = false;
  }

  function setSwapping() { }

  function isSwapping() {
    return false;
  }

  function getState() {
    return { ...state, winAcrylicApplied };
  }

  function getWinDwm() {
    return dwm;
  }

  function isDisplayFullscreen(win, ignoredHwnds = []) {
    return typeof dwm.isDisplayFullscreen === 'function'
      ? Boolean(dwm.isDisplayFullscreen(win, ignoredHwnds))
      : false;
  }

  function apply(win, nextState) {
    if (nextState && typeof nextState === 'object') {
      if (typeof nextState.blur === 'boolean') state.blur = nextState.blur;
      if (typeof nextState.transparent === 'boolean') state.transparent = nextState.transparent;
      if (typeof nextState.cornerRound === 'boolean') state.cornerRound = nextState.cornerRound;
      if (typeof nextState.fullscreen === 'boolean') state.fullscreen = nextState.fullscreen;
      if (typeof nextState.themeLocked === 'boolean') state.themeLocked = nextState.themeLocked;
      if (Number.isFinite(Number(nextState.panelAlpha))) {
        state.panelAlpha = Math.max(0, Math.min(1, Number(nextState.panelAlpha)));
      }
      if (Number.isFinite(Number(nextState.headerHeight)) && Number(nextState.headerHeight) >= 0) {
        state.headerHeight = Math.round(Number(nextState.headerHeight));
      }
      if (typeof nextState.readerMode === 'boolean') state.readerMode = nextState.readerMode;
    }
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return 'skipped';
    if (state.blur === null && state.transparent === null) return 'pending';

    const active = Boolean(state.blur && state.transparent);
    const roundCorners = state.cornerRound !== false;
    // Prevent Chromium behind MathGlass from marking itself occluded (white <video>)
    // whenever DWM DWMWCP_ROUND Acrylic corners aren't needed (all maximized/snapped/fullscreen states + windowed Blur-OFF).
    const nonOccluding = Boolean(state.transparent && (!roundCorners || !active));

    if (platform === 'darwin' && typeof win.setVibrancy === 'function') {
      try { win.setVibrancy(active ? 'hud' : null); } catch { }
      return active ? 'vibrancy-hud' : 'vibrancy-none';
    }

    if (platform === 'win32') {
      const dwmRes = dwm.applyDwmBackdrop(win, { acrylic: active, roundCorners, nonOccluding });
      if (dwmRes === 'dwm-ok') {
        winAcrylicApplied = active;
        return active ? 'win-dwm-acrylic' : 'win-dwm-none';
      }

      // Safe fallback if native DWM binding is unavailable: ensure fallback acrylic turns OFF cleanly too.
      if (typeof win.setBackgroundMaterial === 'function') {
        if (active) {
          if (!winAcrylicApplied) {
            try { win.setBackgroundMaterial('acrylic'); } catch { }
            winAcrylicApplied = true;
          }
          return 'win-acrylic';
        }
        if (winAcrylicApplied) {
          try { win.setBackgroundMaterial('none'); } catch { }
          winAcrylicApplied = false;
          return 'win-none-fallback';
        }
      }
      return 'win-plain-preserved';
    }

    return 'noop';
  }

  function syncFullscreenTaskbar(win, shouldHide) {
    return typeof dwm.syncFullscreenTaskbar === 'function'
      ? Boolean(dwm.syncFullscreenTaskbar(win, shouldHide))
      : false;
  }

  function restoreTaskbar() {
    return typeof dwm.restoreTaskbar === 'function' ? Boolean(dwm.restoreTaskbar()) : false;
  }

  return {
    apply,
    isDisplayFullscreen,
    syncFullscreenTaskbar,
    restoreTaskbar,
    getWinDwm,
    resetWindowState,
    setSwapping,
    isSwapping,
    getState,
  };
}

module.exports = { createBackdropManager };
