import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const BLOCKER_PATH = path.join(ROOT, 'js', 'content', 'mathematica-katex-blocker.js');
const OVERRIDE_PATH = path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js');

function makeNode(tagName, attrs = {}) {
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id: attrs.id || '',
    className: attrs.className || '',
    nodeValue: null,
    parentNode: null,
    childNodes: [],
    get children() {
      return this.childNodes.filter(n => n.nodeType === 1);
    },
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    },
    attributes: new Map(),
    style: {
      color: '',
      removeProperty(k) {
        if (k === 'color') this.color = '';
      },
    },
    classList: {
      add(...cls) {
        const s = new Set((node.className || '').split(/\s+/).filter(Boolean));
        cls.forEach(c => s.add(c));
        node.className = Array.from(s).join(' ');
      },
      remove(...cls) {
        const rem = new Set(cls);
        node.className = (node.className || '').split(/\s+/).filter(c => c && !rem.has(c)).join(' ');
      },
      contains(c) {
        return (node.className || '').split(/\s+/).includes(c);
      },
    },
    setAttribute(k, v) {
      const val = String(v);
      this.attributes.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
    },
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    },
    hasAttribute(k) {
      return this.attributes.has(k);
    },
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
    },
    _innerHtml: '',
    set innerHTML(v) {
      this._innerHtml = String(v ?? '');
      this.childNodes = [];
    },
    get innerHTML() {
      return this._innerHtml;
    },
    appendChild(ch) {
      if (ch.parentNode) ch.parentNode.removeChild(ch);
      ch.parentNode = this;
      this.childNodes.push(ch);
      return ch;
    },
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.childNodes.splice(idx, 0, newNode);
      return newNode;
    },
    removeChild(ch) {
      const idx = this.childNodes.indexOf(ch);
      if (idx !== -1) this.childNodes.splice(idx, 1);
      ch.parentNode = null;
      return ch;
    },
    remove() {
      this.parentNode?.removeChild(this);
    },
    set textContent(v) {
      this._innerHtml = '';
      this.childNodes = [];
      if (v) {
        this.appendChild(makeText(String(v)));
      }
    },
    get textContent() {
      return this.childNodes.map(c => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join('');
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    contains(target) {
      if (!target) return false;
      if (target === this) return true;
      for (const ch of this.childNodes) {
        if (ch === target) return true;
        if (ch.nodeType === 1 && typeof ch.contains === 'function' && ch.contains(target)) return true;
      }
      return false;
    },
    querySelectorAll(sel) {
      const out = [];
      const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
      const matchOne = (el, s) => {
        if (s === 'link[href*="katex"]') {
          return el.tagName === 'LINK' && (el.getAttribute('href') || '').toLowerCase().includes('katex');
        }
        if (s === 'script[src*="katex"]') {
          return el.tagName === 'SCRIPT' && (el.getAttribute('src') || '').toLowerCase().includes('katex');
        }
        let rem = s;
        const tagMatch = rem.match(/^[A-Za-z][A-Za-z0-9-]*/);
        if (tagMatch) {
          if (el.tagName !== tagMatch[0].toUpperCase()) return false;
          rem = rem.slice(tagMatch[0].length);
        }
        const classRe = /\.([A-Za-z0-9_-]+)/g;
        let cm;
        while ((cm = classRe.exec(rem)) !== null) {
          if (!el.classList.contains(cm[1])) return false;
        }
        const attrRe = /\[([A-Za-z0-9_-]+)(?:="([^"]*)")?\]/g;
        let am;
        while ((am = attrRe.exec(rem)) !== null) {
          if (am[2] !== undefined) {
            if (el.getAttribute(am[1]) !== am[2]) return false;
          } else if (!el.hasAttribute(am[1])) {
            return false;
          }
        }
        return rem.length > 0 || Boolean(tagMatch);
      };
      const walk = el => {
        for (const ch of el.children) {
          if (parts.some(s => matchOne(ch, s))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
  };
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'className') node.className = v;
    else if (k === 'id') node.setAttribute('id', v);
    else node.setAttribute(k, v);
  }
  return node;
}

function makeText(value) {
  return {
    nodeType: 3,
    nodeValue: String(value),
    textContent: String(value),
    parentNode: null,
  };
}

test('BusyTeX pre-rendered toolbar sprite atlas covers UI symbols, renders mask markup, and falls back cleanly for colors/TikZ', async () => {
  const atlasJsonPath = path.join(ROOT, 'lib', 'busytex', 'toolbar-atlas.json');
  const atlasPngPath = path.join(ROOT, 'lib', 'busytex', 'toolbar-atlas.png');
  assert.ok(fs.existsSync(atlasJsonPath), 'toolbar-atlas.json must exist');
  assert.ok(fs.existsSync(atlasPngPath), 'toolbar-atlas.png must exist');
  assert.ok(fs.statSync(atlasPngPath).size > 10000, 'toolbar-atlas.png must be non-empty');

  const manifest = JSON.parse(fs.readFileSync(atlasJsonPath, 'utf8'));
  assert.ok(manifest.width > 0 && manifest.height > 0 && manifest.pxPerEm === 40);
  const glyphKeys = Object.keys(manifest.glyphs || {});
  assert.ok(glyphKeys.length >= 450, `expected >= 450 pre-rendered glyphs, got ${glyphKeys.length}`);

  const { setBusyTexToolbarAtlasForTest, renderBusyTexAtlasMarkup, getBusyTexToolbarGlyph } = await import('../js/core/busytex-toolbar-atlas.js');
  const { renderToString, ENGINE_BUSYTEX, resolveItemForEngine } = await import('../js/core/math-engine.js');
  const { LATEX_AC_ITEMS } = await import('../js/popup/editor/autocomplete-data.js');

  const dataCtx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'data', 'basic-math.js'), 'utf8'), dataCtx);
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'data', 'advanced-math.js'), 'utf8'), dataCtx);
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'data', 'stem-science.js'), 'utf8'), dataCtx);
  const datasets = [
    dataCtx.window.TOOLBARS_BASIC_MATH,
    dataCtx.window.TOOLBARS_ADVANCED_MATH,
    dataCtx.window.TOOLBARS_STEM_SCIENCE,
  ];

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const rootProps = {};
  globalThis.document = {
    documentElement: {
      style: {
        setProperty(k, v) { rootProps[k] = v; },
      },
    },
  };
  globalThis.window = {
    MathJax: {
      tex2svg(tex) {
        return {
          setAttribute() {},
          querySelector() { return null; },
          get outerHTML() { return `<mjx-container jax="SVG">${tex}</mjx-container>`; },
        };
      },
    },
  };

  try {
    setBusyTexToolbarAtlasForTest(manifest, 'lib/busytex/toolbar-atlas.png');
    assert.ok(rootProps['--mg-bt-atlas-url']?.includes('toolbar-atlas.png'));
    assert.ok(rootProps['--mg-bt-atlas-w']?.endsWith('em'));
    assert.ok(rootProps['--mg-bt-atlas-h']?.endsWith('em'));

    const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    const matrixRe = /class="matrix-preview"\s+data-tex="([^"]+)"/g;
    const missing = [];
    for (const rows of datasets) {
      for (const row of rows) {
        for (const grp of row.groups) {
          for (const item of grp.items) {
            if (item.diagram || /\\textcolor|\\color|\\begin\{tikzpicture\}/i.test(item.render || item.tex || '')) continue;
            const resolved = resolveItemForEngine(item, ENGINE_BUSYTEX);
            const tex = resolved.render || item.render || resolved.tex || item.tex;
            if (!getBusyTexToolbarGlyph(tex, item.render || item.tex)) missing.push(tex);
          }
        }
      }
    }
    for (const entry of LATEX_AC_ITEMS) {
      const tex = entry.render || entry.tex || '';
      if (!tex || /\\textcolor|\\color|\\begin\{tikzpicture\}/i.test(tex)) continue;
      if (!getBusyTexToolbarGlyph(tex)) missing.push(tex);
    }
    let m;
    while ((m = matrixRe.exec(popupHtml)) !== null) {
      const decoded = m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
      if (!getBusyTexToolbarGlyph(decoded)) missing.push(decoded);
    }
    assert.deepEqual(missing, [], `expected 100% non-TikZ/non-color symbol coverage, missing: ${missing.join(', ')}`);

    const symMarkup = renderToString('\\int_a^b', { engine: ENGINE_BUSYTEX, symbolAtlas: true, displayMode: false });
    assert.ok(symMarkup.includes('class="mg-bt-atlas-sym"'));
    assert.ok(symMarkup.includes('--mg-bt-pos:-'));

    // Swatch colors and main editor preview (symbolAtlas false) fall back cleanly to SVG
    const colorMarkup = renderToString('{\\color{red}A}', { engine: ENGINE_BUSYTEX, symbolAtlas: true, displayMode: false });
    assert.ok(colorMarkup.includes('<mjx-container'));
    assert.equal(renderBusyTexAtlasMarkup('{\\color{red}A}'), null);

    for (const rows of datasets) {
      for (const row of rows) {
        const colGrp = row.groups.find(g => g.id === 'colors');
        if (!colGrp) continue;
        for (const item of colGrp.items) {
          assert.ok(item.before.startsWith('{\\color{'), `expected {\\color{...}, got ${item.before}`);
          assert.ok(item.render.startsWith('{\\color{'), `expected {\\color{...}, got ${item.render}`);
          assert.equal(item.before.includes('\\textcolor'), false);
          assert.equal(item.render.includes('\\textcolor'), false);
        }
      }
    }
    assert.ok(LATEX_AC_ITEMS.some(entry => entry.cmd === '\\color' && entry.ins === '{\\color{}}'));
    assert.equal(LATEX_AC_ITEMS.some(entry => entry.cmd === '\\textcolor'), false);

    const previewMarkup = renderToString('\\int_a^b', { engine: ENGINE_BUSYTEX, displayMode: false });
    assert.ok(previewMarkup.includes('<mjx-container'));
  } finally {
    setBusyTexToolbarAtlasForTest(null);
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }

  // Sync check across desktop & mobile bundles
  assert.ok(fs.existsSync(path.join(ROOT, 'desktop', '.bundle', 'web', 'lib', 'busytex', 'toolbar-atlas.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'desktop', '.bundle', 'web', 'lib', 'busytex', 'toolbar-atlas.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'mobile', 'www', 'lib', 'busytex', 'toolbar-atlas.json')));
  assert.ok(fs.existsSync(path.join(ROOT, 'mobile', 'www', 'lib', 'busytex', 'toolbar-atlas.png')));
});

test('Forum override toggle disables KaTeX blocker, prevents initial override, and restores original DOM on live toggle', () => {
  const blockerCode = fs.readFileSync(BLOCKER_PATH, 'utf8');
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');

  // 1) Blocker skips completely when localStorage mg_forum_override_enabled === '0'
  const lsStore = new Map([['mg_forum_override_enabled', '0']]);
  const offBlockerWin = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=100'),
    localStorage: {
      getItem: k => lsStore.get(k) ?? null,
      setItem: (k, v) => lsStore.set(k, String(v)),
    },
  };
  const offBlockerSandbox = { window: offBlockerWin, document: { querySelectorAll: () => [] }, URL, MutationObserver: undefined };
  offBlockerWin.window = offBlockerWin;
  vm.runInNewContext(blockerCode, offBlockerSandbox);
  assert.equal(offBlockerWin.__mathglassKatexBlockerInstalled, undefined);
  assert.equal(offBlockerWin.katex, undefined);

  // 2) Override script does not modify DOM when stored latex_forum_override_enabled === false
  const htmlOff = makeNode('html');
  const headOff = makeNode('head');
  const bodyOff = makeNode('body');
  const contentOff = makeNode('div', { className: 'content' });
  const texElOff = makeNode('span', { className: 'texintegr-katex', 'data-formula': 'x^2', 'data-display': 'false' });
  const rawTextOff = makeText('f(x) = x^2');
  texElOff.appendChild(rawTextOff);
  contentOff.appendChild(texElOff);
  const inlineTextOff = makeText('Δες $a+b$.');
  contentOff.appendChild(inlineTextOff);
  bodyOff.appendChild(contentOff);
  htmlOff.appendChild(headOff);
  htmlOff.appendChild(bodyOff);

  let offStorageCb = null;
  const lsOff = new Map();
  const winOff = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=200'),
    localStorage: {
      getItem: k => lsOff.get(k) ?? null,
      setItem: (k, v) => lsOff.set(k, String(v)),
    },
    MathJax: {
      svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
      tex2svg(_tex, opts) {
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        mjx.appendChild(makeNode('svg'));
        return mjx;
      },
    },
  };
  const docOff = {
    readyState: 'complete',
    documentElement: htmlOff,
    head: headOff,
    body: bodyOff,
    getElementById: () => null,
    createElement: tag => makeNode(tag),
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => htmlOff.querySelectorAll(sel),
  };
  winOff.window = winOff;
  vm.runInNewContext(overrideCode, {
    window: winOff,
    self: winOff,
    document: docOff,
    URL,
    Object,
    setTimeout,
    clearTimeout,
    console,
    chrome: {
      storage: {
        local: {
          get(_keys, cb) { cb?.({ latex_math_engine: 'classic', latex_forum_override_enabled: false }); },
        },
        onChanged: {
          addListener(fn) { offStorageCb = fn; },
        },
      },
    },
  });

  assert.equal(winOff.__mathglassOverrideHelpers.getForumOverrideEnabled(), false);
  assert.equal(htmlOff.getAttribute('data-mg-forum-override'), 'off');
  assert.equal(lsOff.get('mg_forum_override_enabled'), '0');
  assert.equal(texElOff.getAttribute('data-mg-rendered'), null);
  assert.equal(texElOff.childNodes[0], rawTextOff);
  assert.equal(contentOff.childNodes[1], inlineTextOff);

  // Turning ON live via storage.onChanged renders the page
  offStorageCb({ latex_forum_override_enabled: { newValue: true } }, 'local');
  assert.equal(winOff.__mathglassOverrideHelpers.getForumOverrideEnabled(), true);
  assert.equal(htmlOff.getAttribute('data-mg-forum-override'), null);
  assert.equal(lsOff.get('mg_forum_override_enabled'), '1');
  assert.equal(texElOff.getAttribute('data-mg-rendered'), '1');
  assert.ok(texElOff.querySelector('mjx-container[jax="SVG"]'));
  assert.ok(contentOff.children.some(c => c.getAttribute('data-mg-formula') === 'a+b'));

  // 3) Live toggling OFF -> restores original .texintegr-katex, latexrender <img>, and text node delimiters -> ON re-renders
  const htmlLive = makeNode('html');
  const headLive = makeNode('head');
  const bodyLive = makeNode('body');
  const contentLive = makeNode('div', { className: 'content' });
  const texElLive = makeNode('span', { className: 'texintegr-katex', 'data-formula': '\\frac{1}{2}', 'data-display': 'false' });
  const origKatexNode = makeNode('span', { className: 'katex' });
  texElLive.appendChild(origKatexNode);
  const legacyImgLive = makeNode('img', {
    src: '/forum/ext/geomar/texintegr/latexrender/pictures/abc.png',
    title: 'x^2+1',
    alt: 'x^2+1',
  });
  const textLive = makeText('Θεώρημα $a+b=c$ τέλος.');
  contentLive.appendChild(texElLive);
  contentLive.appendChild(legacyImgLive);
  contentLive.appendChild(textLive);
  bodyLive.appendChild(contentLive);
  htmlLive.appendChild(headLive);
  htmlLive.appendChild(bodyLive);

  const lsLive = new Map();
  const winLive = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=300'),
    localStorage: {
      getItem: k => lsLive.get(k) ?? null,
      setItem: (k, v) => lsLive.set(k, String(v)),
    },
    MathJax: {
      svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
      tex2svg(_tex, opts) {
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        mjx.appendChild(makeNode('svg'));
        return mjx;
      },
    },
  };
  const docLive = {
    readyState: 'complete',
    documentElement: htmlLive,
    head: headLive,
    body: bodyLive,
    getElementById: () => null,
    createElement: tag => makeNode(tag),
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => htmlLive.querySelectorAll(sel),
  };
  winLive.window = winLive;
  vm.runInNewContext(overrideCode, {
    window: winLive,
    self: winLive,
    document: docLive,
    URL,
    Object,
    setTimeout,
    clearTimeout,
    console,
    chrome: {
      storage: {
        local: {
          get(_keys, cb) { cb?.({ latex_math_engine: 'classic', latex_forum_override_enabled: true }); },
        },
        onChanged: { addListener() {} },
      },
    },
  });

  assert.equal(texElLive.getAttribute('data-mg-rendered'), '1');
  assert.equal(contentLive.children.some(c => c.tagName === 'IMG'), false);
  assert.ok(contentLive.children.some(c => c.getAttribute('data-mg-formula') === 'a+b=c'));

  // Toggle OFF -> everything restored
  winLive.__mathglassSetForumOverrideEnabled(false);
  assert.equal(htmlLive.getAttribute('data-mg-forum-override'), 'off');
  assert.equal(lsLive.get('mg_forum_override_enabled'), '0');
  assert.equal(texElLive.getAttribute('data-mg-rendered'), null);
  assert.equal(texElLive.classList.contains('mg-math-override'), false);
  assert.equal(texElLive.childNodes[0], origKatexNode);
  assert.equal(contentLive.childNodes[1], legacyImgLive);
  assert.equal(contentLive.childNodes[2], textLive);
  assert.equal(textLive.nodeValue, 'Θεώρημα $a+b=c$ τέλος.');

  // Toggle ON -> re-overrides cleanly
  winLive.__mathglassSetForumOverrideEnabled(true);
  assert.equal(htmlLive.getAttribute('data-mg-forum-override'), null);
  assert.equal(lsLive.get('mg_forum_override_enabled'), '1');
  assert.equal(texElLive.getAttribute('data-mg-rendered'), '1');
  assert.equal(contentLive.children.some(c => c.tagName === 'IMG'), false);
  assert.ok(contentLive.children.some(c => c.getAttribute('data-mg-formula') === 'a+b=c'));

  // 4) Cross-platform & UI wiring checks
  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.ok(popupHtml.includes('id="forum-override-toggle"'));
  const controlsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'controls.js'), 'utf8');
  assert.ok(controlsSrc.includes('KEYS.forumOverrideEnabled'));
  assert.ok(controlsSrc.includes('__mathglassOnSharedForumOverrideChanged'));
  const forumWindowSrc = [
    fs.readFileSync(path.join(ROOT, 'desktop', 'forum-window.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'desktop', 'forum-injector.js'), 'utf8'),
  ].join('\n');
  assert.ok(forumWindowSrc.includes('isForumOverrideEnabled'));
  assert.ok(forumWindowSrc.includes('__mathglassSetForumOverrideEnabled'));
  const mainActivitySrc = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivitySrc.includes('readInlineForumOverridePref'));
  assert.ok(mainActivitySrc.includes('__mathglassSetForumOverrideEnabled'));
});

test('BusyTeX incomplete-TeX detection catches unbalanced Backspace intermediate states cleanly', async () => {
  const { hasUnbalancedOrIncompleteTex, canKeepStaleBusyTexPreview } = await import('../js/core/busytex/index.js');

  assert.equal(hasUnbalancedOrIncompleteTex('\\frac{1}{2}'), false);
  assert.equal(hasUnbalancedOrIncompleteTex('a + b \\\\'), false);
  assert.equal(hasUnbalancedOrIncompleteTex('\\frac{1}{2} + \\'), true);
  assert.equal(hasUnbalancedOrIncompleteTex('\\frac{1}{'), true);
  assert.equal(hasUnbalancedOrIncompleteTex('\\frac{1}}'), true);
  assert.equal(hasUnbalancedOrIncompleteTex('\\begin{aligned}x=1\\end{aligned}'), false);
  assert.equal(hasUnbalancedOrIncompleteTex('\\begin{aligned}x=1'), true);
  assert.equal(hasUnbalancedOrIncompleteTex('\\begin{aligned}x=1\\end{cases}'), true);

  assert.equal(canKeepStaleBusyTexPreview('\\frac{x^2+1}{x-1}', '\\frac{x^2+1}{x-}'), true);
  assert.equal(canKeepStaleBusyTexPreview('x+y', 'completely different long formula \\int_0^1 e^t dt'), false);
});

test('Forum override honors BusyTeX fallback preference (none vs engine) and live-updates via storage & bridge', () => {
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');

  const runForumHarness = (initialFallback) => {
    const html = makeNode('html');
    const head = makeNode('head');
    const body = makeNode('body');
    const content = makeNode('div', { className: 'content' });
    const texEl = makeNode('span', { className: 'texintegr-katex', 'data-formula': '\\frac{1}{2}', 'data-display': 'false' });
    texEl.appendChild(makeText('\\frac{1}{2}'));
    content.appendChild(texEl);
    body.appendChild(content);
    html.appendChild(head);
    html.appendChild(body);

    let storageCb = null;
    const win = {
      location: new URL('https://www.mathematica.gr/forum/viewtopic.php?p=12345'),
      localStorage: {
        _m: new Map(),
        getItem(k) { return this._m.get(k) ?? null; },
        setItem(k, v) { this._m.set(k, String(v)); },
      },
      MathJax: {
        svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
        tex2svg(tex, opts) {
          const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
          mjx.appendChild(makeNode('svg'));
          mjx.setAttribute('data-test-mjx', tex);
          return mjx;
        },
      },
      katex: {
        renderToString(tex) {
          return `<span class="katex">${tex}</span>`;
        },
      },
    };
    win.window = win;
    const doc = {
      readyState: 'complete',
      documentElement: html,
      head,
      body,
      getElementById: id => head.children.find(c => c.id === id) || null,
      createElement: tag => makeNode(tag),
      createTextNode: txt => makeText(txt),
      querySelectorAll: sel => html.querySelectorAll(sel),
    };

    vm.runInNewContext(overrideCode, {
      window: win,
      self: win,
      document: doc,
      URL,
      Object,
      setTimeout,
      clearTimeout,
      console,
      chrome: {
        runtime: { getURL: p => `chrome-extension://test/${p}` },
        storage: {
          local: {
            get(_keys, cb) {
              cb?.({
                latex_math_engine: 'busytex',
                latex_busytex_fallback_engine: initialFallback,
                latex_forum_override_enabled: true,
              });
            },
          },
          onChanged: {
            addListener(fn) { storageCb = fn; },
          },
        },
      },
    });

    return { win, texEl, triggerStorageChange: changes => storageCb?.(changes, 'local') };
  };

  // 1) Initial 'none' shows neutral BusyTeX… pill without forcing Classic/MathJax/KaTeX glyphs
  const noneRun = runForumHarness('none');
  assert.equal(noneRun.texEl.getAttribute('data-mg-engine'), 'busytex');
  assert.equal(noneRun.texEl.getAttribute('data-mg-busytex-pending'), '1');
  assert.equal(noneRun.texEl.getAttribute('data-mg-busytex-fb'), null);
  assert.equal(noneRun.texEl.querySelector('mjx-container[jax="SVG"]'), null);
  assert.equal(noneRun.texEl.childNodes[0]?.className, 'mg-busytex-pending-pill');
  assert.equal(noneRun.texEl.childNodes[0]?.textContent, 'BusyTeX…');

  // 2) Live storage switch to 'classic' immediately replaces pending pill with Classic MathJax fallback
  noneRun.triggerStorageChange({ latex_busytex_fallback_engine: { newValue: 'classic' } });
  assert.equal(noneRun.texEl.getAttribute('data-mg-busytex-fb'), 'classic');
  assert.ok(noneRun.texEl.querySelector('mjx-container[jax="SVG"]'));

  // 3) Live global bridge back to 'none' removes fallback glyphs cleanly
  noneRun.win.__mathglassSetForumBusytexFallback('none');
  assert.equal(noneRun.texEl.getAttribute('data-mg-busytex-fb'), null);
  assert.equal(noneRun.texEl.querySelector('mjx-container[jax="SVG"]'), null);
  assert.equal(noneRun.texEl.childNodes[0]?.textContent, 'BusyTeX…');
});

test('disabling forum override from BusyTeX preserves visible unrendered formulas even when texintegr-katex started empty', () => {
  const blockerCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-katex-blocker.js'), 'utf8');
  const overrideCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');

  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const post = makeNode('div', { className: 'content' });

  // Realistic mathematica.gr .texintegr-katex after katex-blocker: empty childNodes
  const inlineTex = makeNode('span', { className: 'texintegr-katex', 'data-formula': 'x^2 + 1', 'data-display': 'false' });
  const displayTex = makeNode('span', { className: 'texintegr-katex', 'data-formula': '\\int_0^1 t\\,dt', 'data-display': 'true' });
  const rawText = makeText('Έστω $a+b=c$ εδώ.');
  post.appendChild(inlineTex);
  post.appendChild(displayTex);
  post.appendChild(rawText);
  body.appendChild(post);
  html.appendChild(head);
  html.appendChild(body);

  let storageCb = null;
  const win = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=777'),
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      store: { mg_forum_override_enabled: '1' },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
      setItem(k, v) { this.store[k] = String(v); },
    },
    MathJax: {
      svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
      tex2svg(tex, opts) {
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        mjx.appendChild(makeNode('svg'));
        mjx.setAttribute('data-test-mjx', tex);
        return mjx;
      },
    },
  };
  win.window = win;

  const doc = {
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    getElementById: id => head.children.find(c => c.id === id) || null,
    createElement: tag => {
      const el = makeNode(tag);
      el.addEventListener = () => {};
      el.removeEventListener = () => {};
      return el;
    },
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => html.querySelectorAll(sel),
  };

  const sandbox = {
    window: win,
    self: win,
    document: doc,
    URL,
    Object,
    setTimeout,
    clearTimeout,
    console,
    chrome: {
      runtime: { getURL: p => `chrome-extension://test/${p}` },
      storage: {
        local: {
          get(_keys, cb) {
            cb?.({
              latex_math_engine: 'busytex',
              latex_busytex_fallback_engine: 'none',
              latex_forum_override_enabled: true,
            });
          },
        },
        onChanged: {
          addListener(fn) { storageCb = fn; },
        },
      },
    },
  };

  vm.runInNewContext(blockerCode, sandbox);
  vm.runInNewContext(overrideCode, sandbox);

  // Initially rendered via BusyTeX
  assert.equal(inlineTex.getAttribute('data-mg-engine'), 'busytex');
  assert.equal(displayTex.getAttribute('data-mg-engine'), 'busytex');
  assert.ok(post.children.some(c => c.getAttribute?.('data-mg-formula') === 'a+b=c'));

  // Disable forum override while on BusyTeX -> expressions must remain visible in plain unrendered form
  storageCb({ latex_forum_override_enabled: { newValue: false } }, 'local');
  assert.equal(win.__mathglassOverrideHelpers.getForumOverrideEnabled(), false);
  assert.equal(inlineTex.getAttribute('data-mg-rendered'), null);
  assert.equal(inlineTex.textContent, '$x^2 + 1$');
  assert.equal(displayTex.textContent, '$$\\int_0^1 t\\,dt$$');
  assert.equal(post.childNodes.some(c => c.nodeType === 3 && c.nodeValue === 'Έστω $a+b=c$ εδώ.'), true);

  // Switching engine while forum override is OFF keeps expressions visible unrendered
  storageCb({ latex_math_engine: { newValue: 'classic' } }, 'local');
  assert.equal(inlineTex.textContent, '$x^2 + 1$');
  assert.equal(displayTex.textContent, '$$\\int_0^1 t\\,dt$$');

  // Re-enabling forum override re-renders expressions cleanly with active engine
  storageCb({ latex_forum_override_enabled: { newValue: true } }, 'local');
  assert.equal(inlineTex.getAttribute('data-mg-rendered'), '1');
  assert.equal(inlineTex.getAttribute('data-mg-engine'), 'classic');
  assert.ok(inlineTex.querySelector('mjx-container[jax="SVG"]'));
  assert.ok(displayTex.querySelector('mjx-container[jax="SVG"]'));
  assert.ok(post.children.some(c => c.getAttribute?.('data-mg-formula') === 'a+b=c' && c.getAttribute?.('data-mg-engine') === 'classic'));
});

test('disabling forum override from BusyTeX restores native KaTeX rendering (not raw $...$) when KaTeX is available', () => {
  const blockerCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-katex-blocker.js'), 'utf8');
  const overrideCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  const katexCode = fs.readFileSync(path.join(ROOT, 'lib', 'katex', 'katex.min.js'), 'utf8');

  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const post = makeNode('div', { className: 'content' });

  const inlineTex = makeNode('span', { className: 'texintegr-katex', 'data-formula': 'x^2 + 1', 'data-display': 'false' });
  const arrowTex = makeNode('span', { className: 'texintegr-katex', 'data-formula': String.raw`\xRightarrow{(1)} 0 \leq f(x^4 + f(x)) = 16x^{16}\Rightarrow`, 'data-display': 'true' });
  inlineTex.style.color = 'red';
  post.appendChild(inlineTex);
  post.appendChild(arrowTex);
  body.appendChild(post);
  html.appendChild(head);
  html.appendChild(body);

  let storageCb = null;
  const win = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?t=888'),
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      store: { mg_forum_override_enabled: '1' },
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null; },
      setItem(k, v) { this.store[k] = String(v); },
    },
    MathJax: {
      svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
      tex2svg(tex, opts) {
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        mjx.appendChild(makeNode('svg'));
        mjx.setAttribute('data-test-mjx', tex);
        return mjx;
      },
    },
  };
  win.window = win;

  const doc = {
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    getElementById: id => head.children.find(c => c.id === id) || null,
    createElement: tag => {
      const el = makeNode(tag);
      el.addEventListener = () => {};
      el.removeEventListener = () => {};
      return el;
    },
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => html.querySelectorAll(sel),
  };

  const sandbox = {
    window: win,
    self: win,
    document: doc,
    URL,
    Object,
    setTimeout,
    clearTimeout,
    console,
    chrome: {
      runtime: { getURL: p => `chrome-extension://test/${p}` },
      storage: {
        local: {
          get(_keys, cb) {
            cb?.({
              latex_math_engine: 'busytex',
              latex_busytex_fallback_engine: 'none',
              latex_forum_override_enabled: true,
            });
          },
        },
        onChanged: {
          addListener(fn) { storageCb = fn; },
        },
      },
    },
  };

  // Load blocker first (blocks forum window.katex), then load real bundled katex into isolated global / __mathglassKatex, then override
  vm.runInNewContext(blockerCode, sandbox);
  const katexExports = {};
  vm.runInNewContext(`const exports = katexExports; const module = { exports };\n${katexCode}\nwindow.__mathglassKatex = module.exports?.renderToString ? module.exports : katex;`, {
    ...sandbox,
    katexExports,
  });
  vm.runInNewContext(overrideCode, sandbox);

  assert.equal(inlineTex.getAttribute('data-mg-engine'), 'busytex');
  assert.equal(arrowTex.getAttribute('data-mg-engine'), 'busytex');

  // Turning override OFF restores native KaTeX HTML (no raw $...$ text, no MathGlass classes, no red error color)
  storageCb({ latex_forum_override_enabled: { newValue: false } }, 'local');
  assert.equal(inlineTex.getAttribute('data-mg-rendered'), null);
  assert.equal(inlineTex.classList.contains('mg-math-override'), false);
  assert.ok(inlineTex.innerHTML.includes('class="katex"'), 'Restores native KaTeX HTML for inline formula');
  assert.ok(!inlineTex.textContent.includes('$x^2 + 1$'), 'Does not dump raw $...$ text when KaTeX is available');
  assert.equal(inlineTex.style.color, '', 'Clears residual red error color after clean native KaTeX render');
  assert.ok(arrowTex.innerHTML.includes('class="katex"'), 'Restores native KaTeX HTML for \\xRightarrow formula');
  assert.ok(!arrowTex.innerHTML.includes('katex-error'), 'Native KaTeX renders \\xRightarrow without error');
  assert.ok(Boolean(doc.getElementById('mg-katex-css')), 'Ensures KaTeX CSS stylesheet is present for native rendering');

  // Re-enabling override re-renders with active engine cleanly
  storageCb({ latex_forum_override_enabled: { newValue: true } }, 'local');
  assert.equal(inlineTex.getAttribute('data-mg-rendered'), '1');
  assert.equal(inlineTex.getAttribute('data-mg-engine'), 'busytex');
  assert.equal(arrowTex.getAttribute('data-mg-rendered'), '1');
});

test('Computer Modern (cm) + "Όχι" BusyTeX fallback are defaults in constants, popup.html, onboarding, forum, desktop, and Android', async () => {
  const { DEFAULTS } = await import('../js/core/constants.js');
  assert.equal(DEFAULTS.mathEngine, 'cm');
  assert.equal(DEFAULTS.busytexFallbackEngine, 'none');

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.ok(popupHtml.includes('<option value="none" selected>Όχι</option>'));
  assert.equal(popupHtml.includes('διατήρηση προηγούμενης'), false);
  assert.match(popupHtml, /class="settings-engine-btn active"[^>]*id="math-engine-cm"[^>]*aria-checked="true"/);
  assert.match(popupHtml, /class="settings-engine-btn settings-engine-btn--wide"[^>]*id="math-engine-busytex"[^>]*aria-checked="false"/);

  const enginePickerSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'onboarding', 'engine-picker.js'), 'utf8');
  assert.ok(enginePickerSrc.includes("const ONBOARDING_DEFAULT_ENGINE = 'cm'"));
  assert.ok(enginePickerSrc.includes('>Όχι</option>'));
  assert.equal(enginePickerSrc.includes('διατήρηση προηγούμενης'), false);
  assert.ok(enginePickerSrc.includes('${busytexFallbackHtml}'));
  assert.ok(enginePickerSrc.indexOf('data-engine-id="${opt.id}"') < enginePickerSrc.indexOf('${busytexFallbackHtml}'));

  const overrideSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  assert.ok(overrideSrc.includes('window.__mathglassOverrideEngine) || ENGINE_CM'));

  const inlineSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-inline.js'), 'utf8');
  assert.ok(inlineSrc.includes("let mathEngine = 'cm';"));

  const desktopForumSrc = [
    fs.readFileSync(path.join(ROOT, 'desktop', 'forum-window.js'), 'utf8'),
    fs.readFileSync(path.join(ROOT, 'desktop', 'forum-injector.js'), 'utf8'),
  ].join('\n');
  assert.ok(desktopForumSrc.includes("storedPrefs.latex_math_engine ?? 'cm'"));

  const mainActivitySrc = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivitySrc.includes('wrapped.optString("v", "cm")'));
  assert.ok(mainActivitySrc.includes('readInlineMathEnginePref() : "cm"'));
});

test('Preview size default, AUTO scaling, and upper bound are increased (> 350%) across constants, scale, state, and popup.html', async () => {
  const { LIMITS } = await import('../js/core/constants.js');
  assert.ok(LIMITS.preview.max > 3.5, 'Preview upper limit must exceed 3.5 (350%)');
  assert.equal(LIMITS.preview.max, 4.0);
  assert.equal(LIMITS.notepadPreview.max, 4.0);

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.match(popupHtml, /id="preview-size-label"[^>]*max="400"[^>]*value="125"/);

  const prevWin = globalThis.window;
  try {
    globalThis.window = { innerWidth: 540, innerHeight: 640 };
    const { computeAutoScale } = await import('../js/core/scale.js');
    const popupAuto = computeAutoScale('preview');
    assert.ok(popupAuto >= 1.2, `Expected popup AUTO scale >= 1.2, got ${popupAuto}`);
    assert.equal(computeAutoScale('notepadPreview'), popupAuto);

    globalThis.window.innerWidth = 920;
    globalThis.window.innerHeight = 700;
    const desktopAuto = computeAutoScale('preview');
    assert.ok(desktopAuto > popupAuto && desktopAuto >= 1.55, `Expected larger desktop AUTO scale, got ${desktopAuto}`);

    globalThis.window.innerWidth = 400;
    globalThis.window.innerHeight = 520;
    const mobileAuto = computeAutoScale('preview');
    assert.ok(mobileAuto >= 1.15, `Expected mobile min AUTO scale >= 1.15, got ${mobileAuto}`);

    const { loadScalesFromSnapshot } = await import('../js/popup/settings/state.js');
    const out = {};
    loadScalesFromSnapshot({ latex_preview_zoom: 3.9, latex_preview_zoom_auto: false }, (k, v, a) => {
      out[k] = { v, a };
    });
    assert.equal(out.preview.v, 3.9);
    assert.equal(out.preview.a, false);
  } finally {
    globalThis.window = prevWin;
  }
});

test('Switching rendering engines keeps character visual size uniform across preview, forum, and exports without altering previewScale', async () => {
  const mathEngineMod = await import('../js/core/math-engine.js');
  const cssClassic = mathEngineMod.getMathJaxCss('classic');
  assert.equal(cssClassic.includes('0.98em'), false, 'Classic TeX must not shrink to 0.98em');

  const v350Css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  assert.equal(v350Css.includes('font-size: 0.98em'), false);
  assert.match(v350Css, /\.mg-busytex-host\s*\{[^}]*font-size:\s*1\.21em;/);

  const overrideCss = fs.readFileSync(path.join(ROOT, 'css', 'mathematica-latex-override.css'), 'utf8');
  assert.equal(overrideCss.includes('font-size: 0.98em'), false);
  assert.equal(overrideCss.includes('font-size: 1.08em'), false);
  assert.equal(overrideCss.includes('font-size: 1.12em'), false);
  assert.equal(overrideCss.includes('font-size: 1.15em'), false);
  assert.equal(overrideCss.includes('font-size: 1.22em'), false);
  assert.match(overrideCss, /\[data-mg-engine="katex"\] \.mg-katex-host > \.katex\s*\{[^}]*font-size:\s*1\.21em;/);
  assert.match(overrideCss, /\[data-mg-engine="katex"\] \.mg-katex-host > \.katex-display > \.katex\s*\{[^}]*font-size:\s*1\.21em;/);
  assert.match(overrideCss, /\[data-mg-engine="busytex"\] \.mg-busytex-forum-host\s*\{[^}]*font-size:\s*1\.21em;/);
  assert.match(overrideCss, /\[data-mg-engine="busytex"\] \.mg-busytex-forum-host\[data-busytex-display="1"\]\s*\{[^}]*font-size:\s*1\.21em;/);

  const exportCssSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'export-css.js'), 'utf8');
  assert.match(exportCssSrc, /\.mg-busytex-host\s*\{[^}]*font-size:\s*1\.21em;/);

  const exportCanvasSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'actions', 'export-canvas.js'), 'utf8');
  assert.ok(exportCanvasSrc.includes('btRes.widthEm * 1.21'));

  const visualsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'visuals.js'), 'utf8');
  const applyMathEngineBody = visualsSrc.slice(
    visualsSrc.indexOf('export function applyMathEngine('),
    visualsSrc.indexOf('export function applyBusyTexFallbackEngine(')
  );
  assert.equal(applyMathEngineBody.includes('previewScale'), false, 'applyMathEngine must never mutate previewScale');
});

test('First-run default live preview height is raised and manifest configures default toolbar pinning where supported', () => {
  const styleCss = fs.readFileSync(path.join(ROOT, 'css', 'style.css'), 'utf8');
  assert.match(styleCss, /--preview-height:\s*clamp\(225px,\s*52%,\s*330px\)/);

  const layoutCss = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'layout', 'layout-styles.css'), 'utf8');
  assert.match(layoutCss, /var\(--preview-height,\s*clamp\(225px,\s*52%,\s*330px\)\)/);

  const defaultsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'defaults.js'), 'utf8');
  assert.ok(defaultsSrc.includes("removeProperty('--preview-height')"));

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.action?.default_area, 'navbar');
});
