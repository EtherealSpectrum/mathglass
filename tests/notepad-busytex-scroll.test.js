import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...cls) { cls.forEach(c => set.add(c)); },
    remove(...cls) { cls.forEach(c => set.delete(c)); },
    toggle(c, f) { const next = f === undefined ? !set.has(c) : Boolean(f); if (next) set.add(c); else set.delete(c); return next; },
    contains(c) { return set.has(c); },
  };
}

function setupFakeNotepadDom({
  wrapRect = { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 },
  clientWidth = 304,
  clientHeight = 200,
  scrollWidth = 700,
  scrollHeight = 400,
  initialScrollLeft = 0,
  value = '$$a + b + c + x^{2}$$',
  cursorPos = value.length - 2,
  imgRect = { left: 10, top: 20, right: 650, bottom: 60, width: 640, height: 40 },
  caretRect = { left: 625, top: 22, right: 628, bottom: 56, width: 3, height: 34 },
} = {}) {
  const rafQueue = [];
  globalThis.requestAnimationFrame = fn => {
    rafQueue.push(fn);
    return rafQueue.length;
  };
  globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };

  const caretEl = {
    classList: makeClassList(['mg-katex-caret']),
    getBoundingClientRect() {
      const sl = previewWrap.scrollLeft;
      return {
        left: caretRect.left - sl,
        top: caretRect.top,
        right: caretRect.right - sl,
        bottom: caretRect.bottom,
        width: caretRect.width,
        height: caretRect.height,
      };
    },
  };

  const btImg = {
    getBoundingClientRect() {
      const sl = previewWrap.scrollLeft;
      return {
        left: imgRect.left - sl,
        top: imgRect.top,
        right: imgRect.right - sl,
        bottom: imgRect.bottom,
        width: imgRect.width,
        height: imgRect.height,
      };
    },
  };

  const syncLayer = {
    style: { transform: '' },
    innerHTML: '',
    setAttribute() {},
    querySelector(sel) {
      if (sel.includes('mg-katex-caret') || sel.includes('rect[fill')) return caretEl;
      return null;
    },
    querySelectorAll() { return []; },
  };

  const btHost = {
    hasAttribute() { return false; },
    querySelector(sel) {
      if (sel === '.mg-busytex-box') return btHost;
      if (sel === '.mg-busytex-img') return btImg;
      if (sel === '.mg-busytex-sync-layer') return syncLayer;
      return null;
    },
  };

  const mathBlock = {
    isConnected: true,
    classList: makeClassList(['np-math-display']),
    dataset: {},
    innerHTML: '<div class="mg-busytex-host"></div>',
    scrollLeft: 0,
    scrollWidth: 680,
    clientWidth: 680,
    _attrs: new Map([
      ['data-np-start', '0'],
      ['data-np-end', String(value.length)],
      ['data-np-cstart', '2'],
      ['data-np-cend', String(value.length - 2)],
      ['data-np-display', '1'],
    ]),
    getAttribute(k) { return this._attrs.get(k) ?? null; },
    closest() { return null; },
    querySelector(sel) {
      if (sel === '.mg-busytex-host') return btHost;
      if (sel === '.mg-busytex-host .mg-busytex-img') return btImg;
      return null;
    },
    querySelectorAll() { return []; },
    getBoundingClientRect() {
      const sl = previewWrap.scrollLeft;
      return { left: -sl, top: 12, right: 680 - sl, bottom: 72, width: 680, height: 60 };
    },
  };

  const previewEl = {
    isConnected: true,
    querySelectorAll(sel) {
      if (sel === '[data-np-start][data-np-end]') return [mathBlock];
      return [];
    },
    querySelector() { return null; },
  };

  const previewWrap = {
    clientLeft: 0,
    clientTop: 0,
    clientWidth,
    clientHeight,
    scrollWidth,
    scrollHeight,
    scrollLeft: initialScrollLeft,
    scrollTop: 0,
    getBoundingClientRect() { return wrapRect; },
  };

  const ta = {
    value,
    selectionStart: cursorPos,
    selectionEnd: cursorPos,
    selectionDirection: 'forward',
  };

  const els = new Map([
    ['#notepad-input', ta],
    ['#notepad-preview-wrap', previewWrap],
    ['#notepad-preview', previewEl],
  ]);

  globalThis.document = {
    documentElement: {
      getAttribute() { return 'dark'; },
    },
    body: {
      classList: makeClassList([]),
    },
    querySelector(sel) { return els.get(sel) || null; },
    createElement() {
      return { className: '', setAttribute() {}, appendChild() {}, style: {} };
    },
  };
  globalThis.window = {
    __katexEngine: 'classic',
  };

  return { previewWrap, previewEl, mathBlock, btHost, ta, rafQueue };
}

test('scrollRectIntoWrap accounts for vertical scrollbar (clientWidth) when scrolling right', async () => {
  const env = setupFakeNotepadDom({
    wrapRect: { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 },
    clientWidth: 304,
    scrollWidth: 700,
    initialScrollLeft: 0,
  });

  const { scrollRectIntoWrap } = await import('../js/popup/notepad/cursor-sync.js');
  // Target right edge is at x=300; clientWidth=304 (viewRight=304), padX=32 -> must scroll right
  scrollRectIntoWrap(env.previewWrap, { left: 290, top: 20, right: 300, bottom: 50, width: 10, height: 30 }, 32, 18);
  assert.equal(env.previewWrap.scrollLeft, 28);
});

test('updateNotepadCursorTracking scrolls trailing BusyTeX image edge into view when caret is near right end', async () => {
  const value = '$$a + b + c + x^{2}$$';
  // Caret sits inside x^{2|} (before closing brace), so imgRect.right (650) > caretRect.right (628)
  const env = setupFakeNotepadDom({
    wrapRect: { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 },
    clientWidth: 304,
    scrollWidth: 700,
    initialScrollLeft: 320,
    value,
    cursorPos: value.length - 3,
    imgRect: { left: 10, top: 20, right: 650, bottom: 60, width: 640, height: 40 },
    caretRect: { left: 625, top: 22, right: 628, bottom: 56, width: 3, height: 34 },
  });

  const { state } = await import('../js/popup/settings/index.js');
  state.previewFollowEnabled = true;
  state.notepadUserScrolled = false;
  state.previewCaretEnabled = true;
  state.slotHintsEnabled = false;

  const { updateNotepadCursorTracking } = await import('../js/popup/notepad/cursor-sync.js');
  updateNotepadCursorTracking(true, false);
  env.rafQueue.splice(0).forEach(fn => fn());

  // Visible right edge after scroll = scrollLeft + 304; must be >= imgRect.right (650) + 36 => scrollLeft >= 382
  assert.ok(env.previewWrap.scrollLeft + env.previewWrap.clientWidth >= 650 + 36, `expected right edge + pad visible, got scrollLeft=${env.previewWrap.scrollLeft}`);
});

test('updateNotepadCursorTracking keeps focus on caret in multi-line BusyTeX formula when caret is far left of image right edge', async () => {
  const value = '$$a + b + c + d + e + f + g \\\\ x|$$';
  const env = setupFakeNotepadDom({
    wrapRect: { left: 0, top: 0, right: 320, bottom: 200, width: 320, height: 200 },
    clientWidth: 304,
    scrollWidth: 800,
    initialScrollLeft: 0,
    value,
    cursorPos: value.length - 3,
    imgRect: { left: 10, top: 20, right: 740, bottom: 90, width: 730, height: 70 },
    caretRect: { left: 180, top: 55, right: 183, bottom: 85, width: 3, height: 30 },
  });

  const { state } = await import('../js/popup/settings/index.js');
  state.previewFollowEnabled = true;
  state.notepadUserScrolled = false;
  state.previewCaretEnabled = true;
  state.slotHintsEnabled = false;

  const { updateNotepadCursorTracking } = await import('../js/popup/notepad/cursor-sync.js');
  updateNotepadCursorTracking(true, false);
  env.rafQueue.splice(0).forEach(fn => fn());

  // Caret at 180..183 is already comfortably inside [0, 304], should not jump to 740
  assert.equal(env.previewWrap.scrollLeft, 0);
});

test('notepad BusyTeX render upgrade forwards follow scroll state and triggers post-compile cursor tracking', () => {
  const renderSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'notepad', 'render.js'), 'utf8');
  assert.ok(renderSrc.includes('pendingBusyTexScroll'), 'expected pendingBusyTexScroll state across re-renders');
  assert.ok(
    /function scheduleNotepadBusyTexUpgrade\([^)]*shouldScroll\s*=\s*false,\s*forceScroll\s*=\s*false\)/.test(renderSrc),
    'expected scheduleNotepadBusyTexUpgrade to accept shouldScroll and forceScroll'
  );
  assert.ok(
    renderSrc.includes('updateNotepadCursorTracking(true, Boolean(forceScroll))'),
    'expected scheduleNotepadBusyTexUpgrade to re-run updateNotepadCursorTracking after compile completes'
  );
  assert.ok(
    renderSrc.includes('!state.notepadUserScrolled'),
    'expected post-compile follow to respect manual user scroll'
  );
});
