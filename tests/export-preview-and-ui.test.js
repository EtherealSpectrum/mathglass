import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();

test('Settings and Export menus no longer contain redundant export scale controls', () => {
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.equal(popupHtml.includes('id="export-scale-label"'), false);
  assert.equal(popupHtml.includes('id="export-scale-auto-badge"'), false);
  assert.equal(popupHtml.includes('id="export-scale-down"'), false);
  assert.equal(popupHtml.includes('id="export-scale-up"'), false);
  assert.equal(popupHtml.includes('Κλίμακα Εξαγωγών'), false);
  assert.equal(popupHtml.includes('id="export-scale-menu-row"'), false);
  assert.equal(popupHtml.includes('id="notepad-export-scale-row"'), false);

  const controlsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'controls.js'), 'utf8');
  assert.equal(controlsSrc.includes('#export-scale-down'), false);
  assert.equal(controlsSrc.includes('#export-scale-menu-down'), false);
  assert.equal(controlsSrc.includes('#notepad-export-scale-down'), false);

  const visualsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'visuals.js'), 'utf8');
  assert.equal(visualsSrc.includes('#export-scale-label'), false);
  assert.equal(visualsSrc.includes('#export-scale-menu-val'), false);
});

test('Settings toggle and Web Mode button positions are swapped in standalone header', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  const headerStart = mainSrc.indexOf('bar.innerHTML = `');
  assert.ok(headerStart !== -1);
  const headerSlice = mainSrc.slice(headerStart, mainSrc.indexOf('`;', headerStart));
  const settingsIdx = headerSlice.indexOf('id="settings-toggle"');
  const forumIdx = headerSlice.indexOf('${forumBtnHtml}');
  assert.ok(settingsIdx !== -1 && forumIdx !== -1);
  assert.ok(settingsIdx < forumIdx, 'Expected #settings-toggle to precede ${forumBtnHtml}');
});

test('Export scale dialog provides full Chrome-Print-style live export preview and per-format controls', () => {
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.equal(popupHtml.includes('id="export-font-sample"'), false);
  assert.equal(popupHtml.includes('mg-export-size-sample-box'), false);
  assert.ok(popupHtml.includes('id="export-print-stage"'));
  assert.ok(popupHtml.includes('id="export-print-sheet"'));
  assert.ok(popupHtml.includes('id="export-preview-dims"'));
  assert.equal(popupHtml.includes('id="export-preview-scale-btn"'), false);
  assert.equal(popupHtml.includes('id="export-preview-fit-btn"'), false);
  assert.ok(popupHtml.includes('id="export-tex-code-btn"'));

  // Per-format customization controls
  for (const id of [
    'export-dim-w',
    'export-dim-h',
    'export-dim-lock',
    'export-dim-reset',
    'export-dim-fit-row',
    'export-opt-res-row',
    'export-page-width',
    'export-pdf-paper',
    'export-pdf-orient-row',
    'export-tex-mode-row',
    'export-tex-delim',
    'export-tex-class',
    'export-tex-paper',
    'export-tex-margins',
    'export-tex-lang',
    'export-pad-slider',
    'export-pad-input',
    'export-bg-row',
    'export-bg-color',
    'export-html-row',
    'export-html-title',
    'export-align-row',
  ]) {
    assert.ok(popupHtml.includes(`id="${id}"`), `Expected #${id} in popup.html`);
  }
  assert.ok(popupHtml.includes('data-preview-view="fit"'));
  assert.ok(popupHtml.includes('data-preview-view="scale"'));
  assert.ok(popupHtml.includes('data-export-fit="contain"'));
  assert.ok(popupHtml.includes('data-export-fit="center"'));

  const actionsIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'index.js'), 'utf8');
  assert.match(actionsIndexSrc, /openExportFontModal\(\{\s*mode,/);
  assert.ok(actionsIndexSrc.includes('runExport(mode, fmt, btn, exportOpts)'));

  const exportFontDir = path.join(ROOT, 'js', 'popup', 'actions', 'export-font');
  const modalSrc = fs.readdirSync(exportFontDir)
    .filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(exportFontDir, name), 'utf8'))
    .join('\n');
  assert.ok(modalSrc.includes('buildExportContainer'));
  assert.ok(modalSrc.includes('compileBusyTex'));
  assert.ok(modalSrc.includes('prepareExportBusyTexBlocks'));
  assert.ok(modalSrc.includes('convertNotepadToLatex'));
  assert.ok(modalSrc.includes('buildEditorLatexDocument'));
  assert.ok(modalSrc.includes('applyPreviewViewportZoom'));
  assert.equal(modalSrc.includes('export-preview-scale-btn'), false);
  assert.equal(modalSrc.includes('export-preview-fit-btn'), false);
  assert.ok(modalSrc.includes('getBusyTexFallbackEngine'));
  assert.ok(modalSrc.includes('BUSYTEX_FALLBACK_NONE'));
  assert.ok(modalSrc.includes('canKeepStaleBusyTexPreview'));
  assert.ok(modalSrc.includes('shouldAbort'));
  assert.ok(modalSrc.includes("sheet.style.transform = 'none'"));

  const runnersSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'export-runners.js'), 'utf8');
  assert.ok(runnersSrc.includes('runExport(mode, format, btn, exportOpts = {})'));
  assert.ok(runnersSrc.includes('doc.addPage'));
  assert.ok(runnersSrc.includes('buildEditorLatexDocument'));

  const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'export-preview.css'), 'utf8');
  assert.ok(cssSrc.includes('.mg-export-print-stage'));
  assert.ok(cssSrc.includes('.mg-export-print-sheet.is-transparent'));
  assert.ok(cssSrc.includes('.mg-export-pdf-paper'));
  assert.ok(cssSrc.includes('.mg-export-dims-grid'));
  assert.equal(cssSrc.includes('.export-scale-menu-row'), false);

  const exportCanvasSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'export-canvas.js'), 'utf8');
  assert.ok(exportCanvasSrc.includes('shouldAbort'));
  assert.ok(exportCanvasSrc.includes('mg-busytex-export-img'));
  assert.ok(exportCanvasSrc.includes('resampleCanvasToDimensions'));
  assert.ok(exportCanvasSrc.includes('isDarkHexColor'));
});

test('buildExportContainer keeps notepad page width constant when character fontPx scales and supports dark backgrounds', async () => {
  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;
  const created = [];

  globalThis.window = globalThis.window || {};
  globalThis.document = {
    createElement(tag) {
      const styleMap = {};
      const attrs = {};
      const el = {
        tagName: tag.toUpperCase(),
        className: '',
        innerHTML: '',
        children: [],
        style: new Proxy(styleMap, {
          set(obj, prop, val) {
            obj[prop] = val;
            return true;
          },
        }),
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k]; },
        querySelectorAll() { return []; },
        querySelector() { return null; },
        appendChild(c) { this.children.push(c); return c; },
      };
      el.style.setProperty = (k, v) => { styleMap[k] = String(v); };
      created.push(el);
      return el;
    },
    getElementById() { return null; },
  };

  try {
    const { buildExportContainer, isDarkHexColor } = await import('../js/popup/actions/export-canvas.js');

    const el1x = buildExportContainer('notepad', 'Κείμενο [latex]x^2[/latex]', 'white', 1.0, {
      pageWidthPx: 720,
      paddingPx: 24,
      bgColor: '#ffffff',
    });
    const el2x = buildExportContainer('notepad', 'Κείμενο [latex]x^2[/latex]', 'white', 2.0, {
      pageWidthPx: 720,
      paddingPx: 24,
      bgColor: '#0f172a',
    });

    assert.equal(el1x.style.width, '720px');
    assert.equal(el2x.style.width, '720px');
    assert.equal(el1x.style.fontSize, '15.00px');
    assert.equal(el2x.style.fontSize, '30.00px');
    assert.equal(el2x.style['--ink'], '#f8fafc');
    assert.equal(isDarkHexColor('#0f172a'), true);
    assert.equal(isDarkHexColor('#ffffff'), false);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
  }
});

test('export-text generates customized LaTeX documents for editor and notepad', async () => {
  const { convertNotepadToLatex, buildEditorLatexDocument } = await import('../js/popup/actions/export-text.js');

  const npTex = convertNotepadToLatex('Αρχή $x^2$', 1.25, {
    docClass: 'report',
    paperSize: 'letterpaper',
    margins: '2.5cm',
    lang: 'en',
  });
  assert.ok(npTex.includes('\\documentclass[12pt,letterpaper]{report}'));
  assert.ok(npTex.includes('\\usepackage[margin=2.5cm]{geometry}'));
  assert.ok(npTex.includes('\\usepackage[english]{babel}'));
  assert.ok(npTex.includes('\\fontsize{15.0}{18.0}\\selectfont'));

  const edSnippet = buildEditorLatexDocument('\\frac{a}{b}', 1, {
    texOutputMode: 'snippet',
    delimiter: 'brackets',
  });
  assert.equal(edSnippet, '\\[\n\\frac{a}{b}\n\\]');

  const edDoc = buildEditorLatexDocument('\\frac{a}{b}', 1.5, {
    texOutputMode: 'document',
    docClass: 'article',
    paperSize: 'a5paper',
    margins: '1.5cm',
    lang: 'el-en',
  });
  assert.ok(edDoc.includes('\\documentclass[12pt,a5paper]{article}'));
  assert.ok(edDoc.includes('\\usepackage[margin=1.5cm]{geometry}'));
  assert.ok(edDoc.includes('\\scalebox{1.50}'));
});

test('Hover LaTeX source popup omits header bar/buttons and copies LaTeX directly on formula click', async () => {
  const overrideSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'css', 'mathematica-latex-override.css'), 'utf8');

  const popupStart = overrideSrc.indexOf("pop.id = 'mg-source-popup'");
  assert.ok(popupStart !== -1);
  const popupSlice = overrideSrc.slice(popupStart, overrideSrc.indexOf('`;', popupStart));

  assert.equal(popupSlice.includes('mg-src-head'), false);
  assert.equal(popupSlice.includes('mg-src-head-actions'), false);
  assert.equal(popupSlice.includes('mg-src-copy'), false);
  assert.equal(popupSlice.includes('mg-src-close'), false);
  assert.equal(popupSlice.includes('Πηγαίος κώδικας LaTeX'), false);
  assert.equal(popupSlice.includes('Αντιγραφή LaTeX'), false);
  assert.equal(popupSlice.includes('mg-src-label'), false);
  assert.equal(popupSlice.includes('mg-src-row'), false);
  assert.ok(popupSlice.includes('id="mg-src-raw"'));
  assert.ok(popupSlice.includes('class="mg-src-copied-toast"'));

  assert.equal(cssSrc.includes('.mg-src-head'), false);
  assert.equal(cssSrc.includes('.mg-src-head-actions'), false);
  assert.equal(cssSrc.includes('.mg-src-copy'), false);
  assert.equal(cssSrc.includes('.mg-src-close'), false);
  assert.equal(cssSrc.includes('.mg-src-label'), false);
  assert.equal(cssSrc.includes('.mg-src-row'), false);
  assert.ok(cssSrc.includes('.mg-math-override.mg-source-copied'));
  assert.ok(cssSrc.includes('#mg-source-popup.is-copied .mg-src-copied-toast'));

  function makeClassList(el) {
    const set = new Set();
    return {
      add(...cls) { cls.forEach(c => { if (c) set.add(c); }); el.className = Array.from(set).join(' '); },
      remove(...cls) { cls.forEach(c => set.delete(c)); el.className = Array.from(set).join(' '); },
      contains(c) { return set.has(c); },
    };
  }
  function makeNode(tag, attrs = {}) {
    const el = {
      tagName: String(tag).toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      attrs: { ...attrs },
      children: [],
      parentNode: null,
      style: {},
      _innerHTML: '',
      _textContent: '',
      get textContent() { return this._textContent; },
      set textContent(v) { this._textContent = String(v ?? ''); },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) {
        this._innerHTML = String(v ?? '');
        if (this._innerHTML.includes('id="mg-src-raw"')) {
          this._rawCodeEl = makeNode('code', { id: 'mg-src-raw', className: 'mg-src-code' });
          this._rawCodeEl.parentNode = this;
        }
      },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      contains(other) {
        let cur = other;
        while (cur) { if (cur === this) return true; cur = cur.parentNode; }
        return false;
      },
      closest(sel) {
        if (sel === '.mg-math-override' && this.classList.contains('mg-math-override')) return this;
        return this.parentNode?.closest?.(sel) || null;
      },
      querySelector(sel) {
        if (sel === '#mg-src-raw') return this._rawCodeEl || null;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
      matches() { return false; },
      getBoundingClientRect() { return { left: 20, top: 40, right: 140, bottom: 64, width: 120, height: 24 }; },
    };
    el.classList = makeClassList(el);
    if (attrs.className) el.classList.add(...attrs.className.split(/\s+/));
    return el;
  }

  const docListeners = new Map();
  const body = makeNode('body');
  const htmlEl = makeNode('html');
  const doc = {
    readyState: 'complete',
    documentElement: htmlEl,
    body,
    createElement: tag => makeNode(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    contains(node) { return body.contains(node) || htmlEl.contains(node); },
  };
  const copiedValues = [];
  const win = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=1'),
    innerWidth: 1280,
    innerHeight: 800,
    getSelection: () => ({ isCollapsed: true, toString: () => '' }),
    addEventListener() {},
  };
  win.window = win;
  const nav = {
    clipboard: {
      writeText(text) {
        copiedValues.push(text);
        return Promise.resolve();
      },
    },
  };

  vm.runInNewContext(overrideSrc, {
    window: win,
    document: doc,
    navigator: nav,
    URL,
    setTimeout,
    clearTimeout,
    console,
  });
  assert.ok((docListeners.get('click') || []).length > 0, 'Expected bootWhenEngineReady to bind click listener');

  const formulaNode = makeNode('span', {
    className: 'mg-math-override',
    'data-mg-formula': '\\frac{x}{y} = \\frac{2}{3}',
  });
  body.appendChild(formulaNode);

  for (const fn of (docListeners.get('click') || [])) {
    fn({ target: formulaNode });
  }
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.deepEqual(copiedValues, ['\\frac{x}{y} = \\frac{2}{3}']);
  const popup = body.children.find(c => c.id === 'mg-source-popup');
  assert.ok(popup, 'Expected #mg-source-popup to be mounted in document.body');
  assert.equal(popup.classList.contains('active'), true);
  assert.equal(popup.classList.contains('is-copied'), true);
  assert.equal(formulaNode.classList.contains('mg-source-copied'), true);
  assert.equal(popup.querySelector('#mg-src-raw').textContent, '\\frac{x}{y} = \\frac{2}{3}');
});

test('resampleCanvasToDimensions supports contain (fit) and center (keep px scale) modes', async () => {
  const prevDoc = globalThis.document;
  const drawCalls = [];
  globalThis.document = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        width: 0,
        height: 0,
        getContext() {
          return {
            fillStyle: '',
            imageSmoothingEnabled: false,
            imageSmoothingQuality: '',
            fillRect() {},
            drawImage(src, dx, dy, dw, dh) {
              drawCalls.push({ dx, dy, dw, dh });
            },
          };
        },
      };
    },
  };
  try {
    const { resampleCanvasToDimensions } = await import('../js/popup/actions/export-canvas.js');
    const src = { width: 100, height: 50 };

    resampleCanvasToDimensions(src, 400, 200, '#ffffff', 'contain');
    resampleCanvasToDimensions(src, 400, 200, '#ffffff', 'center');

    assert.deepEqual(drawCalls[0], { dx: 0, dy: 0, dw: 400, dh: 200 });
    assert.deepEqual(drawCalls[1], { dx: 150, dy: 75, dw: 100, dh: 50 });
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Open header popups dynamically re-anchor under their trigger button or host coordinates on window resize', async () => {
  const winListeners = new Map();
  const docListeners = new Map();
  let settingsBtnRect = { left: 420, top: 8, right: 452, bottom: 40, width: 32, height: 32 };
  let settingsBtnVisible = true;
  let popupWidth = 420;
  let popupHeight = 360;

  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add(...cls) { cls.forEach(c => c && set.add(c)); },
      remove(...cls) { cls.forEach(c => set.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); },
    };
  };

  const makeMockEl = (id, { rectFn, width = 0, height = 0 } = {}) => ({
    id,
    isConnected: true,
    scrollTop: 0,
    style: {},
    classList: makeClassList(),
    addEventListener() {},
    removeEventListener() {},
    closest() { return null; },
    getBoundingClientRect: rectFn || (() => ({ left: 0, top: 0, width, height, right: width, bottom: height })),
  });

  const settingsToggle = makeMockEl('settings-toggle', {
    rectFn: () => (settingsBtnVisible ? settingsBtnRect : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  });
  const settingsPopup = makeMockEl('settings-popup', {
    rectFn: () => ({
      left: parseFloat(settingsPopup.style.left) || 0,
      top: parseFloat(settingsPopup.style.top) || 0,
      width: popupWidth,
      height: popupHeight,
      right: (parseFloat(settingsPopup.style.left) || 0) + popupWidth,
      bottom: (parseFloat(settingsPopup.style.top) || 0) + popupHeight,
    }),
  });
  const headerBar = makeMockEl('standalone-header');
  const bySelector = new Map([
    ['#settings-toggle', settingsToggle],
    ['#settings-popup', settingsPopup],
    ['.standalone-header', headerBar],
  ]);

  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    innerWidth: globalThis.innerWidth,
    innerHeight: globalThis.innerHeight,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    location: globalThis.location,
  };

  globalThis.innerWidth = 800;
  globalThis.innerHeight = 600;
  globalThis.requestAnimationFrame = fn => { fn(16); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.window = {
    parent: null,
    innerWidth: 800,
    innerHeight: 600,
    location: new URL('http://127.0.0.1:3000/popup.html'),
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = winListeners.get(ev);
      if (list) winListeners.set(ev, list.filter(f => f !== fn));
    },
  };
  globalThis.window.parent = globalThis.window;
  globalThis.location = globalThis.window.location;
  globalThis.document = {
    documentElement: { getAttribute: () => null, style: { setProperty() {}, getPropertyValue: () => '' }, classList: makeClassList() },
    body: { classList: makeClassList() },
    querySelector: sel => bySelector.get(sel) || null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, []);
      docListeners.get(ev).push(fn);
    },
    removeEventListener(ev, fn) {
      const list = docListeners.get(ev);
      if (list) docListeners.set(ev, list.filter(f => f !== fn));
    },
  };

  try {
    const posMod = await import(`../js/popup/toolbar/position.js?resizeTest=${Date.now()}`);
    const popMod = await import(`../js/popup/toolbar/popups.js?resizeTest=${Date.now()}`);
    const ac = new AbortController();
    popMod.bind(ac);

    // 1. Standalone/Desktop: open settings popup at 800px width, then maximize to 1440px where button shifts to 980px
    posMod.positionPopup(settingsPopup, settingsToggle);
    assert.equal(settingsPopup.style.left, '372px');

    globalThis.innerWidth = 1440;
    globalThis.window.innerWidth = 1440;
    settingsBtnRect = { left: 980, top: 8, right: 1012, bottom: 40, width: 32, height: 32 };
    for (const fn of (winListeners.get('resize') || [])) fn({ type: 'resize' });
    assert.equal(settingsPopup.style.left, '980px');

    // 2. Re-anchoring via __repositionActivePopups (e.g. header button scale changes while settings is open)
    settingsBtnRect = { left: 860, top: 8, right: 900, bottom: 48, width: 40, height: 40 };
    globalThis.window.__repositionActivePopups();
    assert.equal(settingsPopup.style.left, '860px');

    // 3. Embedded panel mode: host toolbar sends updated settingsLeft on resize while popup is already open
    settingsBtnVisible = false;
    popMod.setPanelAnchors({ settingsLeft: 510 });
    assert.equal(settingsPopup.style.left, '510px');
    popMod.setPanelAnchors({ settingsLeft: 910 });
    assert.equal(settingsPopup.style.left, '910px');

    ac.abort();
  } finally {
    globalThis.window = prevGlobals.window;
    globalThis.document = prevGlobals.document;
    globalThis.innerWidth = prevGlobals.innerWidth;
    globalThis.innerHeight = prevGlobals.innerHeight;
    globalThis.requestAnimationFrame = prevGlobals.requestAnimationFrame;
    globalThis.cancelAnimationFrame = prevGlobals.cancelAnimationFrame;
    globalThis.location = prevGlobals.location;
  }
});


