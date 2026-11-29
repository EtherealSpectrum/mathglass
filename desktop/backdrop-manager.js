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
  const state = { blur: null, transparent: null, cornerRound: true };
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

  function apply(win, nextState) {
    if (nextState && typeof nextState === 'object') {
      if (typeof nextState.blur === 'boolean') state.blur = nextState.blur;
      if (typeof nextState.transparent === 'boolean') state.transparent = nextState.transparent;
      if (typeof nextState.cornerRound === 'boolean') state.cornerRound = nextState.cornerRound;
    }
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return 'skipped';
    if (state.blur === null && state.transparent === null) return 'pending';

    const active = Boolean(state.blur && state.transparent);
    const roundCorners = state.cornerRound !== false;

    if (platform === 'darwin' && typeof win.setVibrancy === 'function') {
      try { win.setVibrancy(active ? 'hud' : null); } catch { }
      return active ? 'vibrancy-hud' : 'vibrancy-none';
    }

    if (platform === 'win32') {
      const dwmRes = dwm.applyDwmBackdrop(win, { acrylic: active, roundCorners });
      if (dwmRes === 'dwm-ok') {
        winAcrylicApplied = active;
        return active ? 'win-dwm-acrylic' : 'win-dwm-none';
      }

      // Safe fallback if native DWM binding is unavailable: never call 'none' or open a 2nd window.
      if (active && typeof win.setBackgroundMaterial === 'function') {
        if (!winAcrylicApplied) {
          try { win.setBackgroundMaterial('acrylic'); } catch { }
          winAcrylicApplied = true;
        }
        return 'win-acrylic';
      }
      return 'win-plain-preserved';
    }

    return 'noop';
  }

  return {
    apply,
    resetWindowState,
    setSwapping,
    isSwapping,
    getState,
  };
}

module.exports = { createBackdropManager };
