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
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true });

  assert.equal(mgr.apply(mockWin, { blur: true, transparent: true, cornerRound: true }), 'win-dwm-acrylic');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: true });

  // Turn blur OFF in-place (same window, rounded corners preserved, never calls 'none' on setBackgroundMaterial)
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: true, cornerRound: true }), 'win-dwm-none');
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true });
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

  // 2. Toggle Blur ON while maximized -> no corner rounding while maximized
  backdrop.apply(mockWin, { blur: true, transparent: true, cornerRound: !maximized });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: true, roundCorners: false });

  // 3. Toggle Blur OFF while still maximized -> same window, still maximized
  backdrop.apply(mockWin, { blur: false, transparent: true, cornerRound: !maximized });
  assert.equal(maximized, true);

  // 4. Press Restore -> window unmaximizes cleanly back to original bounds
  snap.applyZone('maximize');
  assert.equal(maximized, false);
  assert.deepEqual(bounds, { x: 120, y: 80, width: 920, height: 700 });
  backdrop.apply(mockWin, { cornerRound: !maximized });
  assert.deepEqual(dwmCalls.at(-1), { acrylic: false, roundCorners: true });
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

