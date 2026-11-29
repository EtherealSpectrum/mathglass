/**
 * Manages Windows 11 Acrylic & macOS Vibrancy backdrops without breaking
 * Chromium's `transparent: true` swapchain when blur is turned off.
 *
 * IMPORTANT: On Windows, calling `win.setBackgroundMaterial('none')` resets
 * `DwmExtendFrameIntoClientArea` margins to `{0,0,0,0}`, causing Electron to
 * paint a solid white backing behind translucent content and rounded corners.
 * To avoid this:
 *  - Never call `setBackgroundMaterial('none')`.
 *  - Apply `'acrylic'` only when `blur && transparent` are both active.
 *  - Only if Acrylic was previously applied on the current BrowserWindow and
 *    the user turns Blur OFF (`blur === false`), trigger a seamless window swap.
 */
function createBackdropManager({ platform = process.platform } = {}) {
  const state = { blur: null, transparent: null };
  let winAcrylicApplied = false;
  let swappingWindow = false;

  function resetWindowState() {
    winAcrylicApplied = false;
  }

  function setSwapping(flag) {
    swappingWindow = Boolean(flag);
  }

  function isSwapping() {
    return swappingWindow;
  }

  function getState() {
    return { ...state, winAcrylicApplied, swappingWindow };
  }

  function apply(win, nextState, { onNeedPlainSwap } = {}) {
    if (nextState && typeof nextState === 'object') {
      if (typeof nextState.blur === 'boolean') state.blur = nextState.blur;
      if (typeof nextState.transparent === 'boolean') state.transparent = nextState.transparent;
    }
    if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return 'skipped';
    if (state.blur === null && state.transparent === null) return 'pending';

    const active = Boolean(state.blur && state.transparent);

    if (platform === 'darwin' && typeof win.setVibrancy === 'function') {
      try { win.setVibrancy(active ? 'hud' : null); } catch { }
      return active ? 'vibrancy-hud' : 'vibrancy-none';
    }

    if (platform === 'win32' && typeof win.setBackgroundMaterial === 'function') {
      if (active) {
        if (!winAcrylicApplied) {
          try { win.setBackgroundMaterial('acrylic'); } catch { }
          winAcrylicApplied = true;
        }
        return 'win-acrylic';
      }

      if (state.blur === false && winAcrylicApplied) {
        if (!swappingWindow && typeof win.isVisible === 'function' && win.isVisible() && typeof onNeedPlainSwap === 'function') {
          swappingWindow = true;
          onNeedPlainSwap();
          return 'win-swap-plain';
        }
        return 'win-swap-deferred';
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
