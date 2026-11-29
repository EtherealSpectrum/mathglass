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

test('createBackdropManager preserves plain transparency on Windows without calling setBackgroundMaterial("none")', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { createBackdropManager } = require('../desktop/backdrop-manager.js');

  const materials = [];
  let visible = true;
  const mockWin = {
    isDestroyed: () => false,
    isVisible: () => visible,
    setBackgroundMaterial: m => materials.push(m),
  };

  // Start with Blur OFF + Transparent ON -> must NOT call setBackgroundMaterial('none')
  const mgr = createBackdropManager({ platform: 'win32' });
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: true }), 'win-plain-preserved');
  assert.deepEqual(materials, []);

  // Opaque + Blur OFF -> must NOT call setBackgroundMaterial('none')
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: false }), 'win-plain-preserved');
  assert.deepEqual(materials, []);

  // Enable Blur + Transparent -> applies 'acrylic'
  assert.equal(mgr.apply(mockWin, { blur: true, transparent: true }), 'win-acrylic');
  assert.deepEqual(materials, ['acrylic']);

  // Dragging to 0% transparency while Blur stays ON -> does NOT call 'none'
  assert.equal(mgr.apply(mockWin, { blur: true, transparent: false }), 'win-plain-preserved');
  assert.deepEqual(materials, ['acrylic']);

  // Turning Blur OFF after Acrylic was applied -> triggers window swap instead of 'none'
  let swapped = 0;
  assert.equal(mgr.apply(mockWin, { blur: false, transparent: true }, { onNeedPlainSwap: () => swapped++ }), 'win-swap-plain');
  assert.equal(swapped, 1);
  assert.equal(materials.includes('none'), false);
});

