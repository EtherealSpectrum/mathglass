const DWMWA_WINDOW_CORNER_PREFERENCE = 33;
const DWMWA_SYSTEMBACKDROP_TYPE = 38;

const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2;

const DWMSBT_NONE = 1;
const DWMSBT_TRANSIENTWINDOW = 3; // Acrylic

/**
 * Reads the native HWND integer from Electron's BrowserWindow handle Buffer.
 *
 * @param {Buffer} handleBuf
 * @returns {number|bigint|null}
 */
function readHwndValue(handleBuf) {
  if (!Buffer.isBuffer(handleBuf)) return null;
  if (handleBuf.length >= 8) return handleBuf.readBigUInt64LE(0);
  if (handleBuf.length >= 4) return handleBuf.readUInt32LE(0);
  return null;
}

/**
 * Creates a Windows DWM backdrop & corner helper backed lazily by `koffi` (`dwmapi.dll`).
 * Calling DwmExtendFrameIntoClientArea({-1,-1,-1,-1}) + DwmSetWindowAttribute(38 / 33)
 * toggles Acrylic ON/OFF cleanly on the existing BrowserWindow without resetting sheet-of-glass
 * transparency or breaking rounded corners.
 *
 * @param {object} [opts]
 * @param {() => object|null} [opts.loadKoffi]
 * @param {string} [opts.platform]
 */
function createWinDwm({ loadKoffi, platform = process.platform } = {}) {
  let bindings = null;
  let initAttempted = false;

  function ensureBindings() {
    if (bindings) return bindings;
    if (initAttempted || platform !== 'win32') return null;
    initAttempted = true;
    try {
      const koffi = typeof loadKoffi === 'function' ? loadKoffi() : require('koffi');
      if (!koffi || typeof koffi.load !== 'function') return null;
      const dwmapi = koffi.load('dwmapi.dll');
      const MARGINS = koffi.struct('MG_MARGINS', {
        cxLeftWidth: 'int32',
        cxRightWidth: 'int32',
        cyTopHeight: 'int32',
        cyBottomHeight: 'int32',
      });
      const DwmExtendFrameIntoClientArea = dwmapi.func(
        'long __stdcall DwmExtendFrameIntoClientArea(uintptr hwnd, const MG_MARGINS *pMarInset)'
      );
      const DwmSetWindowAttribute = dwmapi.func(
        'long __stdcall DwmSetWindowAttribute(uintptr hwnd, uint32 dwAttribute, const int32 *pvAttribute, uint32 cbAttribute)'
      );
      bindings = { DwmExtendFrameIntoClientArea, DwmSetWindowAttribute };
      return bindings;
    } catch {
      return null;
    }
  }

  function applyDwmBackdrop(win, { acrylic = false, roundCorners = true } = {}) {
    if (platform !== 'win32' || !win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
      return 'dwm-unavailable';
    }
    const api = ensureBindings();
    if (!api || typeof win.getNativeWindowHandle !== 'function') return 'dwm-unavailable';

    try {
      const hwnd = readHwndValue(win.getNativeWindowHandle());
      if (hwnd === null || hwnd === 0 || hwnd === 0n) return 'dwm-unavailable';

      const glassMargins = { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
      api.DwmExtendFrameIntoClientArea(hwnd, glassMargins);

      const backdropType = acrylic ? DWMSBT_TRANSIENTWINDOW : DWMSBT_NONE;
      api.DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, [backdropType], 4);

      const cornerPref = roundCorners ? DWMWCP_ROUND : DWMWCP_DONOTROUND;
      api.DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, [cornerPref], 4);

      // Re-assert sheet-of-glass frame margins so Chromium transparent swapchain never turns opaque white.
      api.DwmExtendFrameIntoClientArea(hwnd, glassMargins);
      return 'dwm-ok';
    } catch {
      return 'dwm-unavailable';
    }
  }

  return {
    applyDwmBackdrop,
    DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWA_SYSTEMBACKDROP_TYPE,
    DWMWCP_DONOTROUND,
    DWMWCP_ROUND,
    DWMSBT_NONE,
    DWMSBT_TRANSIENTWINDOW,
  };
}

module.exports = { createWinDwm, readHwndValue };
