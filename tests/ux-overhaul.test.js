import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { KEYS, DEFAULTS, LIMITS } from '../js/core/constants.js';
import { resolveSafeImageSrc, applyBbcodeTags } from '../js/popup/notepad/render-bbcode.js';
import { initEditorHandlers } from '../js/popup/editor/input-handlers.js';
import { initNotepadInputs } from '../js/popup/notepad/input-handlers.js';
import { state } from '../js/popup/settings.js';
import { resetAllDefaults } from '../js/popup/settings/defaults.js';
import {
  initMobileKeyboard,
  openMobileKeyboard,
  closeMobileKeyboard,
  isMobileKeyboardOpen,
  getMobileKeyboardVisibleHeight,
  getUpperRowsForLayer,
  snapKeyboardHeightPx,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
  setMobileKeyboardEnabled,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_SLIDE_DEADZONE_PX,
  DEFAULT_KBD_HEIGHT_PX,
} from '../js/popup/editor/mobile-keyboard.js';
import { localPathToFileUrl, resolvePickedFileImageSrc } from '../js/popup/notepad/actions-ui.js';
import { handleAndroidBack, closeActiveOverlays } from '../js/popup/shortcuts/index.js';
import { mountLayoutPickers } from '../js/popup/layout/layout-manager.js';
import {
  closeLatexAutocomplete,
  updateLatexAutocompleteFor,
} from '../js/popup/editor/autocomplete.js';

function makeMockEl(tagName = 'div') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const styleProps = new Map();

  const el = {
    tagName: tagName.toUpperCase(),
    id: '',
    type: '',
    value: '',
    title: '',
    textContent: '',
    innerHTML: '',
    disabled: false,
    readOnly: false,
    isConnected: true,
    scrollTop: 0,
    scrollLeft: 0,
    clientWidth: 360,
    clientHeight: 160,
    scrollHeight: 160,
    children,
    parentNode: null,
    dataset: {},
    style: {
      setProperty(k, v) { styleProps.set(k, String(v)); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
      removeProperty(k) { styleProps.delete(k); },
    },
    classList: {
      add(...c) { c.forEach(x => classes.add(x)); },
      remove(...c) { c.forEach(x => classes.delete(x)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return Boolean(force);
      },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(ch) {
      ch.parentNode = el;
      children.push(ch);
      return ch;
    },
    append(...nodes) {
      nodes.forEach(n => el.appendChild(n));
    },
    prepend(...nodes) {
      nodes.slice().reverse().forEach(n => {
        n.parentNode = el;
        children.unshift(n);
      });
    },
    insertBefore(node, ref) {
      node.parentNode = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, node);
      else children.push(node);
      return node;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      for (const n of nodes) {
        if (n?._isFragment) n.children.forEach(c => el.appendChild(c));
        else el.appendChild(n);
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (arr) listeners.set(type, arr.filter(f => f !== fn));
    },
    dispatch(type, overrides = {}) {
      const evt = {
        type,
        target: el,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() {},
        ...overrides,
      };
      for (const fn of (listeners.get(type) || [])) fn(evt);
      return evt;
    },
    dispatchEvent(evt) {
      return !el.dispatch(evt.type, evt).defaultPrevented;
    },
    focus() {},
    setSelectionRange(s, e) { el.selectionStart = s; el.selectionEnd = e; },
    setRangeText(rep, s, e) { el.value = el.value.slice(0, s) + rep + el.value.slice(e); },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (sel.startsWith('.') && cur.classList?.contains(sel.slice(1))) return cur;
        if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      const match = (ch, part) => {
        const p = part.trim();
        const getAttr = attr => {
          const v = ch.getAttribute?.(attr);
          if (v !== null && v !== undefined) return v;
          if (attr.startsWith('data-') && ch.dataset) {
            const camel = attr.slice(5).replace(/-([a-z])/g, (_, l) => l.toUpperCase());
            return ch.dataset[camel] ?? null;
          }
          return null;
        };
        if (p.startsWith('.')) {
          const base = p.slice(1).split('[')[0];
          if (!ch.classList?.contains(base)) return false;
          const attrM = p.match(/\[([^\]=]+)="([^"]*)"\]/);
          if (attrM) return getAttr(attrM[1]) === attrM[2];
          return true;
        }
        if (p.startsWith('#')) return ch.id === p.slice(1);
        const attrM = p.match(/^\[([^\]=]+)="([^"]*)"\]$/);
        if (attrM) return getAttr(attrM[1]) === attrM[2];
        return false;
      };
      for (const ch of children) {
        if (sel.split(',').some(part => match(ch, part))) return ch;
        const deep = ch.querySelector?.(sel);
        if (deep) return deep;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const ch of (node.children || [])) {
          if (sel.split(',').some(part => {
            const p = part.trim();
            if (p.startsWith('.')) return ch.classList?.contains(p.slice(1).split('[')[0]);
            if (p.startsWith('#')) return ch.id === p.slice(1);
            return false;
          })) out.push(ch);
          walk(ch);
        }
      };
      walk(el);
      return out;
    },
    getBoundingClientRect() {
      return { left: 20, top: 60, right: 120, bottom: 80, width: 100, height: 20 };
    },
  };
  Object.defineProperty(el, 'className', {
    get() { return Array.from(classes).join(' '); },
    set(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
  });
  return el;
}

test('P1.1 Android Back acts like Escape (closes overlays/keyboard cleanly without killing app)', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const mainActivity = fs.readFileSync(
    path.join(root, 'mobile/android/app/src/main/java/com/etherealspectrum/mathglass/MainActivity.java'),
    'utf8'
  );
  assert.match(mainActivity, /OnBackPressedCallback/);
  assert.match(mainActivity, /window\.__handleAndroidBack/);
  assert.match(mainActivity, /moveTaskToBack\(true\)/);
  assert.match(mainActivity, /setSoftKeyboardSuppressed/);
  assert.match(mainActivity, /hideSoftKeyboard/);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const settingsPopup = makeMockEl('div');
  settingsPopup.id = 'settings-popup';
  settingsPopup.classList.add('active');
  const matrixModal = makeMockEl('div');
  matrixModal.id = 'matrix-modal';
  matrixModal.classList.add('active');

  let bannerOpen = true;
  let kbdOpen = true;
  let acOpen = true;
  let readerOpen = true;

  globalThis.window = {
    __isLatexAutocompleteOpen: () => acOpen,
    __closeLatexAutocomplete: () => { acOpen = false; },
    __isUpdateBannerOpen: () => bannerOpen,
    __hideUpdateBanner: () => { bannerOpen = false; },
    __getNotepadViewMode: () => (readerOpen ? 'reader' : 'split'),
    __toggleNotepadReaderMode: () => { readerOpen = false; },
    __isMobileKeyboardOpen: () => kbdOpen,
    __closeMobileKeyboard: () => { kbdOpen = false; },
  };
  globalThis.document = {
    querySelector: sel => {
      if (sel === '#matrix-modal') return matrixModal;
      if (sel === '#settings-popup') return settingsPopup;
      return null;
    },
    querySelectorAll: () => [],
  };

  try {
    // 1. Autocomplete closed first
    assert.equal(handleAndroidBack(), true);
    assert.equal(acOpen, false);

    // 2. Modal closed next
    assert.equal(handleAndroidBack(), true);
    assert.equal(matrixModal.classList.contains('active'), false);

    // 3. Settings popup closed next
    assert.equal(handleAndroidBack(), true);
    assert.equal(settingsPopup.classList.contains('active'), false);

    // 4. Update banner closed next
    assert.equal(handleAndroidBack(), true);
    assert.equal(bannerOpen, false);

    // 5. Reader mode closed next
    assert.equal(handleAndroidBack(), true);
    assert.equal(readerOpen, false);

    // 6. Custom mobile keyboard closed next
    assert.equal(handleAndroidBack(), true);
    assert.equal(kbdOpen, false);

    // 7. Only when everything is closed does handleAndroidBack return false -> moveTaskToBack(true)
    assert.equal(closeActiveOverlays(), false);
    assert.equal(handleAndroidBack(), false);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('P1.1, P1.2 & P2.1 Mobile Keyboard: Gboard long-press tonos, 4-mode uniform Row 3/4, smooth drag clip & reopen bar', () => {
  assert.ok(KEYS.mobileKbdEnabled && KEYS.mobileKbdHeight && KEYS.mobileKbdKeyScale && KEYS.mobileKbdLayer && KEYS.mobileKbdHaptic);
  assert.equal(DEFAULTS.mobileKbdEnabled, true);
  assert.equal(DEFAULTS.mobileKbdHeight, 236);
  assert.equal(DEFAULTS.mobileKbdKeyScale, 1);
  assert.equal(DEFAULTS.mobileKbdLayer, 'latex');
  assert.equal(DEFAULTS.mobileKbdHaptic, true);
  assert.equal(LONG_PRESS_DELAY_MS, 280);
  assert.equal(DEFAULT_KBD_HEIGHT_PX, 236);

  // Magnet snap radius check (±12px around 236px)
  assert.equal(snapKeyboardHeightPx(225), 236);
  assert.equal(snapKeyboardHeightPx(247), 236);
  assert.equal(snapKeyboardHeightPx(280), 280);

  // Structural alignment check across ALL 4 layers: Row 3 edge-7-edge with trailing Backspace
  for (const layer of ['latex', 'el', 'en', 'sym']) {
    const pages = layer === 'sym' ? [0, 1] : [0];
    for (const p of pages) {
      const rows = getUpperRowsForLayer(layer, p);
      assert.equal(rows.length, 3, `Expected 3 upper rows for ${layer}`);
      const row3 = rows[2];
      assert.equal(row3.layout, 'edge-7-edge', `Row 3 layout must be edge-7-edge for ${layer}`);
      assert.equal(row3.keys.length, 9, `Row 3 must have 9 keys for ${layer}`);
      assert.equal(row3.keys.at(-1)?.action, 'backspace', `Row 3 rightmost key must be Backspace for ${layer}`);
      if (layer === 'el') {
        assert.equal(rows.flatMap(r => r.keys).some(k => k.action === 'tonos'), false, 'Greek layer must NOT have a separate tonos key');
      }
    }
  }

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;

  const body = makeMockEl('body');
  const notepadView = makeMockEl('section');
  notepadView.id = 'notepad-view';
  const latexTa = makeMockEl('textarea');
  latexTa.id = 'latex-input';
  latexTa.value = '';
  latexTa.selectionStart = 0;
  latexTa.selectionEnd = 0;
  body.appendChild(latexTa);
  body.appendChild(notepadView);

  const docEl = makeMockEl('html');
  docEl.setAttribute('data-mobile', 'true');
  const suppressedCalls = [];
  const winListeners = new Map();
  const timers = new Map();
  let nextTimerId = 1;

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.setTimeout = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  globalThis.clearTimeout = id => { timers.delete(id); };
  globalThis.window = {
    MathGlassAndroid: {
      setSoftKeyboardSuppressed: flag => suppressedCalls.push(flag),
      hideSoftKeyboard: () => {},
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (arr) winListeners.set(type, arr.filter(f => f !== fn));
    },
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __refreshLatexCaret: () => {},
  };
  const dispatchWin = (type, evt) => {
    for (const fn of (winListeners.get(type) || [])) fn(evt);
  };
  globalThis.document = {
    activeElement: latexTa,
    documentElement: docEl,
    body,
    createElement: tag => makeMockEl(tag),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: sel => {
      if (sel === '#notepad-view') return notepadView;
      if (sel === '#latex-input') return latexTa;
      if (sel === '#mg-mobile-keyboard') return body.querySelector('#mg-mobile-keyboard');
      if (sel === '.mg-kbd-reopen-bar') return body.querySelector('.mg-kbd-reopen-bar');
      return null;
    },
    querySelectorAll: sel => {
      if (sel.includes('#latex-input')) return [latexTa];
      return [];
    },
  };

  const ac = new AbortController();
  try {
    initMobileKeyboard(ac);
    assert.equal(latexTa.getAttribute('inputmode'), 'none');
    assert.equal(suppressedCalls.at(-1), true);

    const kbdEl = body.querySelector('#mg-mobile-keyboard');
    const reopenBar = body.querySelector('.mg-kbd-reopen-bar');
    assert.ok(kbdEl, 'Expected #mg-mobile-keyboard mounted into document.body');
    assert.ok(reopenBar, 'Expected .mg-kbd-reopen-bar mounted');

    // Zero legacy utility bars created anywhere
    assert.equal(body.querySelector('.mg-utility-bar'), null);

    openMobileKeyboard({ heightPx: 280 });
    assert.equal(isMobileKeyboardOpen(), true);
    assert.equal(state.mobileKbdHeight, 280);
    assert.equal(docEl.style.getPropertyValue('--mg-kbd-height'), '280px');
    assert.equal(reopenBar.classList.contains('is-visible'), false);

    // No separate ΕΛ / EN tab buttons; topbar holds centered conditional Undo/Redo + right [tab, close]
    assert.equal(kbdEl.querySelectorAll('.mg-kbd-tab').length, 0);
    assert.equal(kbdEl.querySelector('[data-kbd-top="sym"]'), null);
    const topTools = kbdEl.querySelector('.mg-kbd-top-tools');
    assert.equal(topTools?.children?.length, 2);
    const topUndoBtn = kbdEl.querySelector('.mg-kbd-top-history')?.querySelector('.mg-history-undo');
    const topRedoBtn = kbdEl.querySelector('.mg-kbd-top-history')?.querySelector('.mg-history-redo');
    assert.ok(topUndoBtn && topRedoBtn);
    assert.equal(topUndoBtn.hidden, true);
    assert.equal(topRedoBtn.hidden, true);

    // Bottom row geometry: [123/ABC, TeX, globe, space ↔, comma, period, enter] + clean Spacebar text with double-arrow SVG
    const bottomBtns = kbdEl.querySelector('.mg-kbd-row-bottom').children;
    assert.equal(bottomBtns.length, 7);
    assert.equal(bottomBtns[0].dataset.kbdBottom, 'sym');
    assert.equal(bottomBtns[0].textContent, '123');
    assert.equal(bottomBtns[1].dataset.kbdBottom, 'latex');
    assert.equal(bottomBtns[1].textContent, 'TeX');
    assert.equal(bottomBtns[2].dataset.kbdBottom, 'globe');
    assert.equal(bottomBtns[2].dataset.kbdAction, 'globe');
    assert.equal(bottomBtns[3].dataset.kbdBottom, 'space');
    const spaceLabel = bottomBtns[3].querySelector('.mg-spacebar-label');
    assert.equal(spaceLabel.textContent, '');
    assert.match(spaceLabel.innerHTML, /<svg[^>]*>.*<\/svg>/);
    assert.equal(bottomBtns[4].dataset.kbdBottom, 'comma');
    assert.equal(bottomBtns[5].dataset.kbdBottom, 'period');
    assert.equal(bottomBtns[6].dataset.kbdBottom, 'enter');

    const symBottomBtn = bottomBtns[0];

    // Bottom-left '123' toggles to 'sym' ('ABC') and Spacebar remains clean (SVG arrows only, zero language/mode text)
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 8, clientX: 20, target: symBottomBtn });
    assert.equal(state.mobileKbdLayer, 'sym');
    assert.equal(symBottomBtn.textContent, 'ABC');
    assert.equal(symBottomBtn.classList.contains('active'), true);
    assert.equal(spaceLabel.textContent, '');
    assert.match(spaceLabel.innerHTML, /<svg[^>]*>/);

    // Clicking TeX switches to 'latex', Globe cycles 'el' <-> 'en' (violet active highlight on active key)
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 9, clientX: 55, target: bottomBtns[1] });
    assert.equal(state.mobileKbdLayer, 'latex');
    assert.equal(bottomBtns[1].classList.contains('active'), true);
    assert.equal(symBottomBtn.textContent, '123');
    assert.equal(spaceLabel.textContent, '');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 85, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'el');
    assert.equal(bottomBtns[2].classList.contains('active'), true);
    assert.equal(spaceLabel.textContent, '');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 85, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'en');
    assert.equal(spaceLabel.textContent, '');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 85, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'el');
    assert.equal(symBottomBtn.textContent, '123');
    assert.equal(kbdEl.querySelectorAll('.mg-kbd-key').some(b => b.dataset.kbdAction === 'tonos'), false);

    const iotaBtn = kbdEl.querySelectorAll('.mg-kbd-key').find(b => b.dataset.kbdChar === 'ι');
    assert.ok(iotaBtn && iotaBtn.classList.contains('has-variants'), 'Greek vowel ι must carry Gboard accent variants');

    // Quick tap (< 280ms) shows key preview bubble and commits plain 'ι' on pointerup
    const previewPopup = kbdEl.querySelector('.mg-kbd-key-popup');
    const longPressPopup = kbdEl.querySelector('.mg-kbd-longpress-popup');
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 11, clientX: 120, clientY: 500, target: iotaBtn });
    assert.equal(previewPopup.classList.contains('active'), true);
    assert.equal(previewPopup.textContent, 'ι');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 11, clientX: 120, clientY: 500 });
    assert.equal(previewPopup.classList.contains('active'), false);
    assert.equal(latexTa.value, 'ι');

    // Long press (>= 280ms) on 'ι' opens [ί, ϊ, ΐ], small finger tremor within deadzone stays locked on 'ί',
    // then intentional slide selects 'ΐ', release commits ONLY 'ΐ'
    assert.ok(LONG_PRESS_SLIDE_DEADZONE_PX >= 10);
    latexTa.value = '';
    latexTa.setSelectionRange(0, 0);
    timers.clear();
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 12, clientX: 100, clientY: 500, target: iotaBtn });
    // Micro finger wobble before 280ms timer fires does NOT cancel long-press
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 104, clientY: 503 });
    const lpEntry = Array.from(timers.entries()).find(([, t]) => t.ms === LONG_PRESS_DELAY_MS);
    assert.ok(lpEntry, 'Expected 280ms long-press timer scheduled');
    lpEntry[1].fn();
    assert.equal(longPressPopup.classList.contains('active'), true);
    assert.deepEqual(longPressPopup.children.map(c => c.textContent), ['ί', 'ϊ', 'ΐ']);

    // Assign distinct rects to variant pills: small wobble (< LONG_PRESS_SLIDE_DEADZONE_PX) keeps index 0 ('ί')
    longPressPopup.children.forEach((pill, i) => {
      pill.getBoundingClientRect = () => ({ left: 100 + i * 40, width: 36, right: 136 + i * 40, top: 10, bottom: 46, height: 36 });
    });
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 111, clientY: 502 });
    assert.equal(longPressPopup.dataset.selectedIdx, '0', 'Finger tremor inside deadzone must remain on default accent ί');

    // Drag right past deadzone onto pill 2 ('ΐ')
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 196, clientY: 500 });
    assert.equal(longPressPopup.dataset.selectedIdx, '2');
    assert.equal(longPressPopup.children[2].classList.contains('is-selected'), true);
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 12, clientX: 196, clientY: 500 });
    assert.equal(longPressPopup.classList.contains('active'), false);
    assert.equal(latexTa.value, 'ΐ');

    // P2.1 Smooth downward drag below 160px keeps keyboard visible at 80px (no abrupt auto-hide!)
    const dragHandle = kbdEl.querySelector('.mg-kbd-drag-handle');
    openMobileKeyboard({ heightPx: 236 });
    dragHandle.dispatch('pointerdown', { pointerType: 'touch', pointerId: 21, clientY: 500, target: dragHandle });
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 21, clientY: 656 }); // dyUp = -156 -> 236 - 156 = 80px
    assert.equal(isMobileKeyboardOpen(), true);
    assert.equal(getMobileKeyboardVisibleHeight(), 80);
    assert.equal(kbdEl.classList.contains('is-partially-lowered'), true);
    assert.equal(docEl.style.getPropertyValue('--mg-kbd-visible-height'), '80px');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 21, clientY: 656 });
    assert.equal(isMobileKeyboardOpen(), true, 'Releasing at 80px must stay cleanly open at 80px');
    assert.equal(getMobileKeyboardVisibleHeight(), 80);

    // Dragging down <= 24px closes keyboard and shows .mg-kbd-reopen-bar; tapping reopen bar restores it
    dragHandle.dispatch('pointerdown', { pointerType: 'touch', pointerId: 22, clientY: 600, target: dragHandle });
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 22, clientY: 662 }); // 80 - 62 = 18px <= 24px
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 22, clientY: 662 });
    assert.equal(isMobileKeyboardOpen(), false);
    assert.equal(reopenBar.classList.contains('is-visible'), true);

    reopenBar.dispatch('pointerdown', { pointerType: 'touch', pointerId: 23, clientY: 820, target: reopenBar });
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 23, clientY: 820 });
    assert.equal(isMobileKeyboardOpen(), true);
    assert.equal(reopenBar.classList.contains('is-visible'), false);

    // Settings clamp bounds & reset defaults
    setMobileKeyboardEnabled(false, false);
    assert.equal(latexTa.getAttribute('inputmode'), null);
    assert.equal(isMobileKeyboardOpen(), false);
    assert.equal(suppressedCalls.at(-1), false);
    assert.equal(setMobileKeyboardHeight(999, false), LIMITS.mobileKbdHeight.max);
    assert.equal(setMobileKeyboardKeyScale(0.1, false), LIMITS.mobileKbdKeyScale.min);
    setMobileKeyboardHaptic(false, false);
    assert.equal(state.mobileKbdHaptic, false);

    openMobileKeyboard();
    resetAllDefaults();
    assert.equal(isMobileKeyboardOpen(), false);
    assert.equal(state.mobileKbdEnabled, DEFAULTS.mobileKbdEnabled);
    assert.equal(state.mobileKbdHeight, DEFAULTS.mobileKbdHeight);
    assert.equal(state.mobileKbdKeyScale, DEFAULTS.mobileKbdKeyScale);
    assert.equal(state.mobileKbdLayer, DEFAULTS.mobileKbdLayer);
    assert.equal(state.mobileKbdHaptic, DEFAULTS.mobileKbdHaptic);
  } finally {
    closeMobileKeyboard();
    ac.abort();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
  }
});

test('P2.1 & P2.2 Autocomplete opens ONLY on typing/input, closes on cursor moves, and uses compact mobile CSS', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevTa = state.ta;

  const docListeners = new Map();
  const acPopup = makeMockEl('div');
  acPopup.id = 'latex-ac-popup';

  const makeTa = (id, val, pos) => {
    const el = makeMockEl('textarea');
    el.id = id;
    el.value = val;
    el.selectionStart = pos;
    el.selectionEnd = pos;
    return el;
  };

  const edTa = makeTa('latex-input', '\\frac{1}{2} + \\al', 17);
  const npTa = makeTa('notepad-input', 'test $\\al$', 9);
  state.ta = edTa;

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.katex = { render: (_tex, el) => { el.textContent = _tex; } };
  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  const prevComputedStyle = globalThis.getComputedStyle;
  globalThis.getComputedStyle = () => ({
    fontFamily: 'monospace',
    fontSize: '16px',
    lineHeight: '22px',
    padding: '8px',
  });
  let acOpen = false;
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __refreshNotepadCaret: () => {},
    __ensureNotepadCaretVisible: () => {},
    __closeLatexAutocomplete: () => {
      acOpen = false;
      closeLatexAutocomplete();
    },
    __updateLatexAutocompleteFor: ta => updateLatexAutocompleteFor(ta),
  };
  globalThis.document = {
    activeElement: edTa,
    body: makeMockEl('body'),
    documentElement: makeMockEl('html'),
    createElement: tag => makeMockEl(tag),
    createTextNode: txt => makeMockEl('#text'),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener() {},
    querySelector: sel => {
      if (sel === '#latex-input') return edTa;
      if (sel === '#notepad-input') return npTa;
      if (sel === '#latex-ac-popup') return acPopup;
      return null;
    },
    querySelectorAll: () => [],
  };

  const isPopupActive = () => acPopup.classList.contains('active');

  const ac = new AbortController();
  try {
    initEditorHandlers(ac);
    initNotepadInputs(ac);

    // 1. Moving caret via selectionchange MUST NOT open autocomplete
    for (const fn of (docListeners.get('selectionchange') || [])) fn({});
    assert.equal(isPopupActive(), false);

    // 2. Typing (input event) in Editor opens autocomplete
    edTa.dispatch('input', { inputType: 'insertText', data: 'l' });
    assert.equal(isPopupActive(), true);

    // 3. Pressing ArrowLeft / pointerdown closes autocomplete
    edTa.dispatch('keydown', { key: 'ArrowLeft' });
    assert.equal(isPopupActive(), false);

    // 4. Typing in Notepad opens autocomplete; pointerdown closes it; selectionchange does not reopen it
    globalThis.document.activeElement = npTa;
    npTa.dispatch('input', { inputType: 'insertText', data: 'l' });
    assert.equal(isPopupActive(), true);
    npTa.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(isPopupActive(), false);
    npTa.setSelectionRange(8, 8);
    for (const fn of (docListeners.get('selectionchange') || [])) fn({});
    assert.equal(isPopupActive(), false);
    void acOpen;
  } finally {
    ac.abort();
    state.ta = prevTa;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.getComputedStyle = prevComputedStyle;
  }

  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const addCss = fs.readFileSync(path.join(root, 'css/v350-additions.css'), 'utf8');
  assert.match(addCss, /html\[data-mobile="true"\]\s+\.latex-ac-popup/);
  assert.match(addCss, /html\[data-kbd-open="true"\]\s+\.latex-ac-popup/);
});

test('P2.3 & P1.3 Notepad [img] safely resolves local file paths / blob URLs without Base64 FileReader freezes', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const actionsUiSrc = fs.readFileSync(path.join(root, 'js/popup/notepad/actions-ui.js'), 'utf8');
  assert.equal(/readAsDataURL/.test(actionsUiSrc), false, 'actions-ui.js must NEVER call FileReader.readAsDataURL');

  assert.equal(localPathToFileUrl('C:\\Users\\Nikitas\\my chart.png'), 'file:///C:/Users/Nikitas/my%20chart.png');
  assert.equal(localPathToFileUrl('/data/user/0/app/picked/img 1.png'), 'file:///data/user/0/app/picked/img%201.png');

  // Electron webUtils.getPathForFile / File.path -> file:///...
  const pickedDesktop = resolvePickedFileImageSrc({ name: 'plot.png' }, {
    getPathForFile: () => 'D:\\Figures\\wave 1.png',
    createObjectURL: () => 'blob:null/should-not-use',
  });
  assert.equal(pickedDesktop, 'file:///D:/Figures/wave%201.png');

  // Web/Extension fallback -> short blob: URL (never Base64)
  const pickedBlob = resolvePickedFileImageSrc({ name: 'plot.png' }, {
    createObjectURL: () => 'blob:null/1234-abcd',
  });
  assert.equal(pickedBlob, 'blob:null/1234-abcd');
  assert.equal(resolveSafeImageSrc('blob:null/1234-abcd'), 'blob:null/1234-abcd');

  assert.equal(resolveSafeImageSrc('file:///storage/emulated/0/Download/my plot.png'), 'file:///storage/emulated/0/Download/my%20plot.png');
  assert.equal(resolveSafeImageSrc('C:\\Users\\Nikitas\\my chart.png'), 'file:///C:/Users/Nikitas/my%20chart.png');
  assert.equal(resolveSafeImageSrc('./assets/graph 1.svg'), './assets/graph%201.svg');
  assert.equal(resolveSafeImageSrc('../img.png'), '../img.png');
  assert.equal(resolveSafeImageSrc('/icons/icon128.png'), '/icons/icon128.png');
  assert.equal(resolveSafeImageSrc('icons/icon48.png'), 'icons/icon48.png');
  assert.equal(resolveSafeImageSrc('blob:https://example.com/1234-5678'), 'blob:https://example.com/1234-5678');
  assert.equal(resolveSafeImageSrc('data:image/png;base64,QUJDRA=='), 'data:image/png;base64,QUJDRA==');
  assert.equal(resolveSafeImageSrc('//cdn.example.com/pic.png'), 'https://cdn.example.com/pic.png');

  // Capacitor Android WebView converts file:/// paths cleanly for <img> display
  const prevWin = globalThis.window;
  globalThis.window = {
    Capacitor: { convertFileSrc: url => `https://localhost/_capacitor_file_${url.replace('file://', '')}` },
  };
  try {
    assert.equal(
      resolveSafeImageSrc('file:///data/user/0/app/files/picked-images/img.png'),
      'https://localhost/_capacitor_file_/data/user/0/app/files/picked-images/img.png'
    );
  } finally {
    globalThis.window = prevWin;
  }

  // Dangerous schemes & HTML injections must be rejected
  assert.equal(resolveSafeImageSrc('javascript:alert(1)'), '');
  assert.equal(resolveSafeImageSrc('vbscript:msgbox(1)'), '');
  assert.equal(resolveSafeImageSrc('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(resolveSafeImageSrc('C:\\bad" onerror="alert(1).png'), '');
  assert.equal(resolveSafeImageSrc('bad&quot;onerror=1.png'), '');

  const html = applyBbcodeTags('[img=240]C:\\plots\\fig 1.png[/img] [img]./local.webp[/img] [img]javascript:alert(1)[/img]', [], {
    trackCursor: false,
    hasSelection: false,
    caretOffset: null,
  });
  assert.match(html, /<img src="file:\/\/\/C:\/plots\/fig%201\.png"[^>]*style="width:240px;/);
  assert.match(html, /<img src="\.\/local\.webp"/);
  assert.ok(html.includes('[img]javascript:alert(1)[/img]'));
});

test('P3 & Parity: Editor Follow LED sits on the left and Layout picker sits on the right, matching Notepad; bundles synced', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
  const ledPos = html.indexOf('id="follow-led-btn"');
  const inlinePos = html.indexOf('id="preview-inline-btn"');
  assert.ok(ledPos > 0 && inlinePos > ledPos, 'Expected #follow-led-btn before #preview-inline-btn in popup.html');
  assert.match(html, /id="phpbb-media-file"/);
  assert.match(html, /id="mobile-kbd-settings"/);

  // Verify mountLayoutPickers puts #layout-picker at the right end of .preview-controls
  const prevDoc = globalThis.document;
  const controls = makeMockEl('div');
  controls.classList.add('preview-controls');
  const ledBtn = makeMockEl('button');
  ledBtn.id = 'follow-led-btn';
  const alignBtn = makeMockEl('button');
  alignBtn.id = 'preview-inline-btn';
  controls.append(ledBtn, alignBtn);

  const npHeader = makeMockEl('div');
  npHeader.classList.add('notepad-preview-header');
  const npLed = makeMockEl('button');
  npLed.id = 'notepad-follow-led-btn';
  npHeader.append(npLed);

  globalThis.document = {
    querySelector: sel => {
      if (sel === '.preview-controls') return controls;
      if (sel === '.notepad-preview-header') return npHeader;
      return null;
    },
    querySelectorAll: sel => (sel === '.layout-picker' ? [controls.querySelector('.layout-picker'), npHeader.querySelector('.layout-picker')].filter(Boolean) : []),
    createElement: tag => makeMockEl(tag),
    addEventListener() {},
    removeEventListener() {},
  };
  try {
    const ac = new AbortController();
    mountLayoutPickers(ac.signal);
    assert.deepEqual(controls.children.map(c => c.id), ['follow-led-btn', 'preview-inline-btn', 'layout-picker']);
    ac.abort();
  } finally {
    globalThis.document = prevDoc;
  }

  // Verify staged mobile/www and desktop/.bundle/web contain the synced mobile-keyboard module
  assert.ok(fs.existsSync(path.join(root, 'mobile/www/js/popup/editor/mobile-keyboard.js')));
  assert.ok(fs.existsSync(path.join(root, 'desktop/.bundle/web/js/popup/editor/mobile-keyboard.js')));
});

test('P2 Web Extension True Fullscreen (Ctrl+F11): dispatches true fullscreen vs F11 viewport maximize across iframe, floating-panel, and background', async () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const floatingJs = fs.readFileSync(path.join(root, 'js/content/floating-panel.js'), 'utf8');
  const backgroundJs = fs.readFileSync(path.join(root, 'js/background.js'), 'utf8');

  assert.match(floatingJs, /iframe\.allowFullscreen\s*=\s*true/);
  assert.match(floatingJs, /allow',\s*'clipboard-write;\s*fullscreen'/);
  assert.match(floatingJs, /latex-panel-toggle-true-fullscreen/);
  assert.match(floatingJs, /requestFullscreen/);
  assert.match(floatingJs, /latex-toggle-browser-fullscreen/);
  assert.match(backgroundJs, /latex-toggle-browser-fullscreen/);
  assert.match(backgroundJs, /state:\s*'fullscreen'/);

  // Verify iframe and standalone shortcut routing in shortcuts/index.js
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const postedMessages = [];
  let requestedFullscreen = 0;

  const mockParent = {
    postMessage(msg) { postedMessages.push(msg); },
  };
  const mockWin = {
    parent: mockParent,
  };

  globalThis.document = {
    fullscreenElement: null,
    documentElement: {
      requestFullscreen() {
        requestedFullscreen += 1;
        return Promise.resolve();
      },
    },
    body: { classList: { contains: () => false } },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  globalThis.window = mockWin;

  try {
    await import(`../js/popup/shortcuts/index.js?t=${Date.now()}`);
    assert.equal(typeof mockWin.__handlePanelShortcut, 'function');

    // Plain F11 inside iframe -> viewport maximize message
    const handledF11 = mockWin.__handlePanelShortcut({
      key: 'F11',
      code: 'F11',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    });
    assert.equal(handledF11, true);

    // Ctrl+F11 inside iframe -> true fullscreen message
    const handledCtrlF11 = mockWin.__handlePanelShortcut({
      key: 'F11',
      code: 'F11',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    });
    assert.equal(handledCtrlF11, true);

    assert.deepEqual(postedMessages, [
      { type: 'latex-panel-toggle-fullscreen' },
      { type: 'latex-panel-toggle-true-fullscreen' },
    ]);

    // Standalone (window.parent === window) Ctrl+F11 -> requestFullscreen()
    mockWin.parent = mockWin;
    const handledStandalone = mockWin.__handlePanelShortcut({
      key: 'F11',
      code: 'F11',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    });
    assert.equal(handledStandalone, true);
    assert.equal(requestedFullscreen, 1);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});
