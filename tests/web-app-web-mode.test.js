import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const { app } = require('../server.js');

test('Removed Web Proxy and Extension ZIP download routes return 404 and are absent from server.js', async () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  assert.equal(serverSrc.includes('/api/web-proxy'), false);
  assert.equal(serverSrc.includes('/api/download/extension.zip'), false);
  assert.equal(serverSrc.includes('buildZipFromEntries'), false);

  const srv = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;

    const rProxy = await fetch(`${base}/api/web-proxy?url=${encodeURIComponent('https://www.mathematica.gr/forum/')}`);
    assert.equal(rProxy.status, 404);

    const rZip = await fetch(`${base}/api/download/extension.zip`);
    assert.equal(rZip.status, 404);
  } finally {
    await new Promise(resolve => srv.close(resolve));
  }
});

test('Zero-download Smart Bookmarklet route serves valid script with CORS headers, floating mode, and forum overrides', async () => {
  const srv = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;

    const bmRes = await fetch(`${base}/api/bookmarklet.js`);
    assert.equal(bmRes.status, 200);
    assert.match(bmRes.headers.get('content-type') || '', /application\/javascript/i);
    assert.equal(bmRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(bmRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const bmCode = await bmRes.text();
    assert.doesNotThrow(() => new vm.Script(bmCode));
    assert.ok(bmCode.includes('mathematica-inline.js'));
    assert.ok(bmCode.includes('mathematica-latex-override.js'));
    assert.ok(bmCode.includes('floating-panel.js'));
    assert.ok(bmCode.includes('mg-bm-shell-frame'));
    assert.ok(bmCode.includes('data-mg-katex'));
    assert.ok(bmCode.includes(base));

    for (const assetPath of ['/popup.html', '/css/inline-mathematica.css', '/lib/katex/katex.min.css']) {
      const r = await fetch(`${base}${assetPath}`);
      assert.equal(r.status, 200, `${assetPath} should return 200`);
      assert.equal(r.headers.get('access-control-allow-origin'), '*', `${assetPath} should allow cross-origin usage`);
      assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin', `${assetPath} CORP should be cross-origin`);
    }
  } finally {
    await new Promise(resolve => srv.close(resolve));
  }
});

test('Web App replaces Web Mode with automated Bookmarklet modal without zip/proxy excuses or window.alert/open', () => {
  const wbJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'web-browser.js'), 'utf8');
  const wbCss = fs.readFileSync(path.join(ROOT, 'css', 'web-browser.css'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  const insertJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'insert.js'), 'utf8');

  assert.ok(wbJs.includes('buildBookmarkletHref'));
  assert.ok(wbJs.includes('/api/bookmarklet.js'));
  assert.ok(wbJs.includes('mg-bm-drag-btn'));
  assert.ok(wbJs.includes('mg-bm-copy-btn'));
  assert.ok(wbJs.includes('mg-bm-open-forum'));
  assert.ok(wbJs.includes('dragstart'));
  assert.ok(wbJs.includes('dragend'));
  assert.ok(wbJs.includes('title="Σ MathGlass στο Φόρουμ"'));
  assert.equal(wbJs.includes('dataTransfer.setData'), false);
  assert.ok(wbCss.includes('.mg-bm-backdrop'));
  assert.ok(wbCss.includes('.mg-bm-drag-pill'));
  assert.ok(mainJs.includes('Μαγικός Σελιδοδείκτης — mathematica.gr'));
  assert.ok(insertJs.includes('insertViaInlineParent'));

  // Removed legacy proxy, extension zip, and unnecessary technical commentary
  assert.equal(wbJs.includes('/api/web-proxy'), false);
  assert.equal(wbJs.includes('/api/download/extension.zip'), false);
  assert.equal(wbJs.includes('chrome://extensions'), false);
  assert.equal(wbJs.includes('cloud servers (403)'), false);
  assert.equal(wbJs.includes('Οι browsers απαγορεύουν'), false);
  assert.equal(/\bwindow\.(?:alert|open)\s*\(/.test(wbJs), false);
});

test('Bookmarklet floating panel shows only floating-panel header bar and full transparency + blur parity', () => {
  const domJs = fs.readFileSync(path.join(ROOT, 'js', 'core', 'dom.js'), 'utf8');
  const preInitJs = fs.readFileSync(path.join(ROOT, 'js', 'pre-init.js'), 'utf8');
  const v350Css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  const fpJs = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  const visualsJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'visuals.js'), 'utf8');
  const bridgeJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'bridge.js'), 'utf8');

  // Floating mode detection and single-header hiding
  assert.ok(domJs.includes('export function isFloatingPanelMode()'));
  assert.ok(domJs.includes("getAttribute?.('data-floating-panel') === 'true'"));
  assert.ok(domJs.includes('mode=(?:desktop|mobile|inline|floating)'));
  assert.ok(preInitJs.includes('mode=floating'));
  assert.ok(preInitJs.includes('data-floating-panel'));
  assert.ok(v350Css.includes('html[data-floating-panel="true"] .standalone-header'));
  assert.ok(mainJs.includes('isFloatingPanelMode()'));

  // Floating panel loads popup.html?mode=floating under bookmarklet bridgeRuntime and syncs transparency + blur bidirectionally
  assert.ok(fpJs.includes("runtimeApi.getURL(bridgeRuntime ? 'popup.html?mode=floating' : 'popup.html')"));
  assert.ok(fpJs.includes('latex-panel-transparency'));
  assert.ok(fpJs.includes('latex-panel-blur-level'));
  assert.ok(fpJs.includes('latex-panel-blur-enabled'));
  assert.ok(fpJs.includes('set-transparency'));
  assert.ok(fpJs.includes('set-blur-level'));
  assert.ok(fpJs.includes('set-blur'));

  assert.ok(visualsJs.includes('postToFloatingHost'));
  assert.ok(visualsJs.includes('latex-panel-blur-level'));
  assert.ok(visualsJs.includes('latex-panel-blur-enabled'));
  assert.ok(bridgeJs.includes("case 'set-blur-level':"));
  assert.ok(bridgeJs.includes("case 'set-transparency':"));
});

test('assets/assets-catalog.json documents all music tracks and wallpapers with Pixabay URLs and authors', () => {
  const catalogPath = path.join(ROOT, 'assets', 'assets-catalog.json');
  assert.equal(fs.existsSync(catalogPath), true, 'assets/assets-catalog.json must exist');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  assert.equal(catalog.source, 'Pixabay');
  assert.equal(Array.isArray(catalog.music), true);
  assert.equal(catalog.music.length, 3);
  for (const track of catalog.music) {
    assert.ok(track.id && track.title && track.author && track.localPath && track.pageUrl);
    assert.match(track.pageUrl, /^https:\/\/pixabay\.com\/music\//);
    assert.equal(fs.existsSync(path.join(ROOT, track.localPath)), true, `${track.localPath} must exist`);
  }

  assert.equal(Array.isArray(catalog.wallpapers), true);
  assert.equal(catalog.wallpapers.length, 5);
  for (const wp of catalog.wallpapers) {
    assert.ok(wp.id && wp.name && wp.author && wp.description && wp.localPath && wp.pageUrl && wp.directUrl);
    assert.match(wp.pageUrl, /^https:\/\/pixabay\.com\/photos\//);
    assert.match(wp.directUrl, /^https:\/\/cdn\.pixabay\.com\/photo\//);
    assert.equal(fs.existsSync(path.join(ROOT, wp.localPath)), true, `${wp.localPath} must exist`);
  }
});

function createFloatingPanelHarness({ initialHostStorage = {}, useTargetShell = false } = {}) {
  const fpSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  const hostStore = { ...initialHostStorage };
  const postedToIframe = [];
  const winListeners = new Map();
  const docListeners = new Map();
  const lsMap = new Map();

  function makeEl(tag = 'div') {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      type: '',
      value: '',
      title: '',
      innerHTML: '',
      textContent: '',
      tabIndex: 0,
      style: {
        setProperty(k, v) { this[k] = v; },
        getPropertyValue(k) { return this[k] || ''; },
      },
      children,
      contentWindow: null,
      parentElement: null,
      isConnected: true,
      classList: {
        add(...names) { names.forEach(n => classes.add(n)); },
        remove(...names) { names.forEach(n => classes.delete(n)); },
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) { classes.delete(name); return false; }
            classes.add(name); return true;
          }
          if (force) classes.add(name); else classes.delete(name);
          return Boolean(force);
        },
        contains(name) { return classes.has(name); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      append(...nodes) {
        for (const n of nodes) {
          if (n && typeof n === 'object') {
            n.parentElement = el;
            children.push(n);
          }
        }
      },
      appendChild(n) { if (n && typeof n === 'object') { n.parentElement = el; children.push(n); } return n; },
      remove() {
        if (el.parentElement?.children) {
          const idx = el.parentElement.children.indexOf(el);
          if (idx >= 0) el.parentElement.children.splice(idx, 1);
        }
        el.isConnected = false;
      },
      contains(target) {
        if (target === el) return true;
        return children.some(c => typeof c.contains === 'function' ? c.contains(target) : c === target);
      },
      closest() { return null; },
      querySelector(sel) {
        if (sel === 'iframe') return children.find(c => c.tagName === 'IFRAME') || this._iframe || null;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect() { return { left: 10, top: 10, right: 610, bottom: 510, width: 600, height: 500 }; },
      focus() {},
      click() {},
      offsetWidth: 600,
      offsetHeight: 500,
      scrollWidth: 400,
    };
    if (tag.toLowerCase() === 'iframe') {
      el.contentWindow = {
        postMessage(msg) { postedToIframe.push(msg); },
        focus() {},
      };
    }
    return el;
  }

  const head = makeEl('head');
  const body = makeEl('body');
  const docEl = makeEl('html');
  docEl.clientWidth = 1280;
  docEl.clientHeight = 800;
  docEl.append(head, body);

  function findById(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (const c of node.children || []) {
      const f = findById(c, id);
      if (f) return f;
    }
    return null;
  }

  const doc = {
    head,
    body,
    documentElement: docEl,
    activeElement: body,
    createElement(tag) { return makeEl(tag); },
    createTextNode(t) { return { nodeType: 3, textContent: t }; },
    getElementById(id) { return findById(docEl, id); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };

  const targetCalls = [];
  const targetInlineMessages = [];
  const targetInlineFrame = {
    contentWindow: {
      postMessage(msg) { targetInlineMessages.push(msg); },
    },
  };
  const targetDoc = {
    querySelector(sel) {
      return sel === '#mathglass-inline-panel iframe' ? targetInlineFrame : null;
    },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    createTextNode(t) { return { nodeType: 3, textContent: t }; },
  };
  const targetWin = {
    document: targetDoc,
    localStorage: {
      setItem(k, v) { lsMap.set(k, String(v)); },
      getItem(k) { return lsMap.has(k) ? lsMap.get(k) : null; },
    },
    __ensureCalls: 0,
    async __mgEnsureForumOverride() {
      this.__ensureCalls++;
      targetCalls.push({ fn: 'ensureForumOverride' });
      this.__mathglassSetForumOverrideEnabled = on => targetCalls.push({ fn: 'overrideEnabled', value: on });
      return true;
    },
    __mathglassSetForumEngine(eng) { targetCalls.push({ fn: 'engine', value: eng }); },
    __mathglassSetForumBusytexFallback(fb) { targetCalls.push({ fn: 'fallback', value: fb }); },
    __mathglassSetForumOverrideEnabled(on) { targetCalls.push({ fn: 'overrideEnabled', value: on }); },
  };

  const win = {
    document: doc,
    location: { href: 'https://www.mathematica.gr/forum/viewtopic.php?t=123' },
    innerWidth: 1280,
    innerHeight: 800,
    scrollX: 0,
    scrollY: 0,
    __mgBmGetTargetWindow: useTargetShell ? (() => targetWin) : undefined,
    __mathglassInlineRuntime: {
      getURL(rel) { return `https://app.example/${rel}`; },
      storageGet(keys) {
        const out = {};
        for (const k of (Array.isArray(keys) ? keys : [keys])) {
          if (k in hostStore) out[k] = hostStore[k];
        }
        return Promise.resolve(out);
      },
      storageSet(patch) {
        Object.assign(hostStore, patch);
        return Promise.resolve(true);
      },
    },
    getComputedStyle() { return { backgroundColor: 'rgba(0,0,0,0)', color: 'rgb(20,20,20)' }; },
    requestAnimationFrame(cb) { return setTimeout(() => cb(Date.now()), 0); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    setTimeout,
    clearTimeout,
    setInterval() { return 1; },
    clearInterval() {},
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Promise,
    JSON,
    URL,
  };
  if (!useTargetShell) {
    Object.assign(win, {
      localStorage: targetWin.localStorage,
      __mgEnsureForumOverride: targetWin.__mgEnsureForumOverride,
      __mathglassSetForumEngine: targetWin.__mathglassSetForumEngine,
      __mathglassSetForumBusytexFallback: targetWin.__mathglassSetForumBusytexFallback,
      __mathglassSetForumOverrideEnabled: targetWin.__mathglassSetForumOverrideEnabled,
    });
  }
  win.window = win;
  win.top = win;
  win.parent = win;

  const ctx = vm.createContext(win);
  vm.runInContext(fpSrc, ctx);

  const wrapper = findById(docEl, 'latex-editor-floating-panel');
  const iframe = wrapper?.querySelector('iframe');
  const iframeWin = iframe?.contentWindow;

  function emitFromIframe(data) {
    for (const fn of winListeners.get('message') || []) {
      fn({ source: iframeWin, data });
    }
  }

  return {
    win,
    hostStore,
    postedToIframe,
    targetCalls,
    targetInlineMessages,
    targetWin,
    lsMap,
    emitFromIframe,
  };
}

test('Bookmarklet floating panel syncs forum engine, BusyTeX fallback, and override across shellFrame and storage.js', async () => {
  const storageSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'storage.js'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'bridge.js'), 'utf8');
  const shortcutsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'index.js'), 'utf8');
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

  assert.ok(storageSrc.includes("data-floating-panel"));
  assert.ok(storageSrc.includes("latex-panel-sync-forum-override"));
  assert.ok(bridgeSrc.includes("case 'set-forum-override':"));
  assert.ok(shortcutsSrc.includes('forumOverrideEnabled: state.forumOverrideEnabled'));
  assert.ok(serverSrc.includes('win.__mgEnsureForumOverride'));
  assert.ok(serverSrc.includes('window.__mgBmGetTargetWindow'));
  assert.ok(serverSrc.includes("e.code === 'KeyY'"));

  // Case 1: Fresh host localStorage adopts popup engine prefs & routes to persistent shell target window
  const h1 = createFloatingPanelHarness({ initialHostStorage: {}, useTargetShell: true });
  h1.emitFromIframe({
    type: 'latex-panel-ready',
    mathEngine: 'katex',
    busytexFallbackEngine: 'classic',
    forumOverrideEnabled: true,
  });
  await new Promise(r => setTimeout(r, 25));

  assert.equal(h1.hostStore.latex_math_engine, 'katex');
  assert.equal(h1.hostStore.latex_busytex_fallback_engine, 'classic');
  assert.equal(h1.hostStore.latex_forum_override_enabled, true);
  assert.ok(h1.targetCalls.some(c => c.fn === 'engine' && c.value === 'katex'));
  assert.ok(h1.targetCalls.some(c => c.fn === 'fallback' && c.value === 'classic'));
  assert.ok(h1.targetCalls.some(c => c.fn === 'overrideEnabled' && c.value === true));

  // Case 2: Live engine switch + fallback update + dynamic override OFF -> ON triggers __mgEnsureForumOverride on shell window
  delete h1.targetWin.__mathglassSetForumOverrideEnabled;
  h1.targetCalls.length = 0;
  h1.emitFromIframe({ type: 'latex-panel-sync-engine', engine: 'busytex' });
  h1.emitFromIframe({ type: 'latex-panel-sync-busytex-fallback', fallbackEngine: 'cm' });
  h1.emitFromIframe({ type: 'latex-panel-sync-forum-override', enabled: false });
  await new Promise(r => setTimeout(r, 15));
  assert.equal(h1.lsMap.get('mg_forum_override_enabled'), '0');
  assert.equal(h1.targetWin.__ensureCalls, 0);

  h1.emitFromIframe({ type: 'latex-panel-sync-forum-override', enabled: true });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(h1.targetWin.__ensureCalls, 1);
  assert.equal(h1.lsMap.get('mg_forum_override_enabled'), '1');
  assert.ok(h1.targetCalls.some(c => c.fn === 'engine' && c.value === 'busytex'));
  assert.ok(h1.targetCalls.some(c => c.fn === 'fallback' && c.value === 'cm'));
  assert.ok(h1.targetCalls.some(c => c.fn === 'overrideEnabled' && c.value === true));
  assert.ok(h1.targetInlineMessages.some(m => m.action === 'set-math-engine' && m.engine === 'busytex'));

  // Case 3: Existing stored forum prefs on mathematica.gr sync into floating panel iframe on ready
  const h2 = createFloatingPanelHarness({
    initialHostStorage: {
      latex_math_engine: 'classic',
      latex_busytex_fallback_engine: 'latex',
      latex_forum_override_enabled: false,
    },
    useTargetShell: false,
  });
  await new Promise(r => setTimeout(r, 20));
  h2.postedToIframe.length = 0;
  h2.emitFromIframe({
    type: 'latex-panel-ready',
    mathEngine: 'cm',
    busytexFallbackEngine: 'none',
    forumOverrideEnabled: true,
  });
  await new Promise(r => setTimeout(r, 25));
  assert.ok(h2.postedToIframe.some(m => m.action === 'set-math-engine' && m.engine === 'classic'));
  assert.ok(h2.postedToIframe.some(m => m.action === 'set-busytex-fallback' && m.fallbackEngine === 'latex'));
  assert.ok(h2.postedToIframe.some(m => m.action === 'set-forum-override' && m.enabled === false));
});

test('mathematica-latex-override triggers delayed scan when MathJax resolves after live engine switch', async () => {
  const overrideSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  let resolveMj = null;
  const mjStartup = new Promise(r => { resolveMj = r; });

  const span = {
    nodeType: 1,
    tagName: 'SPAN',
    className: 'texintegr',
    textContent: '\\frac{1}{2}',
    innerHTML: '<span class="katex-mathml"><annotation encoding="application/x-tex">\\frac{1}{2}</annotation></span>',
    style: {},
    attrs: new Map([['data-formula', '\\frac{1}{2}']]),
    classes: new Set(['texintegr']),
    childNodes: [],
    children: [],
    parentNode: null,
    isConnected: true,
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; },
    hasAttribute(k) { return this.attrs.has(k); },
    removeAttribute(k) { this.attrs.delete(k); },
    classList: {
      add(c) { span.classes.add(c); },
      remove(c) { span.classes.delete(c); },
      contains(c) { return span.classes.has(c); },
    },
    querySelector(sel) {
      if (sel === 'annotation[encoding="application/x-tex"]') {
        return { textContent: '\\frac{1}{2}' };
      }
      return null;
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    appendChild(n) { this.children.push(n); this.childNodes.push(n); return n; },
  };
  const body = {
    nodeType: 1,
    tagName: 'BODY',
    children: [span],
    childNodes: [span],
    parentElement: null,
    classList: { contains() { return false; } },
    querySelectorAll(sel) {
      return String(sel).includes('texintegr') ? [span] : [];
    },
    querySelector() { return null; },
    appendChild() {},
  };
  span.parentNode = body;
  span.parentElement = body;

  const doc = {
    readyState: 'complete',
    body,
    documentElement: {
      tagName: 'HTML',
      setAttribute() {},
      removeAttribute() {},
      appendChild() {},
      querySelectorAll: body.querySelectorAll,
      querySelector: () => null,
    },
    head: { appendChild() {} },
    getElementById() { return null; },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        style: {},
        attrs: new Map(),
        childNodes: [],
        children: [],
        classList: { add() {}, remove() {}, contains() { return false; } },
        setAttribute(k, v) { this.attrs.set(k, String(v)); },
        getAttribute(k) { return this.attrs.get(k) || null; },
        appendChild(n) { this.children.push(n); this.childNodes.push(n); return n; },
      };
    },
    createTextNode(t) { return { nodeType: 3, nodeValue: t, textContent: t }; },
    createTreeWalker() { return { nextNode() { return null; } }; },
    addEventListener() {},
  };

  let tex2svgCalls = 0;
  const win = {
    document: doc,
    location: { href: 'https://www.mathematica.gr/forum/viewtopic.php?t=55' },
    __mathglassKatex: { renderToString(f) { return `<span class="katex">${f}</span>`; } },
    __mathglassOverrideEngine: 'katex',
    __mathglassOverrideEnabled: true,
    MathJax: {
      startup: { promise: mjStartup },
    },
    getComputedStyle() { return { color: 'rgb(0,0,0)', display: 'block', paddingLeft: '0px', paddingRight: '0px' }; },
    addEventListener() {},
    setTimeout,
    clearTimeout,
  };
  win.window = win;
  vm.runInNewContext(overrideSrc, {
    window: win,
    self: win,
    document: doc,
    URL,
    Object,
    setTimeout,
    clearTimeout,
    console,
  });
  await new Promise(r => setTimeout(r, 15));

  // Switch live to 'latex' BEFORE MathJax finishes startup
  win.__mathglassSetForumEngine('latex');
  assert.equal(tex2svgCalls, 0);

  // Resolve MathJax startup afterwards -> delayed scan must automatically render with latex!
  win.MathJax.tex2svg = formula => {
    tex2svgCalls++;
    return { outerHTML: `<mjx-container jax="SVG">${formula}</mjx-container>` };
  };
  win.MathJax.svgStylesheet = () => ({ id: 'MJX-SVG-styles' });
  resolveMj();
  await new Promise(r => setTimeout(r, 25));

  assert.ok(tex2svgCalls >= 1, 'Expected delayed MathJax scan to run once MathJax.startup.promise resolves');
});

test('Bookmarklet navigation uses bubble-phase click listener, skips interactive/double clicks, and avoids popstate double reload', async () => {
  const srv = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}`;
    const bmRes = await fetch(`${base}/api/bookmarklet.js`);
    assert.equal(bmRes.status, 200);
    const bmCode = await bmRes.text();

    const winListeners = [];
    const docListeners = [];
    const historyCalls = [];
    const appendedScripts = [];
    const lsMap = new Map();
    let lastShellSrcSets = [];

    function makeNode(tag, attrsObj = {}, parent = null) {
      const attrs = new Map(Object.entries(attrsObj));
      const children = [];
      const node = {
        tagName: tag.toUpperCase(),
        id: attrsObj.id || '',
        parentElement: parent,
        parentNode: parent,
        children,
        style: {},
        title: '',
        textContent: '',
        listeners: new Map(),
        _src: '',
        set src(v) {
          this._src = v;
          if (this.id === 'mg-bm-shell-frame') lastShellSrcSets.push(v);
        },
        get src() { return this._src; },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        hasAttribute(k) { return attrs.has(k); },
        contains(target) {
          let cur = target;
          while (cur) {
            if (cur === node) return true;
            cur = cur.parentElement;
          }
          return false;
        },
        closest(sel) {
          const selectors = sel.split(',').map(s => s.trim()).filter(Boolean);
          let cur = node;
          while (cur) {
            for (const s of selectors) {
              if (s.startsWith('#') && cur.id === s.slice(1)) return cur;
              if (cur.tagName && cur.tagName.toLowerCase() === s.toLowerCase()) return cur;
            }
            cur = cur.parentElement;
          }
          return null;
        },
        addEventListener(type, fn, opts) {
          if (!this.listeners.has(type)) this.listeners.set(type, []);
          this.listeners.get(type).push({ fn, opts });
        },
        appendChild(child) {
          child.parentElement = node;
          children.push(child);
          if (child.tagName === 'SCRIPT') {
            appendedScripts.push(child._src || '');
            queueMicrotask(() => child.onload?.());
          }
          return child;
        },
        remove() {},
      };
      return node;
    }

    const body = makeNode('body');
    const head = makeNode('head');
    const docEl = makeNode('html');
    docEl.appendChild(head);
    docEl.appendChild(body);

    const normalLink = makeNode('a', { href: '/forum/viewtopic.php?t=99' }, body);
    const ajaxLink = makeNode('a', { href: '/forum/viewtopic.php?t=100', 'data-ajax': 'mark' }, body);
    const onclickLink = makeNode('a', { href: '/forum/viewtopic.php?t=101', onclick: 'return toggle();' }, body);
    const roleBtnLink = makeNode('a', { href: '/forum/viewtopic.php?t=102', role: 'button' }, body);

    const doc = {
      readyState: 'complete',
      title: 'Mathematica.gr',
      head,
      body,
      documentElement: docEl,
      currentScript: { src: `${base}/api/bookmarklet.js` },
      createElement(tag) { return makeNode(tag); },
      getElementById(id) {
        const find = n => {
          if (n.id === id) return n;
          for (const c of n.children || []) {
            const f = find(c);
            if (f) return f;
          }
          return null;
        };
        return find(docEl);
      },
      addEventListener(type, fn, opts) { docListeners.push({ type, fn, opts }); },
    };

    const win = {
      document: doc,
      location: new URL('https://www.mathematica.gr/forum/viewforum.php?f=5'),
      localStorage: {
        getItem: k => (lsMap.has(k) ? lsMap.get(k) : null),
        setItem: (k, v) => lsMap.set(k, String(v)),
        removeItem: k => lsMap.delete(k),
      },
      history: {
        state: null,
        pushState(st, title, url) {
          this.state = st;
          historyCalls.push({ kind: 'push', st, url });
        },
        replaceState(st, title, url) {
          this.state = st;
          historyCalls.push({ kind: 'replace', st, url });
        },
      },
      getSelection: () => ({ isCollapsed: true, toString: () => '' }),
      getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
      addEventListener(type, fn, opts) { winListeners.push({ type, fn, opts }); },
      setTimeout,
      clearTimeout,
      URL,
      Object,
      Array,
      Promise,
      JSON,
      Date,
      Math,
      Number,
      String,
      Boolean,
    };
    win.window = win;
    win.top = win;
    win.parent = win;

    vm.runInNewContext(bmCode, win);
    await new Promise(r => setTimeout(r, 15));

    // Click handler must be registered in bubble phase on win (never capture on document)
    const winClick = winListeners.find(l => l.type === 'click');
    assert.ok(winClick, 'Expected window click listener');
    assert.equal(Boolean(winClick.opts), false, 'Shell navigation click listener must run in bubble phase');
    assert.equal(docListeners.some(l => l.type === 'click'), false, 'Must not attach capture click listener on document');

    const dispatchWinClick = (target, extra = {}) => {
      const ev = {
        target,
        button: 0,
        detail: 1,
        defaultPrevented: false,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...extra,
      };
      winClick.fn(ev);
      return ev;
    };

    // Interactive/JS-driven links and double-clicks/prevented clicks must NOT be hijacked
    for (const el of [ajaxLink, onclickLink, roleBtnLink]) {
      const ev = dispatchWinClick(el);
      assert.equal(ev.defaultPrevented, false);
    }
    assert.equal(lastShellSrcSets.length, 0);
    assert.equal(dispatchWinClick(normalLink, { detail: 2 }).defaultPrevented, false);
    assert.equal(dispatchWinClick(normalLink, { defaultPrevented: true }).defaultPrevented, true);
    assert.equal(lastShellSrcSets.length, 0);

    // Normal single click opens persistent shell once; immediate duplicate click prevents default without reloading shell
    const ev1 = dispatchWinClick(normalLink);
    assert.equal(ev1.defaultPrevented, true);
    assert.equal(lastShellSrcSets.length, 1);
    assert.equal(lastShellSrcSets[0], 'https://www.mathematica.gr/forum/viewtopic.php?t=99');

    const evDup = dispatchWinClick(normalLink);
    assert.equal(evDup.defaultPrevented, true);
    assert.equal(lastShellSrcSets.length, 1, 'Duplicate rapid click to same URL must not reload shellFrame twice');

    // Shell load updates lastShellLoadedHref -> popstate to same URL must NOT reload shellFrame
    const shellEl = doc.getElementById('mg-bm-shell-frame');
    shellEl.contentDocument = { documentElement: makeNode('html'), head: makeNode('head'), body: makeNode('body'), title: 'Topic 99' };
    shellEl.contentWindow = {
      location: { href: 'https://www.mathematica.gr/forum/viewtopic.php?t=99' },
      document: shellEl.contentDocument,
      localStorage: win.localStorage,
      addEventListener() {},
      getSelection: win.getSelection,
    };
    shellEl.contentWindow.window = shellEl.contentWindow;
    shellEl.contentWindow.top = win;
    shellEl.contentWindow.parent = win;
    for (const l of shellEl.listeners.get('load') || []) l.fn();

    const popHandler = winListeners.find(l => l.type === 'popstate')?.fn;
    assert.ok(popHandler);
    popHandler({ state: { mgShell: 'https://www.mathematica.gr/forum/viewtopic.php?t=99' } });
    assert.equal(lastShellSrcSets.length, 1, 'popstate for already-loaded shell URL must not double-reload iframe');

    // Launcher corner pill ignores double-click (detail > 1) and throttles rapid clicks (<220ms)
    const pill = doc.getElementById('mg-bm-launcher');
    assert.ok(pill);
    appendedScripts.length = 0;
    const pillClicks = pill.listeners.get('click') || [];
    assert.ok(pillClicks.length > 0);
    pillClicks[0].fn({ detail: 2, preventDefault() {}, stopPropagation() {} });
    assert.equal(appendedScripts.length, 0);
    pillClicks[0].fn({ detail: 1, preventDefault() {}, stopPropagation() {} });
    pillClicks[0].fn({ detail: 1, preventDefault() {}, stopPropagation() {} });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(appendedScripts.filter(s => s.endsWith('js/content/floating-panel.js')).length, 1);
  } finally {
    await new Promise(resolve => srv.close(resolve));
  }
});

test('Bookmarklet floating & inline hosts relay latex-music-sync, issue music-handoff on close, and keep formula clicks non-aggressive', () => {
  const h = createFloatingPanelHarness({ useTargetShell: true });
  const syncMsg = { type: 'latex-music-sync', kind: 'state', senderId: 'fp-1', msgId: 'fp-1:1', state: { enabled: true, isPlaying: true } };
  h.emitFromIframe(syncMsg);
  assert.deepEqual(h.targetInlineMessages.at(-1), syncMsg, 'Floating panel host must relay latex-music-sync to inline iframe');

  // Calling floating-panel.js again toggles close and posts music-handoff before teardown
  const fpSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  h.postedToIframe.length = 0;
  vm.runInContext(fpSrc, vm.createContext(h.win));
  assert.ok(
    h.postedToIframe.some(m => m.type === 'latex-panel-action' && m.action === 'music-handoff'),
    'Toggle-closing floating panel must issue music-handoff before teardown'
  );

  const inlineSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-inline.js'), 'utf8');
  assert.ok(inlineSrc.includes("if (d.type === 'latex-music-sync')"));
  assert.ok(inlineSrc.includes('forwardToFloatingPanel(d)'));
  assert.ok(inlineSrc.includes("window.addEventListener('pagehide'"));
  assert.ok(inlineSrc.includes("action: 'music-handoff'"));

  const overrideSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  assert.ok(overrideSrc.includes("e.detail > 1"), 'Override formula click handler must ignore double/triple clicks');
  assert.ok(overrideSrc.includes("a[href], button, input, select, textarea, label, [role=\"button\"]"), 'Override click must skip interactive links/buttons');
});


