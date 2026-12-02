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
  recordClipboardClip,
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
import {
  filterAutocompleteCommands,
  getAutocompleteCatalog,
  invalidateAutocompleteCatalog,
} from '../js/popup/editor/autocomplete-data.js';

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

    // Bottom row geometry: [?123/ABC, TeX, Globe, Spacebar ↔, ,/<, ./>, Enter]
    const bottomBtns = kbdEl.querySelector('.mg-kbd-row-bottom').children;
    assert.equal(bottomBtns.length, 7);
    assert.equal(bottomBtns[0].dataset.kbdBottom, 'sym');
    assert.equal(bottomBtns[0].textContent, '?123');
    assert.equal(bottomBtns[1].dataset.kbdBottom, 'latex');
    assert.equal(bottomBtns[1].dataset.kbdAction, 'layer');
    assert.equal(bottomBtns[1].dataset.kbdTargetLayer, 'latex');
    assert.equal(bottomBtns[1].textContent, 'TeX');
    assert.equal(bottomBtns[1].classList.contains('is-latex-switch'), true);
    assert.equal(bottomBtns[1].classList.contains('active'), true);
    assert.equal(bottomBtns[2].dataset.kbdBottom, 'globe');
    assert.equal(bottomBtns[2].dataset.kbdAction, 'globe');
    assert.equal(bottomBtns[3].dataset.kbdBottom, 'space');
    const spaceLabel = bottomBtns[3].querySelector('.mg-spacebar-label');
    assert.equal(spaceLabel.textContent, '');
    assert.match(spaceLabel.innerHTML, /<svg[^>]*>.*<\/svg>/);
    assert.equal(bottomBtns[4].dataset.kbdBottom, 'comma');
    assert.equal(bottomBtns[4].dataset.kbdChar, ',');
    assert.equal(bottomBtns[4].classList.contains('has-variants'), true);
    assert.equal(bottomBtns[5].dataset.kbdBottom, 'period');
    assert.equal(bottomBtns[5].dataset.kbdChar, '.');
    assert.equal(bottomBtns[6].dataset.kbdBottom, 'enter');

    const symBottomBtn = bottomBtns[0];
    const latexBtn = bottomBtns[1];
    const commaBtn = bottomBtns[4];
    const periodBtn = bottomBtns[5];
    const previewPopup = kbdEl.querySelector('.mg-kbd-key-popup');
    const longPressPopup = kbdEl.querySelector('.mg-kbd-longpress-popup');

    // Bottom-left '?123' toggles to 'sym' page 1 ('ABC'), matching Image 1 layout
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 8, clientX: 20, target: symBottomBtn });
    assert.equal(state.mobileKbdLayer, 'sym');
    assert.equal(symBottomBtn.textContent, 'ABC');
    assert.equal(symBottomBtn.classList.contains('active'), true);
    assert.equal(latexBtn.classList.contains('active'), false);
    assert.equal(commaBtn.textContent, ',');
    assert.equal(periodBtn.textContent, '.');
    const symPage1Rows = kbdEl.querySelectorAll('.mg-kbd-row').slice(0, 3);
    assert.deepEqual(
      symPage1Rows[0].children.map(k => k.textContent),
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']
    );
    assert.deepEqual(
      symPage1Rows[1].children.map(k => k.textContent),
      ['@', '#', '$', '_', '&', '-', '+', '(', ')', '/']
    );
    assert.equal(symPage1Rows[1].children[2].classList.contains('is-accent'), true);
    assert.equal(symPage1Rows[1].children[3].classList.contains('is-accent'), true);
    assert.deepEqual(
      symPage1Rows[2].children.map(k => k.textContent),
      ['=\\<', '*', '"', '\'', ':', ';', '!', '?', '⌫']
    );

    // Tapping '=\\<' switches to symbol page 2 (Image 2), highlights LaTeX-renderable symbols in violet,
    // and dynamically switches bottom-row comma/period to '<' / '>'
    const symPageToggleBtn = symPage1Rows[2].children[0];
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 18, clientX: 24, target: symPageToggleBtn });
    const symPage2Rows = kbdEl.querySelectorAll('.mg-kbd-row').slice(0, 3);
    assert.deepEqual(
      symPage2Rows[0].children.map(k => k.textContent),
      ['~', '`', '|', '•', '√', 'π', '÷', '×', '§', 'Δ']
    );
    assert.deepEqual(
      symPage2Rows[1].children.map(k => k.textContent),
      ['£', '¢', '€', '¥', '^', '°', '=', '{', '}', '\\']
    );
    assert.deepEqual(
      symPage2Rows[2].children.map(k => k.textContent),
      ['?123', '%', '©', '®', '™', '✓', '[', ']', '⌫']
    );
    // LaTeX-renderable keys use violet class styling while plain symbols do not
    assert.equal(symPage2Rows[0].children[4].classList.contains('is-cmd-sym'), true); // √ -> \sqrt{}
    assert.equal(symPage2Rows[0].children[5].classList.contains('is-cmd-sym'), true); // π -> \pi
    assert.equal(symPage2Rows[1].children[1].classList.contains('is-cmd-sym'), false); // ¢ plain
    assert.equal(symPage2Rows[1].children[2].classList.contains('is-cmd-sym'), false); // € plain
    assert.equal(symPage2Rows[2].children[5].classList.contains('is-cmd-sym'), true); // ✓ -> \checkmark
    assert.equal(commaBtn.textContent, '<');
    assert.equal(commaBtn.dataset.kbdChar, '<');
    assert.equal(periodBtn.textContent, '>');
    assert.equal(periodBtn.dataset.kbdChar, '>');

    // Quick tap on '<' key inserts '<' on symbol page 2
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 9, clientX: 255, clientY: 540, target: commaBtn });
    assert.equal(previewPopup.classList.contains('active'), true);
    assert.equal(previewPopup.textContent, '<');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 9, clientX: 255, clientY: 540 });
    assert.equal(latexTa.value, '<');
    latexTa.value = '';
    latexTa.setSelectionRange(0, 0);

    // Tapping standalone TeX key switches directly to 'latex' layer and lights up TeX button
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 19, clientX: 60, clientY: 540, target: latexBtn });
    assert.equal(state.mobileKbdLayer, 'latex');
    assert.equal(latexBtn.classList.contains('active'), true);
    assert.equal(symBottomBtn.textContent, '?123');
    assert.equal(commaBtn.textContent, ',');
    assert.equal(periodBtn.textContent, '.');

    // Long press on comma key in non-page-2 layer opens [';', ':'] (no 'TeX' pill)
    timers.clear();
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 20, clientX: 255, clientY: 540, target: commaBtn });
    const commaLpEntry = Array.from(timers.entries()).find(([, t]) => t.ms === LONG_PRESS_DELAY_MS);
    assert.ok(commaLpEntry, 'Expected 280ms long-press timer on comma key');
    commaLpEntry[1].fn();
    assert.equal(longPressPopup.classList.contains('active'), true);
    assert.deepEqual(longPressPopup.children.map(c => c.textContent), [';', ':']);
    longPressPopup.children.forEach((pill, i) => {
      pill.getBoundingClientRect = () => ({ left: 240 + i * 44, width: 38, right: 278 + i * 44, top: 10, bottom: 50, height: 40 });
    });
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 20, clientX: 300, clientY: 540 });
    assert.equal(longPressPopup.dataset.selectedIdx, '1');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 20, clientX: 300, clientY: 540 });
    assert.equal(latexTa.value, ':');
    latexTa.value = '';
    latexTa.setSelectionRange(0, 0);

    // Globe cycles 'el' <-> 'en' and spacebar sub-label updates dynamically ('Ελληνικά' <-> 'QWERTY')
    const spaceLangLabel = bottomBtns[3].querySelector('.mg-spacebar-lang');
    assert.ok(spaceLangLabel, 'Expected .mg-spacebar-lang sub-label below Spacebar arrows');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 95, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'el');
    assert.equal(bottomBtns[2].classList.contains('active'), true);
    assert.equal(spaceLabel.textContent, '');
    assert.equal(spaceLangLabel.textContent, 'Ελληνικά');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 95, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'en');
    assert.equal(spaceLabel.textContent, '');
    assert.equal(spaceLangLabel.textContent, 'QWERTY');

    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 10, clientX: 95, target: bottomBtns[2] });
    assert.equal(state.mobileKbdLayer, 'el');
    assert.equal(spaceLangLabel.textContent, 'Ελληνικά');
    assert.equal(symBottomBtn.textContent, '?123');
    assert.equal(kbdEl.querySelectorAll('.mg-kbd-key').some(b => b.dataset.kbdAction === 'tonos'), false);

    // ABC from ?123 MUST always return to basic language mode (el/en), NEVER to TeX
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 15, clientX: 20, target: latexBtn });
    assert.equal(state.mobileKbdLayer, 'latex');
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 16, clientX: 20, target: symBottomBtn });
    assert.equal(state.mobileKbdLayer, 'sym');
    assert.equal(symBottomBtn.textContent, 'ABC');
    assert.equal(symBottomBtn.dataset.kbdTargetLayer, 'el');
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 17, clientX: 20, target: symBottomBtn });
    assert.equal(state.mobileKbdLayer, 'el');
    assert.equal(bottomBtns[2].classList.contains('active'), true);

    const iotaBtn = kbdEl.querySelectorAll('.mg-kbd-key').find(b => b.dataset.kbdChar === 'ι');
    assert.ok(iotaBtn && iotaBtn.classList.contains('has-variants'), 'Greek vowel ι must carry Gboard accent variants');

    // Quick tap (< 280ms) shows key preview bubble and commits plain 'ι' on pointerup
    kbdEl.dispatch('pointerdown', { pointerType: 'touch', pointerId: 11, clientX: 120, clientY: 500, target: iotaBtn });
    assert.equal(previewPopup.classList.contains('active'), true);
    assert.equal(previewPopup.textContent, 'ι');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 11, clientX: 120, clientY: 500 });
    assert.equal(previewPopup.classList.contains('active'), false);
    assert.equal(latexTa.value, 'ι');

    // Long press (>= 280ms) on 'ι' opens [ί, ϊ, ΐ]; sliding smoothly highlights EVERY intermediate variant (0 -> 1 -> 2),
    // never snaps back before deadzone once finger moved, and commits final 'ΐ'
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
      pill.getBoundingClientRect = () => ({ left: 82 + i * 42, width: 38, right: 120 + i * 42, top: 10, bottom: 50, height: 40 });
    });
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 111, clientY: 502 });
    assert.equal(longPressPopup.dataset.selectedIdx, '0', 'Finger tremor inside deadzone must remain on default accent ί');

    // Slide to intermediate pill 1 ('ϊ') -> MUST highlight index 1 cleanly without skipping
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 142, clientY: 500 });
    assert.equal(longPressPopup.dataset.selectedIdx, '1', 'Sliding over intermediate pill ϊ must highlight index 1');
    assert.equal(longPressPopup.children[1].classList.contains('is-selected'), true);

    // Continue sliding to pill 2 ('ΐ')
    dispatchWin('pointermove', { type: 'pointermove', pointerType: 'touch', pointerId: 12, clientX: 184, clientY: 500 });
    assert.equal(longPressPopup.dataset.selectedIdx, '2');
    assert.equal(longPressPopup.children[2].classList.contains('is-selected'), true);
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 12, clientX: 184, clientY: 500 });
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

test('P3 Web Extension removes Ctrl+F11 while preserving F11 viewport maximize in extension iframe', async () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const floatingJs = fs.readFileSync(path.join(root, 'js/content/floating-panel.js'), 'utf8');
  const backgroundJs = fs.readFileSync(path.join(root, 'js/background.js'), 'utf8');
  const shortcutsJs = fs.readFileSync(path.join(root, 'js/popup/shortcuts/index.js'), 'utf8');

  assert.match(floatingJs, /latex-panel-toggle-fullscreen/);
  assert.equal(floatingJs.includes('latex-panel-toggle-true-fullscreen'), false);
  assert.equal(floatingJs.includes('latex-toggle-browser-fullscreen'), false);
  assert.equal(floatingJs.includes('Ctrl+F11'), false);
  assert.equal(backgroundJs.includes('latex-toggle-browser-fullscreen'), false);
  assert.equal(backgroundJs.includes("state: 'fullscreen'"), false);
  assert.equal(shortcutsJs.includes('latex-panel-toggle-true-fullscreen'), false);
  assert.equal(shortcutsJs.includes('wantFullscreen'), false);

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

    // Ctrl+F11 is no longer handled (removed in favor of plain F11)
    const handledCtrlF11 = mockWin.__handlePanelShortcut({
      key: 'F11',
      code: 'F11',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    });
    assert.equal(handledCtrlF11, false);

    assert.deepEqual(postedMessages, [
      { type: 'latex-panel-toggle-fullscreen' },
    ]);

    // Standalone (window.parent === window) Ctrl+F11 does not trigger requestFullscreen
    mockWin.parent = mockWin;
    const handledStandalone = mockWin.__handlePanelShortcut({
      key: 'F11',
      code: 'F11',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    });
    assert.equal(handledStandalone, false);
    assert.equal(requestedFullscreen, 0);
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('P1 & P2 Mobile Autocomplete swipe scroll, unlimited matches, KaTeX keyboard keys, Reading Mode cleanup, and Settings cleanup', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevKatex = globalThis.katex;
  const prevTa = state.ta;

  // 1. Unlimited autocomplete matches (no 12-item cap)
  const manyHits = filterAutocompleteCommands('a');
  assert.ok(manyHits.length > 12, `Expected all matching KaTeX commands (>12), got ${manyHits.length}`);

  // 2. Autocomplete swipe scroll does NOT commit touched item; stationary tap DOES commit item
  const acPopup = makeMockEl('div');
  acPopup.id = 'latex-ac-popup';
  const edTa = makeMockEl('textarea');
  edTa.id = 'latex-input';
  edTa.value = '\\a';
  edTa.selectionStart = 2;
  edTa.selectionEnd = 2;
  edTa.setRangeText = (rep, start, end) => {
    edTa.value = edTa.value.slice(0, start) + rep + edTa.value.slice(end);
  };
  edTa.setSelectionRange = (s, e) => {
    edTa.selectionStart = s;
    edTa.selectionEnd = e;
  };
  state.ta = edTa;

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.katex = {
    render: (tex, el) => {
      const span = makeMockEl('span');
      span.className = 'katex';
      span.textContent = `RENDERED:${tex}`;
      el.appendChild(span);
    },
  };
  globalThis.getComputedStyle = () => ({
    fontFamily: 'monospace',
    fontSize: '16px',
    lineHeight: '22px',
    padding: '8px',
  });
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __refreshLatexCaret: () => {},
  };
  globalThis.document = {
    activeElement: edTa,
    body: makeMockEl('body'),
    documentElement: makeMockEl('html'),
    createElement: tag => makeMockEl(tag),
    createTextNode: () => makeMockEl('#text'),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    addEventListener() {},
    removeEventListener() {},
    querySelector: sel => {
      if (sel === '#latex-input') return edTa;
      if (sel === '#latex-ac-popup') return acPopup;
      return null;
    },
    querySelectorAll: () => [],
  };

  try {
    updateLatexAutocompleteFor(edTa);
    assert.equal(acPopup.classList.contains('active'), true);
    assert.ok(acPopup.children.length > 12, 'Popup must render all matching KaTeX items without truncating at 12');

    const firstItem = acPopup.children[0];
    // Simulate vertical swipe scroll on first item: pointerdown -> pointermove (>6px & scrollTop changes) -> pointerup
    firstItem.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 200 });
    acPopup.scrollTop = 36;
    firstItem.dispatch('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 164 });
    firstItem.dispatch('pointerup', { pointerType: 'touch', pointerId: 1, clientX: 50, clientY: 164 });
    assert.equal(edTa.value, '\\a', 'Swiping to scroll must NOT insert the first autocomplete suggestion');
    assert.equal(acPopup.classList.contains('active'), true);

    // Simulate stationary tap on second item: pointerdown -> pointerup
    const secondItem = acPopup.children[1];
    const expectedCmd = secondItem.querySelector('.latex-ac-cmd').textContent;
    secondItem.dispatch('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 50, clientY: 240 });
    secondItem.dispatch('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 51, clientY: 241 });
    assert.equal(acPopup.classList.contains('active'), false);
    assert.ok(edTa.value.startsWith(expectedCmd.slice(0, 3)), 'Stationary tap must accept the tapped command');

    // 3. Rendered KaTeX keys on Mobile Keyboard TeX layer
    const notepadView = makeMockEl('section');
    notepadView.id = 'notepad-view';
    globalThis.document.body.appendChild(edTa);
    globalThis.document.body.appendChild(notepadView);
    globalThis.document.querySelector = sel => {
      if (sel === '#notepad-view') return notepadView;
      if (sel === '#latex-input') return edTa;
      if (sel === '#latex-ac-popup') return acPopup;
      if (sel === '#mg-mobile-keyboard') return globalThis.document.body.querySelector('#mg-mobile-keyboard');
      if (sel === '.mg-kbd-reopen-bar') return globalThis.document.body.querySelector('.mg-kbd-reopen-bar');
      return null;
    };
    const ac = new AbortController();
    initMobileKeyboard(ac);
    setMobileKeyboardLayer('latex', false);
    const kbdEl = globalThis.document.body.querySelector('#mg-mobile-keyboard');
    const fracBtn = kbdEl.querySelectorAll('.mg-kbd-key').find(b => b.dataset.kbdBefore === '\\frac{');
    assert.ok(fracBtn, 'Expected fraction key on TeX layer');
    assert.equal(fracBtn.dataset.kbdTex, '\\frac{a}{b}');
    assert.ok(fracBtn.querySelector('.mg-kbd-katex'), 'Fraction key must render KaTeX inside .mg-kbd-katex instead of raw a/b');
    ac.abort();
  } finally {
    closeMobileKeyboard();
    state.ta = prevTa;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.katex = prevKatex;
  }

  // 4. Static checks for Reading Mode cleanup & Desktop/Web Settings cleanup
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const notepadCss = fs.readFileSync(path.join(root, 'css/notepad-placeholder-fix.css'), 'utf8');
  const notepadRenderJs = fs.readFileSync(path.join(root, 'js/popup/notepad/render.js'), 'utf8');
  const cursorSyncJs = fs.readFileSync(path.join(root, 'js/popup/notepad/cursor-sync.js'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
  const addCss = fs.readFileSync(path.join(root, 'css/v350-additions.css'), 'utf8');

  assert.match(notepadRenderJs, /inReaderOnly\s*=\s*document\.body\.classList\.contains\('notepad-reader-mode'\)/);
  assert.match(cursorSyncJs, /if\s*\(inReaderOnly\)\s*\{[\s\S]*restoreActiveMathBlock\(\);[\s\S]*clearActiveSlotHighlight\(previewEl\);/);
  assert.match(notepadCss, /body\.notepad-open\.notepad-reader-mode\s+\.mg-katex-caret/);
  assert.match(notepadCss, /body\.notepad-open\.notepad-reader-mode\s+\.mg-slot-box/);
  assert.match(notepadCss, /body\.notepad-open\.notepad-reader-mode\s+\.np-math-empty-box/);

  assert.match(popupHtml, /class="mobile-kbd-android-only"[\s\S]*id="mobile-kbd-size-down"[\s\S]*id="mobile-kbd-height-slider"/);
  assert.match(addCss, /html:not\(\[data-mobile="true"\]\)\s+\.mobile-kbd-android-only\s*\{\s*display:\s*none\s*!important;/);
  assert.match(addCss, /touch-action:\s*pan-y/);
});

test('P1 Autocomplete strictly respects KaTeX case-sensitivity and lists all matching options', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevKatex = globalThis.katex;
  const prevTa = state.ta;

  try {
    invalidateAutocompleteCatalog();
    const catalog = getAutocompleteCatalog();
    const cmds = new Set(catalog.map(c => c.cmd));

    // Both uppercase and lowercase case-sensitive KaTeX siblings exist distinctly
    for (const expected of [
      '\\Leftrightarrow',
      '\\leftrightarrow',
      '\\Rightarrow',
      '\\rightarrow',
      '\\Leftarrow',
      '\\leftarrow',
      '\\Delta',
      '\\delta',
      '\\Gamma',
      '\\gamma',
      '\\Sigma',
      '\\sigma',
      '\\Lambda',
      '\\lambda',
      '\\Phi',
      '\\phi',
      '\\Omega',
      '\\omega',
    ]) {
      assert.ok(cmds.has(expected), `Expected catalog to include exact-case command ${expected}`);
    }

    // Typing uppercase single first letter \L returns ALL matching uppercase-L commands, never lowercase
    const upperLHits = filterAutocompleteCommands('L').map(c => c.cmd);
    assert.ok(upperLHits.includes('\\Lambda'));
    assert.ok(upperLHits.includes('\\Leftarrow'));
    assert.ok(upperLHits.includes('\\Leftrightarrow'));
    assert.ok(upperLHits.includes('\\Longleftarrow'));
    assert.ok(upperLHits.includes('\\Longleftrightarrow'));
    assert.equal(upperLHits.includes('\\lambda'), false, 'Typing \\L must NOT suggest lowercase \\lambda');
    assert.equal(upperLHits.includes('\\leftarrow'), false, 'Typing \\L must NOT suggest lowercase \\leftarrow');
    assert.equal(upperLHits.includes('\\leftrightarrow'), false, 'Typing \\L must NOT suggest lowercase \\leftrightarrow');

    // Typing lowercase single first letter \l returns lowercase-l matches, never uppercase
    const lowerLHits = filterAutocompleteCommands('l').map(c => c.cmd);
    assert.ok(lowerLHits.includes('\\lambda'));
    assert.ok(lowerLHits.includes('\\leftarrow'));
    assert.ok(lowerLHits.includes('\\leftrightarrow'));
    assert.equal(lowerLHits.includes('\\Lambda'), false, 'Typing \\l must NOT suggest uppercase \\Lambda');
    assert.equal(lowerLHits.includes('\\Leftarrow'), false, 'Typing \\l must NOT suggest uppercase \\Leftarrow');
    assert.equal(lowerLHits.includes('\\Leftrightarrow'), false, 'Typing \\l must NOT suggest uppercase \\Leftrightarrow');

    // Full case-sensitive command prefixes & exact matches (never forcing lowercase siblings)
    const upperEquivHits = filterAutocompleteCommands('Leftrightarrow').map(c => c.cmd);
    assert.equal(upperEquivHits[0], '\\Leftrightarrow');
    assert.equal(upperEquivHits.includes('\\leftrightarrow'), false);
    const lowerEquivHits = filterAutocompleteCommands('leftrightarrow').map(c => c.cmd);
    assert.deepEqual(lowerEquivHits, ['\\leftrightarrow', '\\longleftrightarrow']);
    assert.equal(lowerEquivHits.includes('\\Longleftrightarrow'), false);
    assert.equal(filterAutocompleteCommands('Rightarrow')[0]?.cmd, '\\Rightarrow');
    assert.equal(filterAutocompleteCommands('Rightarrow').some(c => c.cmd === '\\rightarrow'), false);
    assert.equal(filterAutocompleteCommands('Delta')[0]?.cmd, '\\Delta');
    assert.equal(filterAutocompleteCommands('Delta').some(c => c.cmd === '\\delta'), false);
    assert.equal(filterAutocompleteCommands('delta')[0]?.cmd, '\\delta');
    assert.equal(filterAutocompleteCommands('delta').some(c => c.cmd === '\\Delta'), false);

    // Greek keyword fallback continues working
    assert.ok(filterAutocompleteCommands('ριζ').some(c => c.cmd === '\\sqrt'));

    // Popup rendering in DOM strictly renders \Leftrightarrow first (never forcing \leftrightarrow)
    const acPopup = makeMockEl('div');
    acPopup.id = 'latex-ac-popup';
    const edTa = makeMockEl('textarea');
    edTa.id = 'latex-input';
    edTa.value = '\\Leftrightarrow';
    edTa.selectionStart = 15;
    edTa.selectionEnd = 15;
    state.ta = edTa;

    globalThis.chrome = undefined;
    globalThis.requestAnimationFrame = fn => { fn(); return 1; };
    globalThis.katex = {
      render: (tex, el) => {
        const span = makeMockEl('span');
        span.className = 'katex';
        span.textContent = `RENDERED:${tex}`;
        el.appendChild(span);
      },
    };
    globalThis.getComputedStyle = () => ({
      fontFamily: 'monospace',
      fontSize: '16px',
      lineHeight: '22px',
      padding: '8px',
    });
    globalThis.window = {
      addEventListener() {},
      removeEventListener() {},
      __renderPreview: () => {},
      __refreshSyntaxHighlight: () => {},
      __refreshLatexCaret: () => {},
    };
    globalThis.document = {
      activeElement: edTa,
      body: makeMockEl('body'),
      documentElement: makeMockEl('html'),
      createElement: tag => makeMockEl(tag),
      createTextNode: () => makeMockEl('#text'),
      createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
      addEventListener() {},
      removeEventListener() {},
      querySelector: sel => {
        if (sel === '#latex-input') return edTa;
        if (sel === '#latex-ac-popup') return acPopup;
        return null;
      },
      querySelectorAll: () => [],
    };

    updateLatexAutocompleteFor(edTa);
    assert.equal(acPopup.classList.contains('active'), true);
    const renderedCmds = acPopup.children.map(item => item.querySelector('.latex-ac-cmd')?.textContent);
    assert.equal(renderedCmds[0], '\\Leftrightarrow');
    assert.equal(renderedCmds.includes('\\leftrightarrow'), false);
  } finally {
    if (globalThis.document) closeLatexAutocomplete();
    invalidateAutocompleteCatalog();
    state.ta = prevTa;
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.katex = prevKatex;
  }
});

test('P2 Mobile Keyboard places icon-only Clipboard button on Undo/Redo topbar and pastes verbatim', async () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const mainActivity = fs.readFileSync(
    path.join(root, 'mobile/android/app/src/main/java/com/etherealspectrum/mathglass/MainActivity.java'),
    'utf8'
  );
  assert.match(mainActivity, /@JavascriptInterface[\s\S]*public\s+String\s+readClipboardText\(\)/);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevNav = globalThis.navigator;
  const prevTa = state.ta;

  const body = makeMockEl('body');
  const notepadView = makeMockEl('section');
  notepadView.id = 'notepad-view';
  const latexTa = makeMockEl('textarea');
  latexTa.id = 'latex-input';
  latexTa.value = 'x = ';
  latexTa.selectionStart = 4;
  latexTa.selectionEnd = 4;
  body.appendChild(latexTa);
  body.appendChild(notepadView);
  state.ta = latexTa;

  const docEl = makeMockEl('html');
  docEl.setAttribute('data-mobile', 'true');

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.window = {
    MathGlassAndroid: {
      setSoftKeyboardSuppressed: () => {},
      hideSoftKeyboard: () => {},
      readClipboardText: () => '\\Leftrightarrow + \\frac{a}{b}',
    },
    addEventListener() {},
    removeEventListener() {},
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __refreshLatexCaret: () => {},
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        readText: () => Promise.resolve('\\Rightarrow + c'),
      },
    },
  });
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
    querySelectorAll: sel => (sel.includes('#latex-input') ? [latexTa] : []),
  };

  const ac = new AbortController();
  try {
    recordClipboardClip('\\sum_{i=1}^n i');
    initMobileKeyboard(ac);
    openMobileKeyboard();

    const kbdEl = body.querySelector('#mg-mobile-keyboard');
    const topbar = kbdEl.querySelector('.mg-kbd-topbar');
    assert.ok(topbar, 'Expected .mg-kbd-topbar');
    const clipboardBtn = topbar.querySelector('[data-kbd-tool="clipboard"]');
    assert.ok(clipboardBtn, 'Clipboard button must sit inside .mg-kbd-topbar alongside Undo/Redo');
    assert.equal(clipboardBtn.closest('.mg-kbd-topbar'), topbar);
    assert.equal(clipboardBtn.textContent.trim(), '', 'Clipboard button must be icon-only with no text');
    assert.match(clipboardBtn.innerHTML, /<svg[^>]*>.*<\/svg>/, 'Clipboard button must render an SVG icon');

    // Opening clipboard panel populates items from Android bridge + async navigator.clipboard + history
    clipboardBtn.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1 });
    clipboardBtn.dispatch('pointerup', { pointerType: 'touch', pointerId: 1 });
    await Promise.resolve();

    assert.equal(kbdEl.classList.contains('is-clipboard-open'), true);
    const clipItems = kbdEl.querySelectorAll('.mg-kbd-clipboard-item');
    assert.ok(clipItems.length >= 2, `Expected multiple clipboard history items, got ${clipItems.length}`);
    const verbatimBtn = clipItems.find(item => item.textContent === '\\Leftrightarrow + \\frac{a}{b}');
    assert.ok(verbatimBtn, 'Expected Android clipboard text preserved verbatim');

    // Swiping inside clipboard list must NOT paste
    verbatimBtn.dispatch('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 40, clientY: 120 });
    verbatimBtn.dispatch('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 40, clientY: 145 });
    verbatimBtn.dispatch('pointerup', { pointerType: 'touch', pointerId: 2, clientX: 40, clientY: 145 });
    assert.equal(latexTa.value, 'x = ');

    // Stationary tap pastes verbatim into active textarea and closes clipboard panel
    verbatimBtn.dispatch('pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 40, clientY: 120 });
    verbatimBtn.dispatch('pointerup', { pointerType: 'touch', pointerId: 3, clientX: 40, clientY: 120 });
    assert.equal(latexTa.value, 'x = \\Leftrightarrow + \\frac{a}{b}');
    assert.equal(kbdEl.classList.contains('is-clipboard-open'), false);
  } finally {
    closeMobileKeyboard();
    ac.abort();
    state.ta = prevTa;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

