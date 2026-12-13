const DWMWA_CLOAKED = 14;
const DWMWA_WINDOW_CORNER_PREFERENCE = 33;
const DWMWA_BORDER_COLOR = 34;
const DWMWA_SYSTEMBACKDROP_TYPE = 38;

const DWMWCP_DONOTROUND = 1;
const DWMWCP_ROUND = 2;

const DWMSBT_NONE = 1;
const DWMSBT_TRANSIENTWINDOW = 3; // Acrylic
const DWMWA_COLOR_NONE = -2; // 0xFFFFFFFE as signed int32

const GW_HWNDNEXT = 2;
const GWL_STYLE = -16;
const WS_CAPTION = 0x00c00000;
const MONITOR_DEFAULTTONEAREST = 2;
const QUNS_BUSY = 2;
const QUNS_RUNNING_D3D_FULL_SCREEN = 3;
const QUNS_PRESENTATION_MODE = 4;
const SW_HIDE = 0;
const SW_SHOWNA = 8;

const IGNORED_SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'NotifyIconOverflowWindow',
  'Windows.UI.Core.CoreWindow',
  'TopLevelWindowForOverflowXamlIsland',
  'LockScreenController',
]);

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

function sameHandle(a, b) {
  if (a == null || b == null) return false;
  try { return BigInt(a) === BigInt(b); } catch { return a === b; }
}

/**
 * Creates a Windows DWM backdrop, corner, and fullscreen-detection helper backed lazily by `koffi`.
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
  let monitorBindings = null;
  let monitorInitAttempted = false;
  let regionBindings = null;
  let regionInitAttempted = false;
  let taskbarBindings = null;
  let taskbarInitAttempted = false;
  const appliedRegions = new Map();
  const appliedBackdrops = new Map();
  const hiddenTaskbarHwnds = new Map();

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
      let DwmGetWindowAttribute = null;
      try {
        DwmGetWindowAttribute = dwmapi.func(
          'long __stdcall DwmGetWindowAttribute(uintptr hwnd, uint32 dwAttribute, int32 *pvAttribute, uint32 cbAttribute)'
        );
      } catch { }
      bindings = { DwmExtendFrameIntoClientArea, DwmSetWindowAttribute, DwmGetWindowAttribute };
      return bindings;
    } catch {
      return null;
    }
  }

  function ensureRegionBindings() {
    if (regionBindings) return regionBindings;
    if (regionInitAttempted || platform !== 'win32') return null;
    regionInitAttempted = true;
    try {
      const koffi = typeof loadKoffi === 'function' ? loadKoffi() : require('koffi');
      if (!koffi || typeof koffi.load !== 'function') return null;
      const user32 = koffi.load('user32.dll');
      const gdi32 = koffi.load('gdi32.dll');
      regionBindings = {
        GetWindowRect: user32.func('int __stdcall GetWindowRect(uintptr hWnd, int32 *lpRect)'),
        SetWindowRgn: user32.func('int __stdcall SetWindowRgn(uintptr hWnd, uintptr hRgn, int bRedraw)'),
        SetWindowPos: user32.func('int __stdcall SetWindowPos(uintptr hWnd, uintptr hWndInsertAfter, int X, int Y, int cx, int cy, uint32 uFlags)'),
        CreateRectRgn: gdi32.func('uintptr __stdcall CreateRectRgn(int x1, int y1, int x2, int y2)'),
        CombineRgn: gdi32.func('int __stdcall CombineRgn(uintptr hrgnDst, uintptr hrgnSrc1, uintptr hrgnSrc2, int iMode)'),
        DeleteObject: gdi32.func('int __stdcall DeleteObject(uintptr ho)'),
      };
      return regionBindings;
    } catch {
      return null;
    }
  }

  function applyNonOccludingRegion(hwnd, nonOccluding, force = false) {
    const key = String(hwnd);
    const prev = appliedRegions.get(key);
    if (!nonOccluding) {
      if (!prev || !prev.nonOccluding) return;
      const rgnApi = ensureRegionBindings();
      if (rgnApi) {
        try { rgnApi.SetWindowRgn(hwnd, 0, 0); } catch { }
      }
      appliedRegions.set(key, { w: 0, h: 0, nonOccluding: false });
      return;
    }

    const rgnApi = ensureRegionBindings();
    if (!rgnApi) return;
    try {
      const rectBuf = new Int32Array(4);
      if (!rgnApi.GetWindowRect(hwnd, rectBuf)) return;
      const w = rectBuf[2] - rectBuf[0];
      const h = rectBuf[3] - rectBuf[1];
      if (w <= 4 || h <= 4) return;
      if (!force && prev && prev.nonOccluding && prev.w === w && prev.h === h) return;

      // Cutting a 1x1 bottom-right notch turns the region into Win32 COMPLEXREGION (3),
      // causing Chromium's NativeWindowOcclusionTrackerWin to skip occluding windows behind us
      // (preventing background <video> elements from blanking out white when MathGlass is maximized).
      const RGN_DIFF = 4;
      const full = rgnApi.CreateRectRgn(0, 0, w, h);
      const notch = rgnApi.CreateRectRgn(w - 1, h - 1, w, h);
      if (full && notch) {
        const regionType = rgnApi.CombineRgn(full, full, notch, RGN_DIFF);
        rgnApi.DeleteObject(notch);
        if (regionType === 3 && rgnApi.SetWindowRgn(hwnd, full, 0) !== 0) {
          appliedRegions.set(key, { w, h, nonOccluding: true });
          return;
        }
        rgnApi.DeleteObject(full);
      } else {
        if (full) rgnApi.DeleteObject(full);
        if (notch) rgnApi.DeleteObject(notch);
      }
    } catch { }
  }

  function ensureMonitorBindings() {
    if (monitorBindings) return monitorBindings;
    if (monitorInitAttempted || platform !== 'win32') return null;
    monitorInitAttempted = true;
    try {
      const koffi = typeof loadKoffi === 'function' ? loadKoffi() : require('koffi');
      if (!koffi || typeof koffi.load !== 'function') return null;
      const user32 = koffi.load('user32.dll');
      const dwmApi = ensureBindings();
      let SHQueryUserNotificationState = null;
      try {
        const shell32 = koffi.load('shell32.dll');
        SHQueryUserNotificationState = shell32.func('long __stdcall SHQueryUserNotificationState(int32 *pquns)');
      } catch { }
      let IsZoomed = null;
      try {
        IsZoomed = user32.func('int __stdcall IsZoomed(uintptr hWnd)');
      } catch { }
      let GetForegroundWindow = null;
      try {
        GetForegroundWindow = user32.func('uintptr __stdcall GetForegroundWindow()');
      } catch { }
      monitorBindings = {
        GetTopWindow: user32.func('uintptr __stdcall GetTopWindow(uintptr hWnd)'),
        GetWindow: user32.func('uintptr __stdcall GetWindow(uintptr hWnd, uint32 uCmd)'),
        IsWindowVisible: user32.func('int __stdcall IsWindowVisible(uintptr hWnd)'),
        IsIconic: user32.func('int __stdcall IsIconic(uintptr hWnd)'),
        IsZoomed,
        GetForegroundWindow,
        GetWindowRect: user32.func('int __stdcall GetWindowRect(uintptr hWnd, int32 *lpRect)'),
        GetWindowLongW: user32.func('int32 __stdcall GetWindowLongW(uintptr hWnd, int nIndex)'),
        GetClassNameW: user32.func('int __stdcall GetClassNameW(uintptr hWnd, uint16 *lpClassName, int nMaxCount)'),
        MonitorFromWindow: user32.func('uintptr __stdcall MonitorFromWindow(uintptr hwnd, uint32 dwFlags)'),
        GetMonitorInfoW: user32.func('int __stdcall GetMonitorInfoW(uintptr hMonitor, int32 *lpmi)'),
        DwmGetWindowAttribute: dwmApi?.DwmGetWindowAttribute || null,
        SHQueryUserNotificationState,
      };
      return monitorBindings;
    } catch {
      return null;
    }
  }

  function ensureTaskbarBindings() {
    if (taskbarBindings) return taskbarBindings;
    if (taskbarInitAttempted || platform !== 'win32') return null;
    taskbarInitAttempted = true;
    try {
      const koffi = typeof loadKoffi === 'function' ? loadKoffi() : require('koffi');
      if (!koffi || typeof koffi.load !== 'function') return null;
      const user32 = koffi.load('user32.dll');
      taskbarBindings = {
        FindWindowExA: user32.func('uintptr __stdcall FindWindowExA(uintptr hWndParent, uintptr hWndChildAfter, const char *lpszClass, const char *lpszWindow)'),
        ShowWindow: user32.func('int __stdcall ShowWindow(uintptr hWnd, int nCmdShow)'),
        MonitorFromWindow: user32.func('uintptr __stdcall MonitorFromWindow(uintptr hwnd, uint32 dwFlags)'),
      };
      return taskbarBindings;
    } catch {
      return null;
    }
  }

  function restoreTaskbar() {
    if (platform !== 'win32' || hiddenTaskbarHwnds.size === 0) return false;
    const tbApi = ensureTaskbarBindings();
    if (!tbApi) return false;
    for (const hwnd of hiddenTaskbarHwnds.values()) {
      try { tbApi.ShowWindow(hwnd, SW_SHOWNA); } catch { }
    }
    hiddenTaskbarHwnds.clear();
    return true;
  }

  function syncFullscreenTaskbar(win, shouldHide) {
    if (platform !== 'win32') return false;
    if (!shouldHide || !win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
      return restoreTaskbar();
    }
    const tbApi = ensureTaskbarBindings();
    if (!tbApi || typeof win.getNativeWindowHandle !== 'function') return false;
    try {
      const ownHwnd = readHwndValue(win.getNativeWindowHandle());
      if (!ownHwnd) return false;
      const ownMon = tbApi.MonitorFromWindow(ownHwnd, MONITOR_DEFAULTTONEAREST);
      const targets = [];
      for (const clsName of ['Shell_TrayWnd', 'Shell_SecondaryTrayWnd']) {
        let cur = tbApi.FindWindowExA(0, 0, clsName, null);
        let guard = 0;
        while (cur && cur !== 0 && cur !== 0n && guard++ < 16) {
          const mon = tbApi.MonitorFromWindow(cur, MONITOR_DEFAULTTONEAREST);
          if (!ownMon || !mon || sameHandle(mon, ownMon)) {
            targets.push(cur);
          }
          cur = tbApi.FindWindowExA(0, cur, clsName, null);
        }
      }
      const nextKeys = new Set();
      for (const hwnd of targets) {
        const key = String(hwnd);
        nextKeys.add(key);
        tbApi.ShowWindow(hwnd, SW_HIDE);
        hiddenTaskbarHwnds.set(key, hwnd);
      }
      for (const [key, hwnd] of hiddenTaskbarHwnds.entries()) {
        if (!nextKeys.has(key)) {
          try { tbApi.ShowWindow(hwnd, SW_SHOWNA); } catch { }
          hiddenTaskbarHwnds.delete(key);
        }
      }
      return targets.length > 0;
    } catch {
      return false;
    }
  }

  function applyDwmBackdrop(win, { acrylic = false, roundCorners = true, nonOccluding = false, forceRegion = false, noBorder = false } = {}) {
    if (platform !== 'win32' || !win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
      return 'dwm-unavailable';
    }
    const api = ensureBindings();
    if (!api || typeof win.getNativeWindowHandle !== 'function') return 'dwm-unavailable';

    try {
      const hwnd = readHwndValue(win.getNativeWindowHandle());
      if (hwnd === null || hwnd === 0 || hwnd === 0n) return 'dwm-unavailable';

      const key = String(hwnd);
      const prev = appliedBackdrops.get(key);
      const nextAcrylic = Boolean(acrylic);
      const nextRound = Boolean(roundCorners);
      const nextNoBorder = Boolean(noBorder);

      if (
        forceRegion ||
        !prev ||
        prev.acrylic !== nextAcrylic ||
        prev.roundCorners !== nextRound ||
        prev.noBorder !== nextNoBorder
      ) {
        const glassMargins = { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
        api.DwmExtendFrameIntoClientArea(hwnd, glassMargins);

        const backdropType = nextAcrylic ? DWMSBT_TRANSIENTWINDOW : DWMSBT_NONE;
        api.DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, new Int32Array([backdropType]), 4);

        const cornerPref = nextRound ? DWMWCP_ROUND : DWMWCP_DONOTROUND;
        api.DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, new Int32Array([cornerPref]), 4);

        if (nextNoBorder) {
          try {
            api.DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, new Int32Array([DWMWA_COLOR_NONE]), 4);
          } catch { }
        }

        // Re-assert sheet-of-glass frame margins so Chromium transparent swapchain never turns opaque white.
        api.DwmExtendFrameIntoClientArea(hwnd, glassMargins);
        appliedBackdrops.set(key, { acrylic: nextAcrylic, roundCorners: nextRound, noBorder: nextNoBorder });
      }

      applyNonOccludingRegion(hwnd, Boolean(nonOccluding), Boolean(forceRegion));
      return 'dwm-ok';
    } catch {
      return 'dwm-unavailable';
    }
  }

  function placeWindowBehind(targetWin, anchorWin, bounds) {
    if (!targetWin || (typeof targetWin.isDestroyed === 'function' && targetWin.isDestroyed())) return false;
    if (!anchorWin || (typeof anchorWin.isDestroyed === 'function' && anchorWin.isDestroyed())) return false;

    if (bounds && typeof targetWin.setBounds === 'function') {
      try { targetWin.setBounds(bounds, false); } catch { }
    }

    if (platform === 'win32') {
      const rgnApi = ensureRegionBindings();
      if (rgnApi && typeof targetWin.getNativeWindowHandle === 'function' && typeof anchorWin.getNativeWindowHandle === 'function') {
        try {
          const targetHwnd = readHwndValue(targetWin.getNativeWindowHandle());
          const anchorHwnd = readHwndValue(anchorWin.getNativeWindowHandle());
          if (targetHwnd && anchorHwnd) {
            const SWP_NOSIZE = 0x0001;
            const SWP_NOMOVE = 0x0002;
            const SWP_NOACTIVATE = 0x0010;
            const SWP_SHOWWINDOW = 0x0040;
            rgnApi.SetWindowPos(
              targetHwnd,
              anchorHwnd,
              0, 0, 0, 0,
              SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW
            );
            return true;
          }
        } catch { }
      }
    }

    if (typeof targetWin.isVisible === 'function' && !targetWin.isVisible()) {
      try {
        if (typeof targetWin.showInactive === 'function') targetWin.showInactive();
        else if (typeof targetWin.show === 'function') targetWin.show();
      } catch { }
    }
    if (typeof anchorWin.moveTop === 'function') {
      try { anchorWin.moveTop(); } catch { }
    }
    return true;
  }

  function isDisplayFullscreen(win, ignoredHwnds = []) {
    if (platform !== 'win32' || !win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) {
      return false;
    }
    if (typeof win.isFullScreen === 'function' && win.isFullScreen()) return true;
    const api = ensureMonitorBindings();
    if (!api || typeof win.getNativeWindowHandle !== 'function') return false;

    try {
      const ownHwnd = readHwndValue(win.getNativeWindowHandle());
      if (ownHwnd === null || ownHwnd === 0 || ownHwnd === 0n) return false;
      const ignored = Array.isArray(ignoredHwnds) ? ignoredHwnds.filter(h => h != null && h !== 0 && h !== 0n) : [];

      let quns = 0;
      if (api.SHQueryUserNotificationState) {
        const qunsBuf = new Int32Array(1);
        if (api.SHQueryUserNotificationState(qunsBuf) >= 0) {
          quns = qunsBuf[0];
          if (quns === QUNS_RUNNING_D3D_FULL_SCREEN || quns === QUNS_PRESENTATION_MODE) {
            return true;
          }
        }
      }

      const ownMon = api.MonitorFromWindow(ownHwnd, MONITOR_DEFAULTTONEAREST);
      const monInfo = new Int32Array(10);
      monInfo[0] = 40;
      if (!ownMon || !api.GetMonitorInfoW(ownMon, monInfo)) return false;

      const mLeft = monInfo[1], mTop = monInfo[2], mRight = monInfo[3], mBottom = monInfo[4];
      const wLeft = monInfo[5], wTop = monInfo[6], wRight = monInfo[7], wBottom = monInfo[8];
      const monExceedsWork = (mBottom - mTop) > (wBottom - wTop) + 2 || (mRight - mLeft) > (wRight - wLeft) + 2;

      const rectBuf = new Int32Array(4);
      const cloakedBuf = new Int32Array(1);
      const classBuf = new Uint16Array(64);
      const fgHwnd = typeof api.GetForegroundWindow === 'function' ? api.GetForegroundWindow() : 0;
      const fgMon = (fgHwnd && fgHwnd !== 0 && fgHwnd !== 0n) ? api.MonitorFromWindow(fgHwnd, MONITOR_DEFAULTTONEAREST) : 0;
      let cur = api.GetTopWindow(0);
      let steps = 0;
      while (cur && cur !== 0 && cur !== 0n && steps++ < 150) {
        const isIgnored = ignored.some(h => sameHandle(cur, h));
        if (!sameHandle(cur, ownHwnd) && !isIgnored && api.IsWindowVisible(cur) && !api.IsIconic(cur)) {
          let cloaked = false;
          if (api.DwmGetWindowAttribute) {
            cloakedBuf[0] = 0;
            if (api.DwmGetWindowAttribute(cur, DWMWA_CLOAKED, cloakedBuf, 4) >= 0 && cloakedBuf[0] !== 0) {
              cloaked = true;
            }
          }
          const curMon = !cloaked ? api.MonitorFromWindow(cur, MONITOR_DEFAULTTONEAREST) : 0;
          if (!cloaked && sameHandle(curMon, ownMon) && api.GetWindowRect(cur, rectBuf)) {
            const left = rectBuf[0], top = rectBuf[1], right = rectBuf[2], bottom = rectBuf[3];
            const coversMonitor = left <= mLeft + 4 && top <= mTop + 4 && right >= mRight - 4 && bottom >= mBottom - 4;
            if (coversMonitor) {
              const clsLen = api.GetClassNameW(cur, classBuf, 64);
              const clsName = clsLen > 0 ? String.fromCharCode(...classBuf.subarray(0, clsLen)) : '';
              if (!IGNORED_SHELL_CLASSES.has(clsName)) {
                const style = api.GetWindowLongW(cur, GWL_STYLE);
                const hasCaption = (style & WS_CAPTION) === WS_CAPTION;
                const isZoomed = typeof api.IsZoomed === 'function' ? api.IsZoomed(cur) !== 0 : hasCaption;
                if (!hasCaption || !isZoomed || monExceedsWork || quns === QUNS_BUSY) {
                  if (fgHwnd && fgHwnd !== 0 && fgHwnd !== 0n && sameHandle(fgMon, ownMon)) {
                    const fgIsAppOrVideo = sameHandle(fgHwnd, ownHwnd) ||
                      sameHandle(fgHwnd, cur) ||
                      ignored.some(h => sameHandle(fgHwnd, h));
                    if (!fgIsAppOrVideo) return false;
                  }
                  return true;
                }
              }
            }
          }
        }
        cur = api.GetWindow(cur, GW_HWNDNEXT);
      }
      return false;
    } catch {
      return false;
    }
  }

  return {
    applyDwmBackdrop,
    placeWindowBehind,
    syncFullscreenTaskbar,
    restoreTaskbar,
    isDisplayFullscreen,
    readHwndValue,
    DWMWA_WINDOW_CORNER_PREFERENCE,
    DWMWA_SYSTEMBACKDROP_TYPE,
    DWMWCP_DONOTROUND,
    DWMWCP_ROUND,
    DWMSBT_NONE,
    DWMSBT_TRANSIENTWINDOW,
  };
}

module.exports = { createWinDwm, readHwndValue };
