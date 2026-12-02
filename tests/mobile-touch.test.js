import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPanel, closePopup } from '../js/popup/toolbar/builder.js';
import { triggerDownload } from '../js/popup/actions/shared.js';
import { detectRuntimePlatform, selectReleaseAsset } from '../js/popup/updater/github-api.js';
import {
  stepCursorIndex,
  computeSwipeSteps,
  moveTextareaCursor,
} from '../js/popup/editor/mobile-spacebar.js';
import {
  initMobileKeyboard,
  openMobileKeyboard,
  closeMobileKeyboard,
} from '../js/popup/editor/mobile-keyboard.js';
import {
  extractPlainClipboardText,
  applyPlainTextPasteEvent,
  replaceRangePreservingUndo,
} from '../js/core/latex/replace-undo.js';
import {
  bindTextareaHistory,
  undoTextarea,
  redoTextarea,
  resetTextareaHistory,
  getTextareaHistoryState,
} from '../js/core/text-history.js';
import { state } from '../js/popup/settings.js';
import { initEditorHandlers } from '../js/popup/editor/input-handlers.js';
import { initNotepadInputs } from '../js/popup/notepad/input-handlers.js';
import { init as initActions } from '../js/popup/actions/index.js';
import { applyActionsHidden } from '../js/popup/settings/visuals.js';
import { getAllStepDefinitions } from '../js/popup/tutorial/steps.js';

function createMockElement(tagName = 'div') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const styleProps = new Map();

  const el = {
    tagName: tagName.toUpperCase(),
    type: '',
    id: '',
    title: '',
    textContent: '',
    innerHTML: '',
    scrollTop: 0,
    children,
    parentNode: null,
    dataset: {},
    style: {
      setProperty(k, v) { styleProps.set(k, v); },
      getPropertyValue(k) { return styleProps.get(k) || ''; },
    },
    classList: {
      add(...names) { names.forEach(n => classes.add(n)); },
      remove(...names) { names.forEach(n => classes.delete(n)); },
      contains(name) { return classes.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name); else classes.delete(name);
        return Boolean(force);
      },
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === 'class') {
        classes.clear();
        val.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      }
    },
    getAttribute(k) {
      if (k === 'class') return Array.from(classes).join(' ');
      return attrs.has(k) ? attrs.get(k) : null;
    },
    removeAttribute(k) {
      if (k === 'class') classes.clear();
      else attrs.delete(k);
    },
    appendChild(child) {
      if (child && child._isFragment) {
        child.children.forEach(c => { c.parentNode = el; children.push(c); });
        return child;
      }
      child.parentNode = el;
      children.push(child);
      return child;
    },
    replaceChildren(...nodes) {
      children.length = 0;
      nodes.forEach(n => el.appendChild(n));
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (arr) listeners.set(type, arr.filter(f => f !== fn));
    },
    dispatch(type, eventOverrides = {}) {
      const evt = {
        type,
        target: el,
        preventDefault() {},
        stopPropagation() {},
        ...eventOverrides,
      };
      for (const fn of (listeners.get(type) || [])) fn(evt);
      if (type === 'mouseleave' && typeof el.onmouseleave === 'function') el.onmouseleave(evt);
      if (type === 'mouseenter' && typeof el.onmouseenter === 'function') el.onmouseenter(evt);
      return evt;
    },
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
      for (const ch of children) {
        if (sel.startsWith('.') && ch.classList?.contains(sel.slice(1))) return ch;
        if (sel.startsWith('#') && ch.id === sel.slice(1)) return ch;
        const deep = ch.querySelector?.(sel);
        if (deep) return deep;
      }
      return null;
    },
    getBoundingClientRect() {
      return { left: 20, top: 80, right: 120, bottom: 130, width: 100, height: 50 };
    },
    remove() {},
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

test('Touch UX: toolbar .cc-chevron button and panel support tap-to-open subcategory popup without hover', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevKatex = globalThis.katex;
  const prevInnerW = globalThis.innerWidth;
  const prevInnerH = globalThis.innerHeight;

  const panelPopup = createMockElement('div');
  panelPopup.id = 'panel-popup';
  panelPopup.className = 'panel-popup';

  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  globalThis.katex = { render: (_tex, el) => { el.textContent = _tex; } };
  globalThis.window = {
    __insertSnippet: () => {},
    __openMatrixBuilder: () => {},
  };
  globalThis.document = {
    createElement: tag => createMockElement(tag),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    querySelector: sel => (sel === '#panel-popup' ? panelPopup : null),
  };

  try {
    const group = {
      id: 'ops',
      title: 'Τελεστές',
      previewCols: 2,
      previewRows: 1,
      items: [
        { id: 'plus', render: '+', before: '+' },
        { id: 'minus', render: '-', before: '-' },
        { id: 'times', render: '\\times', before: '\\times' },
        { id: 'div', render: '\\div', before: '\\div' },
      ],
    };

    const panel = createPanel(group);
    const chevron = panel.querySelector('.cc-chevron');
    assert.ok(chevron, 'Expected .cc-chevron button for group with overflow items');
    assert.equal(chevron.tagName, 'BUTTON');
    assert.equal(chevron.type, 'button');
    assert.equal(chevron.getAttribute('aria-haspopup'), 'true');
    assert.equal(chevron.getAttribute('aria-expanded'), 'false');

    // 1. Tap chevron -> opens #panel-popup with remaining subcategory cells
    chevron.dispatch('pointerdown', { pointerType: 'touch' });
    chevron.dispatch('click');
    assert.equal(panelPopup.classList.contains('active'), true);
    assert.equal(panel.classList.contains('popup-open'), true);
    assert.equal(chevron.getAttribute('aria-expanded'), 'true');
    assert.equal(panelPopup.children[0].children.length, 2);

    // 2. Synthetic mouseleave right after touch must NOT close tap-opened popup
    panel.dispatch('mouseleave');
    assert.equal(panelPopup.classList.contains('active'), true);

    // 3. Tap chevron again -> toggles popup closed cleanly
    chevron.dispatch('click');
    assert.equal(panelPopup.classList.contains('active'), false);
    assert.equal(panel.classList.contains('popup-open'), false);
    assert.equal(chevron.getAttribute('aria-expanded'), 'false');

    // 4. Tap panel body (outside .cc-cell) -> also toggles open & closed
    panel.dispatch('click', { target: panel });
    assert.equal(panelPopup.classList.contains('active'), true);
    panel.dispatch('click', { target: panel });
    assert.equal(panelPopup.classList.contains('active'), false);
  } finally {
    closePopup();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.katex = prevKatex;
    globalThis.innerWidth = prevInnerW;
    globalThis.innerHeight = prevInnerH;
  }
});

test('Android export bridge and updater asset selection support Android .apk runtime', async () => {
  const prevWin = globalThis.window;
  const prevFileReader = globalThis.FileReader;

  const savedCalls = [];
  globalThis.window = {
    MathGlassAndroid: {
      saveBase64File(base64, mimeType, filename) {
        savedCalls.push({ base64, mimeType, filename });
        return true;
      },
    },
  };
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,QUJDRA==';
      setTimeout(() => this.onload?.(), 0);
    }
  };

  try {
    triggerDownload(new Blob(['ABCD'], { type: 'image/png' }), 'latex-equation.png');
    await new Promise(r => setTimeout(r, 20));
    assert.equal(savedCalls.length, 1);
    assert.deepEqual(savedCalls[0], {
      base64: 'QUJDRA==',
      mimeType: 'image/png',
      filename: 'latex-equation.png',
    });
  } finally {
    globalThis.window = prevWin;
    globalThis.FileReader = prevFileReader;
  }

  assert.equal(detectRuntimePlatform({ isMobile: true }), 'android-apk');
  const release = {
    assets: [
      { name: 'MathGlass-Web-Extension-3.7.0.zip', browser_download_url: 'https://github.com/a/ext.zip' },
      { name: 'MathGlass-Android-3.7.0-universal.apk', browser_download_url: 'https://github.com/a/app.apk', size: 12345 },
    ],
  };
  const asset = selectReleaseAsset(release, 'android-apk');
  assert.equal(asset?.name, 'MathGlass-Android-3.7.0-universal.apk');
  assert.equal(asset?.platform, 'android-apk');
});

test('Mobile viewport meta, touch CSS rules, and Capacitor Android .apk project files are properly configured', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  const popupHtml = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
  assert.match(popupHtml, /name="viewport"[^>]*viewport-fit=cover/);

  const styleCss = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  assert.match(styleCss, /\.cc-chevron\s*\{[^}]*pointer-events:\s*auto/);
  assert.match(styleCss, /\.cc-chevron\s*\{[^}]*touch-action:\s*manipulation/);

  const addCss = fs.readFileSync(path.join(root, 'css/v350-additions.css'), 'utf8');
  assert.match(addCss, /@media \(pointer: coarse\)/);
  assert.match(addCss, /html\[data-mobile="true"\]/);
  assert.match(addCss, /safe-area-inset-top/);

  const requiredMobileFiles = [
    'mobile/package.json',
    'mobile/capacitor.config.json',
    'mobile/prepare-web.js',
    'mobile/scripts/build-apk.js',
    'mobile/README.md',
    'mobile/android/settings.gradle',
    'mobile/android/build.gradle',
    'mobile/android/variables.gradle',
    'mobile/android/gradle.properties',
    'mobile/android/gradle/wrapper/gradle-wrapper.properties',
    'mobile/android/app/build.gradle',
    'mobile/android/app/proguard-rules.pro',
    'mobile/android/app/src/main/AndroidManifest.xml',
    'mobile/android/app/src/main/java/com/etherealspectrum/mathglass/MainActivity.java',
    'mobile/android/app/src/main/res/values/strings.xml',
    'mobile/android/app/src/main/res/values/styles.xml',
    'mobile/android/app/src/main/res/values/colors.xml',
    'mobile/android/app/src/main/res/xml/file_paths.xml',
    'mobile/android/app/src/main/res/mipmap-mdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-hdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-xhdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'mobile/android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png',
  ];

  for (const rel of requiredMobileFiles) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing mobile file: ${rel}`);
  }

  const mobilePkg = JSON.parse(fs.readFileSync(path.join(root, 'mobile/package.json'), 'utf8'));
  assert.equal(mobilePkg.dependencies['@capacitor/android'] !== undefined, true);
  assert.equal(mobilePkg.scripts['apk:debug'], 'node scripts/build-apk.js debug');

  const buildApkScript = fs.readFileSync(path.join(root, 'mobile/scripts/build-apk.js'), 'utf8');
  assert.match(buildApkScript, /universal/);

  const capCfg = JSON.parse(fs.readFileSync(path.join(root, 'mobile/capacitor.config.json'), 'utf8'));
  assert.equal(capCfg.appId, 'com.etherealspectrum.mathglass');
  assert.equal(capCfg.webDir, 'www');
  assert.equal(capCfg.android?.captureInput, false, 'captureInput must be false so Android WebView uses native IME spacebar swipe and paste');

  assert.match(popupHtml, /<textarea[^>]*id="latex-input"[^>]*autocapitalize="off"[^>]*autocorrect="off"[^>]*autocomplete="off"/);
  assert.match(styleCss, /textarea#latex-input\s*\{[^}]*user-select:\s*text/s);
  assert.match(styleCss, /textarea#notepad-input\s*\{[^}]*user-select:\s*text/s);

  const manifestXml = fs.readFileSync(path.join(root, 'mobile/android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifestXml, /android:windowSoftInputMode="adjustResize"/);
  assert.match(manifestXml, /android\.permission\.REQUEST_INSTALL_PACKAGES/);

  const mainActivity = fs.readFileSync(
    path.join(root, 'mobile/android/app/src/main/java/com/etherealspectrum/mathglass/MainActivity.java'),
    'utf8'
  );
  assert.match(mainActivity, /addJavascriptInterface\(.*?"MathGlassAndroid"\)/);
  assert.match(mainActivity, /saveBase64File/);
  assert.match(mainActivity, /downloadAndInstallApk/);
  assert.match(mainActivity, /FileProvider\.getUriForFile/);
  assert.match(mainActivity, /application\/vnd\.android\.package-archive/);
  assert.match(mainActivity, /MessageDigest\.getInstance\("SHA-256"\)/);

  const stagedIndex = path.join(root, 'mobile/www/index.html');
  assert.ok(fs.existsSync(stagedIndex), 'Expected mobile/prepare-web.js to generate mobile/www/index.html');

  const stagedHtml = fs.readFileSync(stagedIndex, 'utf8');
  const assetRefs = [...stagedHtml.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(m => m[1]);
  for (const ref of assetRefs) {
    if (/^(https?:|data:|#)/.test(ref)) continue;
    const resolved = path.join(root, 'mobile/www', ref);
    assert.ok(fs.existsSync(resolved), `Missing HTML asset in mobile/www: ${ref}`);
  }

  const visited = new Set();
  const queue = [path.join(root, 'mobile/www/js/popup/main.js')];
  while (queue.length > 0) {
    const file = queue.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    assert.ok(fs.existsSync(file), `Missing ES module in mobile/www: ${file}`);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:import|export)\s+[^'"]*?\sfrom\s+['"](\.[^'"]+)['"]/g)) {
      const target = path.resolve(path.dirname(file), m[1]);
      assert.ok(fs.existsSync(target), `Broken ES module import "${m[1]}" in ${file}`);
      queue.push(target);
    }
  }
  assert.ok(visited.size >= 25, `Expected full module graph in mobile/www, found only ${visited.size} files`);
  assert.ok(visited.has(path.join(root, 'mobile/www/js/popup/editor/mobile-spacebar.js')), 'Expected mobile-spacebar.js in staged mobile/www module graph');
});

test('Mobile Spacebar Cursor: stepCursorIndex, computeSwipeSteps, moveTextareaCursor, and swipe/tap gestures', () => {
  assert.equal(stepCursorIndex('a\\alpha b', 2, 3), 5);
  assert.equal(stepCursorIndex('a\\alpha b', 5, -2), 3);
  assert.equal(stepCursorIndex('abc', 1, -10), 0);
  assert.equal(stepCursorIndex('abc', 1, 10), 3);
  // Surrogate pair safety (e.g. mathematical italic alpha U+1D6FC)
  const sym = 'x\uD835\uDEFCy';
  assert.equal(stepCursorIndex(sym, 1, 1), 3);
  assert.equal(stepCursorIndex(sym, 3, -1), 1);

  assert.equal(computeSwipeSteps(0), 0);
  assert.equal(computeSwipeSteps(-5), 0);
  assert.equal(Object.is(computeSwipeSteps(-5), -0), false);
  assert.equal(computeSwipeSteps(22), 2);
  assert.equal(computeSwipeSteps(-22), -2);
  assert.equal(computeSwipeSteps(35), 5);

  const makeMockTa = (value, s, e) => ({
    id: 'latex-input',
    value,
    selectionStart: s,
    selectionEnd: e,
    scrollTop: 0,
    scrollLeft: 0,
    clientWidth: 320,
    clientHeight: 160,
    scrollHeight: 160,
    isConnected: true,
    style: {},
    focus() {},
    setSelectionRange(ns, ne) {
      this.selectionStart = ns;
      this.selectionEnd = ne;
    },
    setRangeText(rep, start, end) {
      this.value = this.value.slice(0, start) + rep + this.value.slice(end);
    },
    dispatchEvent() {},
  });

  // Selection collapse + step
  const selTa = makeMockTa('abcdef', 1, 4);
  assert.equal(moveTextareaCursor(selTa, -1).nextPos, 1);
  const selTa2 = makeMockTa('abcdef', 1, 4);
  assert.equal(moveTextareaCursor(selTa2, 1).nextPos, 4);

  // Full pointer swipe + tap simulation on mounted integrated Spacebar Trackpad inside #mg-mobile-keyboard
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const winListeners = new Map();
  let renderCalls = 0;

  const enhanceEl = el => {
    el.insertBefore = (node, ref) => {
      node.parentNode = el;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, node);
      else el.children.push(node);
      return node;
    };
    el.append = (...nodes) => {
      for (const n of nodes) el.appendChild(n);
    };
    el.prepend = (...nodes) => {
      for (const n of nodes.slice().reverse()) {
        n.parentNode = el;
        el.children.unshift(n);
      }
    };
    el.replaceChildren = (...nodes) => {
      el.children.length = 0;
      for (const n of nodes) {
        if (n?._isFragment) n.children.forEach(c => el.appendChild(c));
        else el.appendChild(n);
      }
    };
    el.querySelector = sel => {
      for (const ch of el.children) {
        if (sel.startsWith('.') && ch.classList?.contains(sel.slice(1).split('[')[0])) return ch;
        if (sel.startsWith('#') && ch.id === sel.slice(1)) return ch;
        const deep = ch.querySelector?.(sel);
        if (deep) return deep;
      }
      return null;
    };
    el.querySelectorAll = () => [];
    return el;
  };

  const mockBody = enhanceEl(createMockElement('body'));
  const mockNotepadView = enhanceEl(createMockElement('div'));
  mockNotepadView.id = 'notepad-view';
  const editorFooter = enhanceEl(createMockElement('footer'));
  const notepadFooter = enhanceEl(createMockElement('div'));
  notepadFooter.classList.add('notepad-footer');
  mockBody.appendChild(mockNotepadView);
  mockBody.appendChild(editorFooter);
  mockNotepadView.appendChild(notepadFooter);
  const ta = makeMockTa('x=\\frac{a}{b}', 4, 4);
  const npTa = makeMockTa('text $x$', 2, 2);
  npTa.id = 'notepad-input';

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.window = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (arr) winListeners.set(type, arr.filter(f => f !== fn));
    },
    __renderPreview: () => { renderCalls++; },
    __renderHybridPreview: () => { renderCalls++; },
    __refreshSyntaxHighlight: () => {},
    __updateLatexAutocompleteFor: () => {},
  };
  globalThis.document = {
    activeElement: ta,
    body: mockBody,
    documentElement: enhanceEl(createMockElement('html')),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    createElement(tag) {
      return enhanceEl(createMockElement(tag));
    },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === 'footer') return editorFooter;
      if (sel === '.notepad-footer') return notepadFooter;
      if (sel === '#notepad-view') return mockNotepadView;
      if (sel === '#mg-mobile-keyboard') return mockBody.querySelector('#mg-mobile-keyboard');
      if (sel === '.mg-kbd-reopen-bar') return mockBody.querySelector('.mg-kbd-reopen-bar');
      if (sel === '#editor-utility-bar') return mockBody.querySelector('#editor-utility-bar');
      if (sel === '#notepad-utility-bar') return mockNotepadView.querySelector('#notepad-utility-bar');
      if (sel === '#latex-input') return ta;
      if (sel === '#notepad-input') return npTa;
      return null;
    },
  };

  const dispatchWin = (type, evt) => {
    for (const fn of (winListeners.get(type) || [])) fn(evt);
  };

  const ac = new AbortController();
  try {
    initMobileKeyboard(ac);
    openMobileKeyboard();

    // Utility bars must be completely retired
    assert.equal(mockBody.querySelector('#editor-utility-bar'), null);
    assert.equal(mockNotepadView.querySelector('#notepad-utility-bar'), null);
    assert.equal(editorFooter.querySelector('.mg-spacebar-trackpad'), null);
    assert.equal(notepadFooter.querySelector('.mg-spacebar-trackpad'), null);

    const kbdEl = mockBody.querySelector('#mg-mobile-keyboard');
    const bottomRow = kbdEl?.querySelector('.mg-kbd-row-bottom');
    const trackpad = bottomRow?.querySelector('.mg-spacebar-trackpad');
    assert.ok(trackpad, 'Expected .mg-spacebar-trackpad integrated inside #mg-mobile-keyboard bottom row');

    // 1. Horizontal swipe right moves cursor right without inserting spaces
    trackpad.dispatch('pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 100, target: trackpad });
    dispatchWin('pointermove', { pointerType: 'touch', pointerId: 1, clientX: 124 });
    assert.equal(trackpad.classList.contains('is-scrubbing'), true);
    assert.equal(trackpad.classList.contains('is-scrub-right'), true);
    assert.equal(ta.selectionStart, 6);
    assert.equal(ta.value, 'x=\\frac{a}{b}');
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 1, clientX: 124 });
    assert.equal(trackpad.classList.contains('is-scrubbing'), false);

    // 2. Horizontal swipe left moves cursor left
    trackpad.dispatch('pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 150, target: trackpad });
    dispatchWin('pointermove', { pointerType: 'touch', pointerId: 2, clientX: 128 });
    assert.equal(trackpad.classList.contains('is-scrub-left'), true);
    assert.equal(ta.selectionStart, 4);
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 2, clientX: 128 });

    // 3. Tap Spacebar (without dragging) inserts a single space
    trackpad.dispatch('pointerdown', { pointerType: 'touch', pointerId: 5, clientX: 160, target: trackpad });
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 5, clientX: 162 });
    assert.equal(ta.value, 'x=\\f rac{a}{b}');
    assert.equal(ta.selectionStart, 5);
    assert.ok(renderCalls >= 2);

    // 4. Works identically when Notepad is open & active
    mockBody.classList.add('notepad-open');
    globalThis.document.activeElement = npTa;
    trackpad.dispatch('pointerdown', { pointerType: 'touch', pointerId: 6, clientX: 100, target: trackpad });
    dispatchWin('pointermove', { pointerType: 'touch', pointerId: 6, clientX: 122 });
    assert.equal(npTa.selectionStart, 4);
    dispatchWin('pointerup', { type: 'pointerup', pointerType: 'touch', pointerId: 6, clientX: 122 });
  } finally {
    closeMobileKeyboard();
    ac.abort();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Android Paste Integrity: verbatim LaTeX paste preserves \\t, \\d, \\f, \\p, \\s and guards execCommand corruption', () => {
  const sampleLatex = '$\\textstyle { \\displaystyle { x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a} } }$';
  const dt = {
    getData(type) {
      if (type === 'text/plain') return sampleLatex;
      if (type === 'text/html') return '<span>corrupted</span>';
      return '';
    },
  };
  assert.equal(extractPlainClipboardText(dt), sampleLatex);
  assert.equal(
    extractPlainClipboardText({ getData: t => (t === 'text/plain' ? 'a\uFFF0\\frac{1}{2}\uFFF5b' : '') }),
    'a\\frac{1}{2}b'
  );

  const makeMockTa = (value = '', s = 0, e = 0) => ({
    value,
    selectionStart: s,
    selectionEnd: e,
    setSelectionRange(ns, ne) {
      this.selectionStart = ns;
      this.selectionEnd = ne;
    },
    setRangeText(rep, start, end) {
      this.value = this.value.slice(0, start) + rep + this.value.slice(end);
    },
    dispatchEvent() {},
  });

  // 1. Direct paste event preserves exact verbatim LaTeX and calls preventDefault()
  const ta1 = makeMockTa('prefix  suffix', 7, 7);
  let prevented = false;
  const pasteEvt = {
    clipboardData: dt,
    preventDefault() { prevented = true; },
  };
  assert.equal(applyPlainTextPasteEvent(pasteEvt, ta1), true);
  assert.equal(prevented, true);
  assert.equal(ta1.value, `prefix ${sampleLatex} suffix`);
  assert.equal(ta1.selectionStart, 7 + sampleLatex.length);

  // 2. Fallback when execCommand('insertText') returns true yet corrupts escape sequences (\t, \d, \f, \p, \s)
  const prevDoc = globalThis.document;
  const ta2 = makeMockTa('', 0, 0);
  globalThis.document = {
    execCommand(_cmd, _ui, text) {
      // Simulate buggy WebView execCommand dropping backslashes/escapes while returning true
      ta2.value = String(text).replace(/\\([tdfps])/g, '$1');
      return true;
    },
  };
  try {
    replaceRangePreservingUndo(ta2, 0, 0, sampleLatex);
    assert.equal(ta2.value, sampleLatex);
    assert.equal(ta2.selectionStart, sampleLatex.length);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('TextHistory & Integrated Mobile Keyboard Undo/Redo Buttons: tracks edits, keeps focus, and syncs across Editor & Notepad', () => {
  const makeTa = (id, value = '') => {
    const el = createMockElement('textarea');
    el.id = id;
    el.value = value;
    el.selectionStart = value.length;
    el.selectionEnd = value.length;
    el.focusCalls = 0;
    el.focus = () => { el.focusCalls++; };
    el.setSelectionRange = (ns, ne) => {
      el.selectionStart = ns;
      el.selectionEnd = ne;
    };
    el.setRangeText = (rep, start, end) => {
      el.value = el.value.slice(0, start) + rep + el.value.slice(end);
    };
    el.dispatchEvent = evt => el.dispatch(evt.type, evt);
    return el;
  };

  const enhanceEl = el => {
    el.insertBefore = (node, ref) => {
      node.parentNode = el;
      const idx = ref ? el.children.indexOf(ref) : -1;
      if (idx >= 0) el.children.splice(idx, 0, node);
      else el.children.push(node);
      return node;
    };
    el.append = (...nodes) => { for (const n of nodes) el.appendChild(n); };
    el.prepend = (...nodes) => {
      for (const n of nodes.slice().reverse()) {
        n.parentNode = el;
        el.children.unshift(n);
      }
    };
    el.replaceChildren = (...nodes) => {
      el.children.length = 0;
      for (const n of nodes) {
        if (n?._isFragment) n.children.forEach(c => el.appendChild(c));
        else el.appendChild(n);
      }
    };
    el.querySelector = sel => {
      for (const ch of el.children) {
        if (sel.startsWith('.') && ch.classList?.contains(sel.slice(1).split('[')[0])) return ch;
        if (sel.startsWith('#') && ch.id === sel.slice(1)) return ch;
        const deep = ch.querySelector?.(sel);
        if (deep) return deep;
      }
      return null;
    };
    el.querySelectorAll = () => [];
    return el;
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevTa = state.ta;

  const mockBody = enhanceEl(createMockElement('body'));
  const mockNotepadView = enhanceEl(createMockElement('div'));
  mockNotepadView.id = 'notepad-view';
  const editorFooter = enhanceEl(createMockElement('footer'));
  const notepadFooter = enhanceEl(createMockElement('div'));
  notepadFooter.classList.add('notepad-footer');
  mockBody.appendChild(mockNotepadView);
  mockBody.appendChild(editorFooter);
  mockNotepadView.appendChild(notepadFooter);
  const ta = makeTa('latex-input', '');
  const npTa = makeTa('notepad-input', '');
  state.ta = ta;

  let restoreCalls = 0;
  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __updateLatexAutocompleteFor: () => {},
  };
  globalThis.document = {
    activeElement: ta,
    body: mockBody,
    documentElement: enhanceEl(createMockElement('html')),
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    createElement(tag) {
      return enhanceEl(createMockElement(tag));
    },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === 'footer') return editorFooter;
      if (sel === '.notepad-footer') return notepadFooter;
      if (sel === '#notepad-view') return mockNotepadView;
      if (sel === '#mg-mobile-keyboard') return mockBody.querySelector('#mg-mobile-keyboard');
      if (sel === '.mg-kbd-reopen-bar') return mockBody.querySelector('.mg-kbd-reopen-bar');
      if (sel === '#latex-input') return ta;
      if (sel === '#notepad-input') return npTa;
      return null;
    },
  };

  const ac = new AbortController();
  try {
    bindTextareaHistory(ta, { signal: ac.signal, onRestore: () => { restoreCalls++; } });
    bindTextareaHistory(npTa, { signal: ac.signal });
    initMobileKeyboard(ac);
    openMobileKeyboard();

    const kbdEl = mockBody.querySelector('#mg-mobile-keyboard');
    const topHistory = kbdEl?.querySelector('.mg-kbd-top-history');
    const bottomRow = kbdEl?.querySelector('.mg-kbd-row-bottom');
    const undoBtn = topHistory?.querySelector('.mg-history-undo');
    const redoBtn = topHistory?.querySelector('.mg-history-redo');

    assert.ok(undoBtn && redoBtn, 'Expected integrated Undo/Redo buttons inside #mg-mobile-keyboard middle topbar');
    assert.equal(bottomRow?.querySelector('.mg-history-undo'), null, 'Undo must NOT remain in bottom row');
    assert.equal(bottomRow?.querySelector('.mg-history-redo'), null, 'Redo must NOT remain in bottom row');
    assert.equal(topHistory.children.indexOf(undoBtn), 0);
    assert.equal(topHistory.children.indexOf(redoBtn), 1);
    assert.equal(undoBtn.disabled, true);
    assert.equal(redoBtn.disabled, true);
    assert.equal(undoBtn.hidden, true, 'Undo must be hidden when no undo action exists');
    assert.equal(redoBtn.hidden, true, 'Redo must be hidden when no redo action exists');
    assert.equal(undoBtn.getAttribute('hidden'), '');
    assert.equal(redoBtn.getAttribute('hidden'), '');

    // Visibility independence: hiding main Action Bar does not affect integrated keyboard
    applyActionsHidden(true, false);
    assert.equal(editorFooter.classList.contains('hidden'), true);
    assert.equal(notepadFooter.classList.contains('hidden'), true);
    assert.equal(kbdEl.classList.contains('hidden'), false);
    applyActionsHidden(false, false);

    // Prevent soft-keyboard blur on touch/mouse press
    let mousedownPrevented = false;
    undoBtn.dispatch('mousedown', { preventDefault() { mousedownPrevented = true; } });
    assert.equal(mousedownPrevented, true);

    // 1. Typing 'ab' coalesces, then ' ' starts a new undo entry -> Undo becomes visible!
    ta.value = 'a'; ta.setSelectionRange(1, 1);
    ta.dispatch('input', { inputType: 'insertText', data: 'a' });
    ta.value = 'ab'; ta.setSelectionRange(2, 2);
    ta.dispatch('input', { inputType: 'insertText', data: 'b' });
    ta.value = 'ab '; ta.setSelectionRange(3, 3);
    ta.dispatch('input', { inputType: 'insertText', data: ' ' });
    assert.equal(undoBtn.disabled, false);
    assert.equal(undoBtn.hidden, false);
    assert.equal(undoBtn.getAttribute('hidden'), null);
    assert.equal(redoBtn.hidden, true);

    // 2. Press Undo -> restores 'ab' with caret at 2 and reveals Redo
    undoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(ta.value, 'ab');
    assert.equal(ta.selectionStart, 2);
    assert.equal(restoreCalls, 1);
    assert.equal(redoBtn.disabled, false);
    assert.equal(redoBtn.hidden, false);

    // 3. Press Undo again -> restores '' and hides Undo
    undoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(ta.value, '');
    assert.equal(undoBtn.disabled, true);
    assert.equal(undoBtn.hidden, true);
    assert.equal(redoBtn.hidden, false);

    // 4. Press Redo -> restores 'ab' (still has 'ab ' to redo), then Redo again -> restores 'ab ' and hides Redo
    redoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(ta.value, 'ab');
    assert.equal(undoBtn.disabled, false);
    assert.equal(undoBtn.hidden, false);
    assert.equal(redoBtn.hidden, false);
    redoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(ta.value, 'ab ');
    assert.equal(undoBtn.hidden, false);
    assert.equal(redoBtn.hidden, true);

    // 5. Switch active target to Notepad -> integrated Undo/Redo syncs & operates on #notepad-input
    mockBody.classList.add('notepad-open');
    globalThis.document.activeElement = npTa;
    replaceRangePreservingUndo(npTa, 0, 0, '$x^2$', 5, 5);
    replaceRangePreservingUndo(npTa, 0, npTa.value.length, '', 0, 0);
    assert.equal(npTa.value, '');
    assert.equal(undoBtn.hidden, false);
    undoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(npTa.value, '$x^2$');
    assert.equal(npTa.selectionStart, 5);
    redoBtn.dispatch('pointerdown', { pointerType: 'touch' });
    assert.equal(npTa.value, '');

    // 6. resetTextareaHistory clears stack to current draft baseline -> both Undo & Redo hide again
    mockBody.classList.remove('notepad-open');
    globalThis.document.activeElement = ta;
    resetTextareaHistory(ta);
    assert.deepEqual(getTextareaHistoryState(ta), { canUndo: false, canRedo: false });
    assert.equal(undoBtn.disabled, true);
    assert.equal(redoBtn.disabled, true);
    assert.equal(undoBtn.hidden, true);
    assert.equal(redoBtn.hidden, true);
  } finally {
    closeMobileKeyboard();
    ac.abort();
    state.ta = prevTa;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Android IME Auto-Insertion ($ and {): works identically to Desktop in Notepad & Editor and supports single-step Undo', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevTa = state.ta;
  const prevAutoBraces = state.autoBracesEnabled;

  const makeInteractiveTa = id => {
    const el = createMockElement('textarea');
    el.id = id;
    el.value = '';
    el.selectionStart = 0;
    el.selectionEnd = 0;
    el.scrollTop = 0;
    el.scrollLeft = 0;
    el.clientWidth = 320;
    el.clientHeight = 160;
    el.scrollHeight = 160;
    el.focus = () => {};
    el.setSelectionRange = (ns, ne) => {
      el.selectionStart = ns;
      el.selectionEnd = ne;
    };
    el.setRangeText = (rep, start, end) => {
      el.value = el.value.slice(0, start) + rep + el.value.slice(end);
    };
    el.dispatchEvent = evt => el.dispatch(evt.type, evt);
    return el;
  };

  const edTa = makeInteractiveTa('latex-input');
  const npTa = makeInteractiveTa('notepad-input');
  state.ta = edTa;
  state.autoBracesEnabled = true;

  globalThis.chrome = undefined;
  globalThis.requestAnimationFrame = fn => { fn(); return 1; };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    __renderPreview: () => {},
    __refreshSyntaxHighlight: () => {},
    __updateLatexAutocompleteFor: () => {},
    __refreshNotepadCaret: () => {},
    __ensureNotepadCaretVisible: () => {},
  };
  globalThis.document = {
    activeElement: npTa,
    body: { classList: createMockElement('div').classList },
    documentElement: { getAttribute: () => 'dark', setAttribute: () => {} },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
    querySelector: sel => {
      if (sel === '#latex-input') return edTa;
      if (sel === '#notepad-input') return npTa;
      return null;
    },
  };

  // Helper simulating Android IME non-cancelable keyCode 229 + insertCompositionText + input fallback
  const typeAndroidComposition = (ta, ch) => {
    ta.dispatch('keydown', { key: 'Unidentified', keyCode: 229, isComposing: false });
    const bi = ta.dispatch('beforeinput', { inputType: 'insertCompositionText', data: ch, cancelable: false });
    assert.equal(bi !== undefined, true);
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + ch + ta.value.slice(e);
    ta.setSelectionRange(s + 1, s + 1);
    ta.dispatch('input', { inputType: 'insertCompositionText', data: ch });
  };

  // Helper simulating Android IME cancelable beforeinput(insertText)
  const typeAndroidCancelable = (ta, ch) => {
    ta.dispatch('keydown', { key: 'Unidentified', keyCode: 229, isComposing: false });
    let prevented = false;
    ta.dispatch('beforeinput', {
      inputType: 'insertText',
      data: ch,
      cancelable: true,
      preventDefault() { prevented = true; },
    });
    if (!prevented) {
      const s = ta.selectionStart;
      const e = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + ch + ta.value.slice(e);
      ta.setSelectionRange(s + 1, s + 1);
      ta.dispatch('input', { inputType: 'insertText', data: ch });
    }
  };

  const ac = new AbortController();
  try {
    initEditorHandlers(ac);
    initNotepadInputs(ac);

    // 1. Notepad Android IME composition: '$' outside math -> '$$' with caret at 1
    typeAndroidComposition(npTa, '$');
    assert.equal(npTa.value, '$$');
    assert.equal(npTa.selectionStart, 1);

    // Single-step Undo after auto-paired '$$' goes cleanly back to '' (not '$')
    assert.equal(undoTextarea(npTa), true);
    assert.equal(npTa.value, '');
    assert.equal(redoTextarea(npTa), true);
    assert.equal(npTa.value, '$$');
    assert.equal(npTa.selectionStart, 1);

    // 2. Typing second '$' inside '$|$' upgrades to '$$$$' with caret at 2
    typeAndroidCancelable(npTa, '$');
    assert.equal(npTa.value, '$$$$');
    assert.equal(npTa.selectionStart, 2);

    // 3. Typing '{' inside math inserts '{}' with caret centered
    typeAndroidComposition(npTa, '{');
    assert.equal(npTa.value, '$${}$$');
    assert.equal(npTa.selectionStart, 3);

    // 4. Typing '{' outside math in Notepad stays plain '{'
    npTa.value = 'hello ';
    npTa.setSelectionRange(6, 6);
    resetTextareaHistory(npTa);
    typeAndroidComposition(npTa, '{');
    assert.equal(npTa.value, 'hello {');

    // 5. Selection wrapping with '$' in Notepad
    npTa.value = 'x^2';
    npTa.setSelectionRange(0, 3);
    typeAndroidCancelable(npTa, '$');
    assert.equal(npTa.value, '$x^2$');
    assert.equal(npTa.selectionStart, 1);
    assert.equal(npTa.selectionEnd, 4);

    // 6. Editor Android IME: '{' inserts '{}' with caret inside & single-step Undo
    typeAndroidComposition(edTa, '{');
    assert.equal(edTa.value, '{}');
    assert.equal(edTa.selectionStart, 1);
    assert.equal(undoTextarea(edTa), true);
    assert.equal(edTa.value, '');

    // 7. Cancelable Android IME '$': commits natively (no beforeinput.preventDefault or execCommand)
    // and allows native cursor swipe/selection right past the closing '$' to index 2
    npTa.value = '';
    npTa.setSelectionRange(0, 0);
    resetTextareaHistory(npTa);
    let execCalls = 0;
    const prevExec = globalThis.document.execCommand;
    globalThis.document.execCommand = () => { execCalls++; return true; };
    try {
      let preventedOnOpenDollar = false;
      npTa.dispatch('keydown', { key: 'Unidentified', keyCode: 229, isComposing: false });
      npTa.dispatch('beforeinput', {
        inputType: 'insertText',
        data: '$',
        cancelable: true,
        preventDefault() { preventedOnOpenDollar = true; },
      });
      assert.equal(preventedOnOpenDollar, false);
      npTa.value = '$';
      npTa.setSelectionRange(1, 1);
      npTa.dispatch('input', { inputType: 'insertText', data: '$' });
      assert.equal(execCalls, 0);
      assert.equal(npTa.value, '$$');
      assert.equal(npTa.selectionStart, 1);

      // Native Gboard spacebar swipe / DPAD_RIGHT moves cursor past auto-inserted closing '$'
      npTa.dispatch('keydown', { key: 'ArrowRight', keyCode: 39, isComposing: false });
      npTa.setSelectionRange(2, 2);
      npTa.dispatch('keyup', { key: 'ArrowRight', keyCode: 39, isComposing: false });
      assert.equal(npTa.selectionStart, 2);
      assert.equal(npTa.selectionEnd, 2);
    } finally {
      globalThis.document.execCommand = prevExec;
    }
  } finally {
    ac.abort();
    state.ta = prevTa;
    state.autoBracesEnabled = prevAutoBraces;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Editor Clear Button: two-step confirmation clears editor draft and preserves Undo', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevChrome = globalThis.chrome;
  const prevTa = state.ta;

  const ta = createMockElement('textarea');
  ta.id = 'latex-input';
  ta.value = '\\frac{a}{b}';
  ta.selectionStart = 11;
  ta.selectionEnd = 11;
  ta.focus = () => {};
  ta.setSelectionRange = (ns, ne) => { ta.selectionStart = ns; ta.selectionEnd = ne; };
  ta.setRangeText = (rep, start, end) => { ta.value = ta.value.slice(0, start) + rep + ta.value.slice(end); };
  ta.dispatchEvent = evt => ta.dispatch(evt.type, evt);

  const clearBtn = createMockElement('button');
  clearBtn.id = 'editor-clear-btn';
  clearBtn.textContent = 'Εκκαθάριση';

  let renderCalls = 0;
  let closedAc = false;
  globalThis.chrome = undefined;
  globalThis.window = {
    __renderPreview: () => { renderCalls++; },
    __refreshSyntaxHighlight: () => {},
    __closeLatexAutocomplete: () => { closedAc = true; },
  };
  globalThis.document = {
    activeElement: ta,
    documentElement: { getAttribute: () => null, setAttribute: () => {} },
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
    querySelector: sel => {
      if (sel === '#editor-clear-btn') return clearBtn;
      if (sel === '#latex-input') return ta;
      return null;
    },
  };

  const ac = new AbortController();
  try {
    state.ta = ta;
    bindTextareaHistory(ta, { signal: ac.signal });
    initActions(ac);

    // First tap: arm confirmation without clearing text yet
    clearBtn.dispatch('click');
    assert.equal(clearBtn.dataset.confirm, '1');
    assert.equal(clearBtn.classList.contains('confirming'), true);
    assert.equal(clearBtn.textContent, 'Σίγουρα;');
    assert.equal(ta.value, '\\frac{a}{b}');

    // Second tap: clears editor, resets confirmation, preserves Undo
    clearBtn.dispatch('click');
    assert.equal(ta.value, '');
    assert.equal(clearBtn.dataset.confirm, '');
    assert.equal(clearBtn.classList.contains('confirming'), false);
    assert.equal(clearBtn.textContent, 'Εκκαθάριση');
    assert.equal(closedAc, true);
    assert.ok(renderCalls >= 1);

    // Undo restores cleared formula
    assert.equal(undoTextarea(ta), true);
    assert.equal(ta.value, '\\frac{a}{b}');
  } finally {
    ac.abort();
    state.ta = prevTa;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.chrome = prevChrome;
  }
});

test('Mobile Keyboard Gboard CSS, single-line Notepad Action Bar, Android tutorial step, and README Play Protect docs', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  const addCss = fs.readFileSync(path.join(root, 'css/v350-additions.css'), 'utf8');
  assert.equal(/\.mg-utility-bar\b/.test(addCss), false, 'Legacy .mg-utility-bar CSS must be deleted');
  assert.match(addCss, /\.mg-mobile-keyboard\s*\{[^}]*touch-action:\s*none;/s);
  assert.match(addCss, /\.mg-kbd-sheet\s*\{[^}]*touch-action:\s*none;/s);
  assert.match(addCss, /\.mg-mobile-keyboard\.is-partially-lowered/);
  assert.match(addCss, /\.mg-kbd-topbar\s*\{[^}]*grid-template-columns:\s*1fr\s+auto\s+1fr/s);
  assert.match(addCss, /\.mg-kbd-top-history\s*\{[^}]*grid-column:\s*2;[^}]*justify-self:\s*center/s);
  assert.match(addCss, /\.mg-kbd-row\.is-row-bottom\s*\{[^}]*grid-template-columns:\s*1\.08fr\s+0\.92fr\s+0\.88fr\s+3\.30fr\s+0\.72fr\s+0\.72fr\s+1\.28fr/s);
  assert.match(addCss, /\.mg-kbd-key\.is-latex-switch\s*\{/);
  assert.match(addCss, /\.mg-kbd-key\.is-cmd\.is-cmd-sym\s*\{/);
  assert.match(addCss, /\.mg-kbd-key\.is-sympage\s*\{/);
  assert.equal(/\.mg-kbd-key\.is-comma-tex\b/.test(addCss), false);
  assert.equal(/\.mg-kbd-subhint\b/.test(addCss), false);
  assert.match(addCss, /\.mg-kbd-longpress-popup\.is-reversed\s*\{[^}]*flex-direction:\s*row-reverse;/s);
  assert.match(addCss, /\.mg-spacebar-arrows\s+svg\s*\{/);
  assert.match(addCss, /\.mg-history-btn\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  assert.match(addCss, /\.mg-kbd-key\s*\{[^}]*touch-action:\s*none;/s);
  assert.match(addCss, /\.mg-kbd-key-popup\s*\{/);
  assert.match(addCss, /\.mg-kbd-longpress-popup\s*\{/);
  assert.match(addCss, /\.mg-kbd-reopen-bar\s*\{/);
  assert.match(addCss, /html\[data-mobile="true"\]\s+\.notepad-footer[^}]*flex-wrap:\s*nowrap/s);
  assert.match(addCss, /@media\s*\(pointer:\s*coarse\)\s*\{[^}]*\.notepad-footer\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(addCss, /@media\s*\(max-height:\s*480px\)/);

  const npFixCss = fs.readFileSync(path.join(root, 'css/notepad-placeholder-fix.css'), 'utf8');
  assert.equal(/\.mg-utility-bar\b/.test(npFixCss), false);
  assert.match(npFixCss, /#mg-mobile-keyboard/);
  assert.match(npFixCss, /\.mg-kbd-reopen-bar/);

  const mobileSteps = getAllStepDefinitions({ isDesktop: false, isMobile: true });
  const kbdStep = mobileSteps.find(s => s.id === 'mobile-keyboard');
  assert.ok(kbdStep, 'Expected mobile-keyboard tutorial step on mobile');
  assert.deepEqual(kbdStep.targets, ['#mg-mobile-keyboard', '.mg-kbd-reopen-bar']);
  assert.equal(kbdStep.optionalTargets, true);
  assert.match(kbdStep.body, /Undo\s*\/\s*Redo/);
  assert.match(kbdStep.body, /\?123\/ABC/);
  assert.match(kbdStep.body, /TeX/);
  assert.match(kbdStep.body, /Υδρόγειο/);
  assert.match(kbdStep.body, /Spacebar/);

  const desktopSteps = getAllStepDefinitions({ isDesktop: true, isMobile: false });
  assert.equal(desktopSteps.some(s => s.id === 'mobile-keyboard' || s.id === 'utility-bar'), false);

  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /Google Play Protect/);
  assert.match(readme, /Περισσότερες λεπτομέρειες/);
  assert.match(readme, /Εγκατάσταση ούτως ή άλλως/);
  assert.equal(/\bcd mobile\b|\bnpm run apk\b|Android SDK/.test(readme), false);
});

