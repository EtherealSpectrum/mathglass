import test from 'node:test';
import assert from 'node:assert/strict';
import { clampWindowBounds } from '../js/desktop/bounds-clamp.js';
import { DragController } from '../js/desktop/drag-controller.js';

test('clampWindowBounds clamps oversized height to workArea and keeps title bar reachable', () => {
  const display = { workArea: { x: 0, y: 0, width: 1366, height: 728 } };
  const clamped = clampWindowBounds({ x: 200, y: 50, width: 800, height: 900 }, display);
  assert.equal(clamped.height, 728);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.width, 800);
});

test('clampWindowBounds keeps window visible on off-screen drag and supports negative multi-monitor coords', () => {
  const display = { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } };
  const tooLeft = clampWindowBounds({ x: -2900, y: -40, width: 600, height: 500 }, display, { minVisiblePx: 120 });
  assert.equal(tooLeft.x, -1920 + 120 - 600);
  assert.equal(tooLeft.y, 0);

  const tooBottom = clampWindowBounds({ x: -1000, y: 1200, width: 600, height: 500 }, display);
  assert.equal(tooBottom.y, 1040 - 48);
});

test('DragController manages pointer capture start, move, and blur/up cleanup cleanly', () => {
  const headerListeners = new Map();
  const winListeners = new Map();
  let captured = null;
  let released = null;

  const mockHeader = {
    addEventListener: (ev, fn) => headerListeners.set(ev, fn),
    removeEventListener: (ev) => headerListeners.delete(ev),
    setPointerCapture: id => { captured = id; },
    releasePointerCapture: id => { released = id; },
  };
  const mockWin = {
    addEventListener: (ev, fn) => winListeners.set(ev, fn),
    removeEventListener: (ev) => winListeners.delete(ev),
  };

  let started = 0;
  let moves = 0;
  let ended = 0;
  const ctrl = new DragController(mockWin, mockHeader, {
    onStart: () => { started++; },
    onMove: () => { moves++; },
    onEnd: () => { ended++; },
  });

  // Clicking a button child should not start drag
  headerListeners.get('pointerdown')({
    button: 0,
    detail: 1,
    pointerId: 7,
    target: { closest: () => ({ tagName: 'BUTTON' }) },
    preventDefault() {},
  });
  assert.equal(started, 0);

  // Valid drag on empty header area
  headerListeners.get('pointerdown')({
    button: 0,
    detail: 1,
    pointerId: 12,
    target: { closest: () => null },
    preventDefault() {},
  });
  assert.equal(started, 1);
  assert.equal(captured, 12);

  winListeners.get('pointermove')({});
  assert.equal(moves, 1);

  winListeners.get('blur')();
  assert.equal(ended, 1);
  assert.equal(released, 12);

  // Subsequent pointermove after blur must not fire onMove
  winListeners.get('pointermove')({});
  assert.equal(moves, 1);

  ctrl.destroy();
  assert.equal(headerListeners.size, 0);
  assert.equal(winListeners.size, 0);
});

test('createBackdropManager toggles Acrylic and rounded corners in-place via Win32 DWM without swapping windows', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createBackdropManager } = require('../desktop/backdrop-manager.js');

  const dwmCalls = [];
  const mockDwm = {
    applyDwmBackdrop: (_win, opts) => {
      dwmCalls.push(opts);
      return 'dwm-ok';
    },
  };
  const materials = [];
  const mockWin = {
    isDestroyed: () => false,
    setBackgroundMaterial: m => materials.push(m),
  };

  const mgr = createBackdropManager({ platform: 'win32', winDwm: mockDwm });
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: true, cornerRound: true }), 'win-dwm-none');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true, nonOccluding: true });

  assert.equal(mgr.apply(mockWin, { blur: true, transparent: true, cornerRound: true }), 'win-dwm-acrylic');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true, nonOccluding: false });

  // Turn blur OFF in-place (same window, rounded corners preserved, never calls 'none' on setBackgroundMaterial)
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: true, cornerRound: true }), 'win-dwm-none');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true, nonOccluding: true });
  assert.equal(materials.length, 0);
  assert.equal(mgr.isSwapping(), false);
});

test('Maximize -> Blur toggle -> Restore leaves window cleanly unmaximized and updates DWM corner rounding', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createSnapManager } = require('../desktop/snap-manager.js');
  const { createBackdropManager } = require('../desktop/backdrop-manager.js');

  let maximized = false;
  let resizable = true;
  let movable = true;
  let bounds = { x: 120, y: 80, width: 920, height: 700 };
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const dwmCalls = [];

  const mockWin = {
    isDestroyed: () => false,
    isMaximized: () => maximized,
    isFullScreen: () => false,
    setResizable: v => { resizable = Boolean(v); },
    setMovable: v => { movable = Boolean(v); },
    getBounds: () => ({ ...bounds }),
    setBounds: b => { bounds = { ...b }; },
    maximize: () => { maximized = true; bounds = { ...wa }; },
    unmaximize: () => { maximized = false; bounds = { x: 120, y: 80, width: 920, height: 700 }; },
  };

  const backdrop = createBackdropManager({
    platform: 'win32',
    winDwm: { applyDwmBackdrop: (_w, opts) => { dwmCalls.push(opts); return 'dwm-ok'; } },
  });

  const snap = createSnapManager({
    BrowserWindow: function () { },
    screen: { getDisplayMatching: () => ({ workArea: wa }) },
    getWindow: () => mockWin,
    isFullOrMaximized: () => maximized,
    syncWindowLockState: () => { mockWin.setResizable(true); mockWin.setMovable(true); },
    emitWindowState: () => { },
  });

  // 1. Maximize window
  snap.applyZone('maximize');
  assert.equal(maximized, true);
  assert.equal(resizable, true);
  assert.equal(movable, true);

  // 2. Toggle Blur ON while maximized -> no corner rounding while maximized (and nonOccluding stays true so background <video> never whites out)
  backdrop.apply(mockWin, { blur: true, transparent: true, cornerRound: !maximized });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: false, nonOccluding: true });

  // 3. Toggle Blur OFF while still maximized -> same window, still maximized
  backdrop.apply(mockWin, { blur: false, transparent: true, cornerRound: !maximized });
  assert.equal(maximized, true);

  // 4. Press Restore -> window unmaximizes cleanly back to original bounds
  snap.applyZone('maximize');
  assert.equal(maximized, false);
  assert.deepEqual(bounds, { x: 120, y: 80, width: 920, height: 700 });
  backdrop.apply(mockWin, { cornerRound: !maximized });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true, nonOccluding: true });
});

test('backdrop-sampler analyzes BGRA regions, unblends translucent tint, and applies hysteresis cleanly', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const {
    analyzeBgraRegionLuminance,
    resolveAdaptiveInkPolarity,
  } = require('../desktop/backdrop-sampler.js');

  function makeBgra(w, h, r, g, b) {
    const buf = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      buf[i * 4] = b;
      buf[i * 4 + 1] = g;
      buf[i * 4 + 2] = r;
      buf[i * 4 + 3] = 255;
    }
    return buf;
  }

  // Light background behind 100% transparent panel -> dark ink
  const lightBmp = makeBgra(60, 40, 245, 245, 245);
  const lightLum = analyzeBgraRegionLuminance(lightBmp, 60, 40, { x: 0, y: 0, width: 60, height: 40 }, { panelAlpha: 0 });
  assert.ok(lightLum > 0.9);
  assert.equal(resolveAdaptiveInkPolarity(lightLum, 'light'), 'dark');

  // Dark background behind 100% transparent panel -> light ink
  const darkBmp = makeBgra(60, 40, 20, 22, 28);
  const darkLum = analyzeBgraRegionLuminance(darkBmp, 60, 40, { x: 0, y: 0, width: 60, height: 40 }, { panelAlpha: 0 });
  assert.ok(darkLum < 0.15);
  assert.equal(resolveAdaptiveInkPolarity(darkLum, 'dark'), 'light');

  // Semi-transparent dark panel (alpha=0.5) over bright white screen: measured ~141, unblended should recover ~255
  const blendedBmp = makeBgra(60, 40, 141, 143, 146);
  const recoveredLum = analyzeBgraRegionLuminance(blendedBmp, 60, 40, { x: 0, y: 0, width: 60, height: 40 }, {
    panelAlpha: 0.5,
    panelRgb: [28, 31, 38],
  });
  assert.ok(recoveredLum > 0.9);
  assert.equal(resolveAdaptiveInkPolarity(recoveredLum, 'light'), 'dark');

  // Hysteresis band 0.45..0.55 prevents rapid flipping
  assert.equal(resolveAdaptiveInkPolarity(0.50, 'light'), 'light');
  assert.equal(resolveAdaptiveInkPolarity(0.50, 'dark'), 'dark');
  assert.equal(resolveAdaptiveInkPolarity(0.56, 'light'), 'dark');
  assert.equal(resolveAdaptiveInkPolarity(0.44, 'dark'), 'light');
});

test('createBackdropManager supports toggling Acrylic/Vibrancy normally during Fullscreen', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createBackdropManager } = require('../desktop/backdrop-manager.js');

  const dwmCalls = [];
  const winMgr = createBackdropManager({
    platform: 'win32',
    winDwm: {
      applyDwmBackdrop: (_win, opts) => {
        dwmCalls.push(opts);
        return 'dwm-ok';
      },
    },
  });
  const mockWin = { isDestroyed: () => false };

  // Enable blur while windowed
  assert.equal(winMgr.apply(mockWin, { blur: true, transparent: true, cornerRound: true, fullscreen: false }), 'win-dwm-acrylic');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true, nonOccluding: false });

  // Enter fullscreen -> Blur stays active and can be toggled OFF/ON normally via Blur button
  assert.equal(winMgr.apply(mockWin, { fullscreen: true, cornerRound: false }), 'win-dwm-acrylic');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: false, nonOccluding: true });
  assert.equal(winMgr.apply(mockWin, { blur: false, fullscreen: true, cornerRound: false }), 'win-dwm-none');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: false, nonOccluding: true });
  assert.equal(winMgr.apply(mockWin, { blur: true, fullscreen: true, cornerRound: false }), 'win-dwm-acrylic');
  assert.equal(winMgr.getState().blur, true);

  // Leave fullscreen -> user's blur setting remains preserved
  assert.equal(winMgr.apply(mockWin, { fullscreen: false, cornerRound: true }), 'win-dwm-acrylic');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true, nonOccluding: false });

  // macOS Vibrancy: toggles normally in fullscreen too
  const vibCalls = [];
  const macMgr = createBackdropManager({ platform: 'darwin' });
  const macWin = { isDestroyed: () => false, setVibrancy: v => vibCalls.push(v) };
  assert.equal(macMgr.apply(macWin, { blur: true, transparent: true, fullscreen: false }), 'vibrancy-hud');
  assert.equal(macMgr.apply(macWin, { fullscreen: true }), 'vibrancy-hud');
  assert.equal(macMgr.apply(macWin, { blur: false, fullscreen: true }), 'vibrancy-none');
  assert.equal(macMgr.apply(macWin, { blur: true, fullscreen: false }), 'vibrancy-hud');
  assert.deepEqual(vibCalls, ['hud', 'hud', null, 'hud']);

  // Fallback Electron setBackgroundMaterial when DWM is unavailable: toggles cleanly in both windowed & fullscreen
  const fallbackMaterials = [];
  const fbMgr = createBackdropManager({
    platform: 'win32',
    winDwm: { applyDwmBackdrop: () => 'dwm-unavailable' },
  });
  const fbWin = {
    isDestroyed: () => false,
    setBackgroundMaterial: m => fallbackMaterials.push(m),
  };
  assert.equal(fbMgr.apply(fbWin, { blur: true, transparent: true, fullscreen: false }), 'win-acrylic');
  assert.equal(fbMgr.apply(fbWin, { blur: false }), 'win-none-fallback');
  assert.equal(fbMgr.apply(fbWin, { blur: true, fullscreen: true }), 'win-acrylic');
  assert.equal(fbMgr.apply(fbWin, { blur: false, fullscreen: true }), 'win-none-fallback');
  assert.deepEqual(fallbackMaterials, ['acrylic', 'none', 'acrylic', 'none']);
});

test('createWinDwm.isDisplayFullscreen detects fullscreen video/browser windows while ignoring shell desktop, own BigInt HWND, and maximized browsers', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createWinDwm } = require('../desktop/win-dwm.js');

  const ownHwnd = 1001;
  const monHandle = 77;
  let scenario = 'desktop-only';

  function writeStr(buf, str) {
    for (let i = 0; i < str.length; i++) buf[i] = str.charCodeAt(i);
    return str.length;
  }

  const mockKoffi = {
    struct: () => ({}),
    load(dll) {
      if (dll === 'dwmapi.dll') {
        return {
          func(sig) {
            if (sig.includes('DwmGetWindowAttribute')) return (_hwnd, _attr, outBuf) => { outBuf[0] = 0; return 0; };
            return () => 0;
          },
        };
      }
      if (dll === 'shell32.dll') {
        return {
          func() {
            return (qunsBuf) => {
              qunsBuf[0] = scenario === 'd3d-fullscreen' ? 3 : (scenario === 'youtube-fullscreen' ? 2 : 5);
              return 0;
            };
          },
        };
      }
      if (dll === 'user32.dll') {
        const windowsByScenario = {
          'desktop-only': [
            { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0, zoomed: 0 },
            { hwnd: 2001, cls: 'Progman', rect: [0, 0, 1920, 1080], style: 0, zoomed: 0 },
          ],
          'maximized-chrome': [
            { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [100, 100, 900, 700], style: 0, zoomed: 0 },
            { hwnd: 2002, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1040], style: 0x00c00000, zoomed: 1 },
          ],
          'maximized-autohide-taskbar': [
            { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [100, 100, 900, 700], style: 0, zoomed: 0 },
            { hwnd: 2004, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0x00c00000, zoomed: 1, workFull: true },
          ],
          'youtube-fullscreen': [
            { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [100, 100, 900, 700], style: 0, zoomed: 0 },
            { hwnd: 2003, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0x00000000, zoomed: 0 },
          ],
          'youtube-fullscreen-with-caption': [
            { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [100, 100, 900, 700], style: 0, zoomed: 0 },
            { hwnd: 2005, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0x00c00000, zoomed: 0, workFull: true },
          ],
          'd3d-fullscreen': [],
        };
        return {
          func(sig) {
            if (sig.includes('GetTopWindow')) return () => (windowsByScenario[scenario][0]?.hwnd || 0);
            if (sig.includes('GetWindow(')) {
              return (cur) => {
                const list = windowsByScenario[scenario];
                const idx = list.findIndex(w => w.hwnd === cur);
                return idx >= 0 && idx + 1 < list.length ? list[idx + 1].hwnd : 0;
              };
            }
            if (sig.includes('IsWindowVisible')) return () => 1;
            if (sig.includes('IsIconic')) return () => 0;
            if (sig.includes('IsZoomed')) {
              return (hwnd) => windowsByScenario[scenario].find(x => x.hwnd === hwnd)?.zoomed ?? 0;
            }
            if (sig.includes('MonitorFromWindow')) return () => monHandle;
            if (sig.includes('GetMonitorInfoW')) {
              return (_hMon, out) => {
                const fullWork = Boolean(windowsByScenario[scenario].find(x => x.workFull));
                out.set([40, 0, 0, 1920, 1080, 0, 0, 1920, fullWork ? 1080 : 1040, 1]);
                return 1;
              };
            }
            if (sig.includes('GetWindowRect')) {
              return (hwnd, out) => {
                const w = windowsByScenario[scenario].find(x => x.hwnd === hwnd);
                if (!w) return 0;
                out.set(w.rect);
                return 1;
              };
            }
            if (sig.includes('GetClassNameW')) {
              return (hwnd, out) => {
                const w = windowsByScenario[scenario].find(x => x.hwnd === hwnd);
                return w ? writeStr(out, w.cls) : 0;
              };
            }
            if (sig.includes('GetWindowLongW')) {
              return (hwnd) => windowsByScenario[scenario].find(x => x.hwnd === hwnd)?.style ?? 0;
            }
            return () => 0;
          },
        };
      }
      throw new Error(`Unexpected DLL: ${dll}`);
    },
  };

  const dwm = createWinDwm({ platform: 'win32', loadKoffi: () => mockKoffi });
  const hwndBuf = Buffer.alloc(8);
  hwndBuf.writeBigUInt64LE(BigInt(ownHwnd), 0);
  const win = {
    isDestroyed: () => false,
    isFullScreen: () => false,
    getNativeWindowHandle: () => hwndBuf,
  };

  scenario = 'desktop-only';
  assert.equal(dwm.isDisplayFullscreen(win), false);

  scenario = 'maximized-chrome';
  assert.equal(dwm.isDisplayFullscreen(win), false);

  scenario = 'maximized-autohide-taskbar';
  assert.equal(dwm.isDisplayFullscreen(win), false);

  scenario = 'youtube-fullscreen';
  assert.equal(dwm.isDisplayFullscreen(win), true);

  scenario = 'youtube-fullscreen-with-caption';
  assert.equal(dwm.isDisplayFullscreen(win), true);

  scenario = 'd3d-fullscreen';
  assert.equal(dwm.isDisplayFullscreen(win), true);

  // Own BrowserWindow fullscreen always returns true immediately
  assert.equal(dwm.isDisplayFullscreen({ ...win, isFullScreen: () => true }), true);

  // Ignoring helper HWND (e.g. headerGlassWin) prevents false fullscreen detection
  scenario = 'youtube-fullscreen';
  assert.equal(dwm.isDisplayFullscreen(win, [2003]), false);
});

test('createWinDwm applies non-occluding COMPLEXREGION to keep background <video> visible and positions behind anchor via SetWindowPos', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createWinDwm } = require('../desktop/win-dwm.js');

  let winRect = [0, 0, 1920, 1032];
  let nextHandle = 500;
  const createdRects = [];
  const combineCalls = [];
  const setRgnCalls = [];
  const setPosCalls = [];

  const mockKoffi = {
    struct: () => ({}),
    load(dll) {
      if (dll === 'dwmapi.dll') return { func: () => () => 0 };
      if (dll === 'gdi32.dll') {
        return {
          func(sig) {
            if (sig.includes('CreateRectRgn')) {
              return (x1, y1, x2, y2) => {
                const h = ++nextHandle;
                createdRects.push({ h, x1, y1, x2, y2 });
                return h;
              };
            }
            if (sig.includes('CombineRgn')) {
              return (dst, s1, s2, mode) => {
                combineCalls.push({ dst, s1, s2, mode });
                return 3; // COMPLEXREGION
              };
            }
            return () => 1;
          },
        };
      }
      if (dll === 'user32.dll') {
        return {
          func(sig) {
            if (sig.includes('GetWindowRect')) return (_hwnd, out) => { out.set(winRect); return 1; };
            if (sig.includes('SetWindowRgn')) return (hwnd, hrgn, redraw) => { setRgnCalls.push({ hwnd, hrgn, redraw }); return 1; };
            if (sig.includes('SetWindowPos')) {
              return (hwnd, insertAfter, x, y, cx, cy, flags) => {
                setPosCalls.push({ hwnd, insertAfter, x, y, cx, cy, flags });
                return 1;
              };
            }
            return () => 0;
          },
        };
      }
      throw new Error(`Unexpected DLL: ${dll}`);
    },
  };

  const dwm = createWinDwm({ platform: 'win32', loadKoffi: () => mockKoffi });
  const mainBuf = Buffer.alloc(8);
  mainBuf.writeBigUInt64LE(1001n, 0);
  const helperBuf = Buffer.alloc(8);
  helperBuf.writeBigUInt64LE(1002n, 0);
  const mainWin = { isDestroyed: () => false, getNativeWindowHandle: () => mainBuf };
  const helperWin = { isDestroyed: () => false, getNativeWindowHandle: () => helperBuf, setBounds: () => {} };

  // Maximized or windowed Blur-OFF -> applies 1x1 bottom-right COMPLEXREGION
  assert.equal(dwm.applyDwmBackdrop(mainWin, { acrylic: false, roundCorners: false, nonOccluding: true }), 'dwm-ok');
  assert.equal(combineCalls.length, 1);
  assert.equal(combineCalls[0].mode, 4);
  assert.deepEqual(createdRects.slice(-2).map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]), [
    [0, 0, 1920, 1032],
    [1919, 1031, 1920, 1032],
  ]);
  assert.equal(setRgnCalls.length, 1);

  // Same dimensions -> cached, no duplicate SetWindowRgn
  assert.equal(dwm.applyDwmBackdrop(mainWin, { acrylic: true, roundCorners: false, nonOccluding: true }), 'dwm-ok');
  assert.equal(setRgnCalls.length, 1);

  // Windowed Blur-ON (rounded Acrylic corners) -> clears region back to 0
  assert.equal(dwm.applyDwmBackdrop(mainWin, { acrylic: true, roundCorners: true, nonOccluding: false }), 'dwm-ok');
  assert.equal(setRgnCalls.at(-1).hrgn, 0);

  // placeWindowBehind uses SetWindowPos(helperHwnd, mainHwnd, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW)
  assert.equal(dwm.placeWindowBehind(helperWin, mainWin, { x: 10, y: 20, width: 900, height: 43 }), true);
  assert.equal(setPosCalls.length, 1);
  assert.equal(setPosCalls[0].hwnd, 1002n);
  assert.equal(setPosCalls[0].insertAfter, 1001n);
});

test('createHeaderBlurManager shows click-through Acrylic strip strictly behind mainWindow at 90%/100% (including Fullscreen) when Blur is OFF and hides in <90%, Blur-ON, or minimized', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createHeaderBlurManager } = require('../desktop/header-blur-manager.js');

  const createdWins = [];
  class MockBrowserWindow {
    constructor(opts) {
      this.opts = opts;
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      this.visible = Boolean(opts.show);
      this.alwaysOnTop = Boolean(opts.alwaysOnTop);
      this.destroyed = false;
      this.ignoreMouse = null;
      this.hwndBuf = Buffer.alloc(8);
      this.hwndBuf.writeBigUInt64LE(2002n, 0);
      createdWins.push(this);
    }
    setIgnoreMouseEvents(v) { this.ignoreMouse = v; }
    loadURL() {}
    on() {}
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    setBounds(b) { this.bounds = { ...b }; }
    setAlwaysOnTop(v) { this.alwaysOnTop = Boolean(v); }
    show() { this.visible = true; }
    showInactive() { this.visible = true; }
    hide() { this.visible = false; }
    destroy() { this.destroyed = true; this.visible = false; }
    getNativeWindowHandle() { return this.hwndBuf; }
  }

  let mainBounds = { x: 100, y: 80, width: 900, height: 700 };
  let minimized = false;
  let pinned = false;
  const backdropState = { transparent: true, themeLocked: false, blur: false, fullscreen: false, cornerRound: true, headerHeight: 43 };
  const mainHwndBuf = Buffer.alloc(8);
  mainHwndBuf.writeBigUInt64LE(1001n, 0);
  const mainWin = {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => minimized,
    getBounds: () => ({ ...mainBounds }),
    getNativeWindowHandle: () => mainHwndBuf,
  };

  const behindCalls = [];
  const dwmCalls = [];
  const mockDwm = {
    applyDwmBackdrop: (_win, opts) => { dwmCalls.push(opts); return 'dwm-ok'; },
    placeWindowBehind: (t, a, b) => {
      if (b) t.setBounds(b);
      t.visible = true;
      behindCalls.push({ t, a, b });
      return true;
    },
  };

  const mgr = createHeaderBlurManager({
    BrowserWindow: MockBrowserWindow,
    winDwm: mockDwm,
    getMainWindow: () => mainWin,
    getState: () => ({ ...backdropState }),
    isPinned: () => pinned,
    isMinimized: () => minimized,
    platform: 'win32',
  });

  // Below 90% transparency (themeLocked: false) -> helper window is NOT even created/shown
  assert.equal(mgr.sync(), false);
  assert.equal(createdWins.length, 0);

  // Reach 90% with Blur OFF -> helper window created, click-through, non-focusable, behind mainWin
  backdropState.themeLocked = true;
  assert.equal(mgr.sync(), true);
  assert.equal(createdWins.length, 1);
  const hWin = createdWins[0];
  assert.equal(hWin.opts.focusable, false);
  assert.equal(hWin.opts.skipTaskbar, true);
  assert.equal(hWin.ignoreMouse, true);
  assert.deepEqual(hWin.bounds, { x: 100, y: 80, width: 900, height: 43 });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true, nonOccluding: true, noBorder: true, forceRegion: true });
  assert.equal(mgr.getHwnd(), 2002n);

  // Drag/resize mainWindow + 100% header scale change -> syncPosition tracks bounds & updates non-occluding region
  mainBounds = { x: 0, y: 0, width: 1920, height: 1032 };
  backdropState.headerHeight = 52;
  pinned = true;
  assert.equal(mgr.syncPosition(), true);
  assert.equal(hWin.alwaysOnTop, true);
  assert.deepEqual(hWin.bounds, { x: 0, y: 0, width: 1920, height: 52 });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true, nonOccluding: true, noBorder: true, forceRegion: true });

  // Main-window Blur turned ON -> helper strip hides cleanly (main window already blurs natively)
  backdropState.blur = true;
  assert.equal(mgr.sync(), false);
  assert.equal(hWin.visible, false);

  // Back to Blur OFF at 100% -> re-shows cleanly
  backdropState.blur = false;
  assert.equal(mgr.sync(), true);
  assert.equal(hWin.visible, true);

  // Fullscreen enters -> helper strip REMAINS visible at 90%/100% when main Blur is OFF, and hides if main Blur toggles ON
  backdropState.fullscreen = true;
  assert.equal(mgr.sync(), true);
  assert.equal(hWin.visible, true);
  backdropState.blur = true;
  assert.equal(mgr.sync(), false);
  assert.equal(hWin.visible, false);
  backdropState.blur = false;
  assert.equal(mgr.sync(), true);
  assert.equal(hWin.visible, true);

  // Exit fullscreen & minimize -> hides; cleanup destroys
  backdropState.fullscreen = false;
  assert.equal(mgr.sync(), true);
  minimized = true;
  assert.equal(mgr.sync(), false);
  assert.equal(hWin.visible, false);

  mgr.destroy();
  assert.equal(hWin.destroyed, true);
});

test('createWinDwm hides matching-monitor Windows taskbar during fullscreen and restores it on exit or unrelated foreground focus', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createWinDwm } = require('../desktop/win-dwm.js');

  const ownHwnd = 1001;
  const videoHwnd = 2003;
  const otherAppHwnd = 3001;
  const primaryTrayHwnd = 9001;
  const secondaryTraySameMon = 9002;
  const secondaryTrayOtherMon = 9003;
  let fgHwnd = ownHwnd;

  const showCalls = [];
  const trayMonitorMap = new Map([
    [ownHwnd, 77],
    [videoHwnd, 77],
    [otherAppHwnd, 77],
    [primaryTrayHwnd, 77],
    [secondaryTraySameMon, 77],
    [secondaryTrayOtherMon, 88],
  ]);

  function writeStr(buf, str) {
    for (let i = 0; i < str.length; i++) buf[i] = str.charCodeAt(i);
    return str.length;
  }

  const winList = [
    { hwnd: ownHwnd, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0, zoomed: 0 },
    { hwnd: videoHwnd, cls: 'Chrome_WidgetWin_1', rect: [0, 0, 1920, 1080], style: 0, zoomed: 0 },
  ];

  const mockKoffi = {
    struct: () => ({}),
    load(dll) {
      if (dll === 'dwmapi.dll') return { func: () => () => 0 };
      if (dll === 'shell32.dll') {
        return { func: () => (buf) => { buf[0] = 5; return 0; } };
      }
      if (dll === 'user32.dll') {
        return {
          func(sig) {
            if (sig.includes('FindWindowExA')) {
              return (_parent, after, cls) => {
                if (cls === 'Shell_TrayWnd') return after === 0 ? primaryTrayHwnd : 0;
                if (cls === 'Shell_SecondaryTrayWnd') {
                  if (after === 0) return secondaryTraySameMon;
                  if (after === secondaryTraySameMon) return secondaryTrayOtherMon;
                }
                return 0;
              };
            }
            if (sig.includes('ShowWindow')) {
              return (hwnd, cmd) => { showCalls.push({ hwnd, cmd }); return 1; };
            }
            if (sig.includes('MonitorFromWindow')) {
              return (hwnd) => trayMonitorMap.get(hwnd) || 77;
            }
            if (sig.includes('GetForegroundWindow')) return () => fgHwnd;
            if (sig.includes('GetTopWindow')) return () => winList[0].hwnd;
            if (sig.includes('GetWindow(')) {
              return (cur) => {
                const idx = winList.findIndex(w => w.hwnd === cur);
                return idx >= 0 && idx + 1 < winList.length ? winList[idx + 1].hwnd : 0;
              };
            }
            if (sig.includes('IsWindowVisible')) return () => 1;
            if (sig.includes('IsIconic')) return () => 0;
            if (sig.includes('IsZoomed')) return () => 0;
            if (sig.includes('GetMonitorInfoW')) {
              return (_mon, out) => { out.set([40, 0, 0, 1920, 1080, 0, 0, 1920, 1040, 1]); return 1; };
            }
            if (sig.includes('GetWindowRect')) {
              return (hwnd, out) => {
                const w = winList.find(x => x.hwnd === hwnd);
                if (!w) return 0;
                out.set(w.rect);
                return 1;
              };
            }
            if (sig.includes('GetClassNameW')) {
              return (hwnd, out) => {
                const w = winList.find(x => x.hwnd === hwnd);
                return w ? writeStr(out, w.cls) : 0;
              };
            }
            if (sig.includes('GetWindowLongW')) return () => 0;
            return () => 0;
          },
        };
      }
      throw new Error(`Unexpected DLL: ${dll}`);
    },
  };

  const dwm = createWinDwm({ platform: 'win32', loadKoffi: () => mockKoffi });
  const hwndBuf = Buffer.alloc(8);
  hwndBuf.writeBigUInt64LE(BigInt(ownHwnd), 0);
  const win = {
    isDestroyed: () => false,
    isFullScreen: () => false,
    getNativeWindowHandle: () => hwndBuf,
  };

  // Focus on MathGlass or fullscreen Chrome video -> fullscreen detected cleanly
  fgHwnd = ownHwnd;
  assert.equal(dwm.isDisplayFullscreen(win), true);
  fgHwnd = videoHwnd;
  assert.equal(dwm.isDisplayFullscreen(win), true);

  // Focus switches to another unrelated app on same monitor -> stops treating display as active fullscreen
  fgHwnd = otherAppHwnd;
  assert.equal(dwm.isDisplayFullscreen(win), false);

  // Hide taskbar on fullscreen monitor only (ignores monitor 88)
  assert.equal(dwm.syncFullscreenTaskbar(win, true), true);
  assert.deepEqual(showCalls, [
    { hwnd: primaryTrayHwnd, cmd: 0 },
    { hwnd: secondaryTraySameMon, cmd: 0 },
  ]);

  // Restore taskbar cleanly via SW_SHOWNA (8)
  showCalls.length = 0;
  assert.equal(dwm.syncFullscreenTaskbar(win, false), true);
  assert.deepEqual(showCalls, [
    { hwnd: primaryTrayHwnd, cmd: 8 },
    { hwnd: secondaryTraySameMon, cmd: 8 },
  ]);

  // Calling restoreTaskbar when nothing is hidden returns false safely
  assert.equal(dwm.restoreTaskbar(), false);
});

test('desktop build configuration embeds valid multi-size icon.ico and 256x256 icon.png for electron-builder', async () => {
  const fs = await import('node:fs');
  const pkgRaw = fs.readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8');
  const pkg = JSON.parse(pkgRaw);

  assert.equal(pkg.build.icon, 'build/icon.png');
  assert.equal(pkg.build.directories.buildResources, 'build');
  assert.equal(pkg.build.win.icon, 'build/icon.ico');
  assert.equal(pkg.build.nsis.installerIcon, 'build/icon.ico');
  assert.equal(pkg.build.nsis.uninstallerIcon, 'build/icon.ico');
  assert.equal(pkg.build.nsis.installerHeaderIcon, 'build/icon.ico');
  assert.equal(pkg.build.mac.icon, 'build/icon.png');
  assert.equal(pkg.build.linux.icon, 'build/icon.png');

  const icoBuf = fs.readFileSync(new URL('../desktop/build/icon.ico', import.meta.url));
  assert.equal(icoBuf.readUInt16LE(0), 0);
  assert.equal(icoBuf.readUInt16LE(2), 1);
  const iconCount = icoBuf.readUInt16LE(4);
  assert.ok(iconCount >= 4);

  const dims = [];
  for (let i = 0; i < iconCount; i++) {
    const base = 6 + i * 16;
    const w = icoBuf.readUInt8(base) || 256;
    const h = icoBuf.readUInt8(base + 1) || 256;
    dims.push(`${w}x${h}`);
  }
  assert.ok(dims.includes('256x256'));
  assert.ok(dims.includes('48x48'));
  assert.ok(dims.includes('16x16'));

  const pngBuf = fs.readFileSync(new URL('../desktop/build/icon.png', import.meta.url));
  assert.equal(pngBuf.readUInt32BE(16), 256);
  assert.equal(pngBuf.readUInt32BE(20), 256);
  assert.equal(pngBuf[25], 6); // 8-bit RGBA
});

test('P2.2 Desktop Maximize keeps Windows taskbar visible (workArea) while Ctrl+F11 toggles True Fullscreen', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createSnapManager } = require('../desktop/snap-manager.js');

  let maximized = false;
  let fullScreen = false;
  let workAreaMaximized = false;
  let curBounds = { x: 120, y: 80, width: 920, height: 700 };
  const workArea = { x: 0, y: 0, width: 1920, height: 1032 };
  const setBoundsCalls = [];

  const mockWin = {
    isDestroyed: () => false,
    isMaximized: () => maximized,
    isFullScreen: () => fullScreen,
    getBounds: () => ({ ...curBounds }),
    setBounds(b) {
      curBounds = { ...b };
      setBoundsCalls.push({ ...b });
    },
    setResizable() {},
    setMovable() {},
    setMinimumSize() {},
    maximize() {
      maximized = true;
      // Simulate frameless Win32 quirk expanding into taskbar 1080px
      curBounds = { x: -8, y: -8, width: 1936, height: 1096 };
    },
    unmaximize() {
      maximized = false;
    },
    setFullScreen(flag) {
      fullScreen = Boolean(flag);
    },
  };

  const snapMgr = createSnapManager({
    BrowserWindow: function () {},
    screen: { getDisplayMatching: () => ({ workArea }) },
    getWindow: () => mockWin,
    isFullOrMaximized: () => maximized || fullScreen || workAreaMaximized,
    syncWindowLockState: () => {},
    emitWindowState: () => {},
    setWorkAreaMaximized: flag => { workAreaMaximized = Boolean(flag); },
  });

  // 1. Plain Maximize / F11 maximizes inside display.workArea without hiding taskbar or entering fullscreen
  snapMgr.applyZone('maximize');
  assert.equal(fullScreen, false);
  assert.equal(workAreaMaximized, true);
  assert.deepEqual(curBounds, workArea, 'Oversized frameless maximize bounds must clamp strictly to display.workArea');

  // Even if OS clears win.isMaximized() after setBounds(workArea), restoring via applyZone('maximize') returns to preSnapBounds
  maximized = false;
  snapMgr.applyZone('maximize');
  assert.equal(workAreaMaximized, false);
  assert.deepEqual(curBounds, { x: 120, y: 80, width: 920, height: 700 });
  assert.ok(setBoundsCalls.length >= 2);

  // 2. Verify F11 vs Ctrl+F11 shortcut dispatch & desktop main.js / ipc-handlers.js separation
  const fs = await import('node:fs');
  const ipcSrc = fs.readFileSync(new URL('../desktop/ipc-handlers.js', import.meta.url), 'utf8');
  const mainSrc = fs.readFileSync(new URL('../desktop/main.js', import.meta.url), 'utf8');
  const shortcutsSrc = fs.readFileSync(new URL('../js/popup/shortcuts/index.js', import.meta.url), 'utf8');

  assert.match(ipcSrc, /else if\s*\(action\s*===\s*'maximize'\)\s*snapManager\.applyZone\('maximize'\)/);
  assert.match(ipcSrc, /else if\s*\(action\s*===\s*'fullscreen'\)\s*\{[\s\S]*?nextFs\s*=\s*!win\.isFullScreen\(\)[\s\S]*?win\.setFullScreen\(nextFs\)/);
  assert.match(ipcSrc, /if\s*\(opts\??\.maximize\)\s*\{[\s\S]*?snapManager\.applyZone\('maximize'/);
  assert.match(mainSrc, /input\.key\s*===\s*'F11'/);
  assert.match(shortcutsSrc, /e\.key\s*===\s*'F11'[\s\S]*?wantFullscreen\s*=\s*Boolean\(e\.ctrlKey\s*\|\|\s*e\.metaKey\)[\s\S]*?winAction\(wantFullscreen\s*\?\s*'fullscreen'\s*:\s*'maximize'\)/);
});

