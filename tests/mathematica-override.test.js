import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const MANIFEST_PATH = path.join(ROOT, 'manifest.json');
const POPUP_HTML_PATH = path.join(ROOT, 'popup.html');
const MATHJAX_PATH = path.join(ROOT, 'lib', 'mathjax', 'tex-svg-full.js');
const BLOCKER_PATH = path.join(ROOT, 'js', 'content', 'mathematica-katex-blocker.js');
const MJ_CFG_PATH = path.join(ROOT, 'js', 'content', 'mathematica-mathjax-config.js');
const OVERRIDE_PATH = path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js');
const OVERRIDE_CSS_PATH = path.join(ROOT, 'css', 'mathematica-latex-override.css');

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
    querySelectorAll(sel) {
      const out = [];
      const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
      const matchOne = (el, s) => {
        if (s === '.texintegr-katex') return el.classList.contains('texintegr-katex');
        if (s === 'mjx-container[jax="SVG"]') return el.tagName === 'MJX-CONTAINER' && el.getAttribute('jax') === 'SVG';
        if (s === 'link[href*="katex"]') return el.tagName === 'LINK' && (el.getAttribute('href') || '').includes('katex');
        if (s === 'script[src*="katex"]') return el.tagName === 'SCRIPT' && (el.getAttribute('src') || '').includes('katex');
        return false;
      };
      const walk = n => {
        for (const ch of n.children) {
          if (parts.some(p => matchOne(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
  };
  for (const [k, v] of Object.entries(attrs)) {
    if (k !== 'className' && k !== 'id') node.setAttribute(k, v);
  }
  return node;
}

function makeText(value) {
  return {
    nodeType: 3,
    nodeValue: String(value),
    parentNode: null,
    get textContent() { return this.nodeValue; },
    set textContent(v) { this.nodeValue = String(v); },
  };
}

test('manifest.json strictly targets the 3 mathematica.gr URLs and bundles local MathJax + KaTeX dual engines', () => {
  assert.ok(fs.existsSync(MATHJAX_PATH), 'local MathJax tex-svg-full.js must exist');
  assert.ok(fs.existsSync(path.join(ROOT, 'lib', 'katex', 'katex.min.js')), 'local KaTeX bundle must exist for dual engine');
  assert.ok(fs.existsSync(BLOCKER_PATH), 'mathematica-katex-blocker.js must exist');
  assert.ok(fs.existsSync(MJ_CFG_PATH), 'mathematica-mathjax-config.js must exist');
  assert.ok(fs.existsSync(OVERRIDE_PATH), 'mathematica-latex-override.js must exist');
  assert.ok(fs.existsSync(OVERRIDE_CSS_PATH), 'mathematica-latex-override.css must exist');

  const popupHtml = fs.readFileSync(POPUP_HTML_PATH, 'utf8');
  assert.ok(popupHtml.includes('lib/mathjax/tex-svg-full.js'), 'popup.html must load local MathJax');
  assert.ok(popupHtml.includes('lib/katex/katex.min.js'), 'popup.html must load local KaTeX for dual engine mode');

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const blockerRule = manifest.content_scripts.find(cs => cs.js?.includes('js/content/mathematica-katex-blocker.js'));
  const overrideRule = manifest.content_scripts.find(cs => cs.js?.includes('js/content/mathematica-latex-override.js'));

  assert.ok(blockerRule, 'blocker rule must exist');
  assert.equal(blockerRule.run_at, 'document_start');
  assert.equal(blockerRule.world, 'MAIN');
  assert.deepEqual(blockerRule.matches, [
    'https://www.mathematica.gr/forum/',
    'https://www.mathematica.gr/forum/viewtopic.php*',
    'https://www.mathematica.gr/forum/posting.php*',
  ]);
  assert.ok(blockerRule.include_globs.includes('https://www.mathematica.gr/forum/'));
  assert.ok(blockerRule.include_globs.some(g => g.includes('viewtopic.php?p=*')));
  assert.ok(blockerRule.include_globs.some(g => g.includes('posting.php?mode=*')));

  assert.ok(overrideRule, 'override rule must exist');
  assert.equal(overrideRule.run_at, 'document_idle');
  assert.ok(overrideRule.css.includes('css/mathematica-latex-override.css'));
  assert.deepEqual(overrideRule.js, [
    'js/content/mathematica-mathjax-config.js',
    'lib/mathjax/tex-svg-full.js',
    'js/content/mathematica-latex-override.js',
  ]);
});

test('isTargetOverrideUrl enforces exclusive 3-URL targeting across extension, desktop, and scripts', () => {
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');
  const win = { location: new URL('https://www.mathematica.gr/forum/viewforum.php?f=3') };
  const doc = { readyState: 'complete', documentElement: makeNode('html'), body: makeNode('body') };
  const sandbox = { window: win, document: doc, URL, setTimeout, clearTimeout, console };
  win.window = win;
  vm.runInNewContext(overrideCode, sandbox);

  const h = win.__mathglassOverrideHelpers;
  assert.ok(h, 'override helpers must be exposed');
  assert.equal(win.__mathglassOverrideMounted, undefined, 'must not mount on viewforum.php');

  // Targeted 3 URLs
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/#top'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/viewtopic.php?p=386063#p386063'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/viewtopic.php?t=76784&p=386063'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?mode=reply&t=77599&sid=abc#preview'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?t=77599&mode=reply'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?mode=post&f=5'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?mode=edit&p=999'), true);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?mode=quote&p=999'), true);

  // Non-target URLs must remain untouched
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/viewforum.php?f=3'), false);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/viewtopic.php?t=76784'), false);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?mode='), false);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/posting.php?t=77599'), false);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/forum/?sid=123'), false);
  assert.equal(h.isTargetOverrideUrl('https://www.mathematica.gr/'), false);
  assert.equal(h.isTargetOverrideUrl('https://example.com/forum/'), false);
});

test('mathematica-katex-blocker stubs window.katex and strips KaTeX CDN nodes on targeted URLs', () => {
  const blockerCode = fs.readFileSync(BLOCKER_PATH, 'utf8');
  const html = makeNode('html');
  const head = makeNode('head');
  const link = makeNode('link', { href: 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css' });
  const script = makeNode('script', { src: 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js' });
  head.appendChild(link);
  head.appendChild(script);
  html.appendChild(head);

  const win = { location: new URL('https://www.mathematica.gr/forum/viewtopic.php?p=386063') };
  const doc = {
    documentElement: html,
    querySelectorAll: sel => html.querySelectorAll(sel),
  };
  const sandbox = { window: win, document: doc, URL, Object };
  win.window = win;

  vm.runInNewContext(blockerCode, sandbox);

  assert.equal(win.__mathglassKatexBlockerInstalled, true);
  assert.equal(win.katex.__mathglassBlocked, true);
  assert.doesNotThrow(() => win.katex.render('x^2', makeNode('span')));
  assert.equal(head.childNodes.length, 0, 'KaTeX CDN link & script must be removed');
});

test('tokenizeMathText parses [tex], $$, $ and respects escaped \\$', () => {
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');
  const win = { location: new URL('https://www.mathematica.gr/forum/viewforum.php?f=1') };
  const doc = { readyState: 'complete', documentElement: makeNode('html'), body: makeNode('body') };
  const sandbox = { window: win, document: doc, URL, setTimeout, clearTimeout, console };
  win.window = win;
  vm.runInNewContext(overrideCode, sandbox);

  const { tokenizeMathText } = win.__mathglassOverrideHelpers;
  const tokens = tokenizeMathText('Έστω $x^2 + y^2$, κοστίζει \\$5, [tex]\\int_0^1 t\\,dt[/tex] και $$\\sum_{i=1}^n i$$.');

  const mathTokens = tokens.filter(t => t.type === 'math');
  assert.equal(mathTokens.length, 3);
  assert.deepEqual(
    JSON.parse(JSON.stringify(mathTokens.map(m => ({ value: m.value, display: m.display, delimiter: m.delimiter })))),
    [
      { value: 'x^2 + y^2', display: false, delimiter: '$' },
      { value: '\\int_0^1 t\\,dt', display: false, delimiter: 'tex' },
      { value: '\\sum_{i=1}^n i', display: true, delimiter: '$$' },
    ]
  );
  assert.ok(tokens.some(t => t.type === 'text' && t.value.includes('\\$5')));
});

test('override renders .texintegr-katex and raw text formulas into MathJax SVG without KaTeX', () => {
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');
  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const content = makeNode('div', { className: 'content' });
  const katexSpan = makeNode('span', {
    className: 'texintegr-katex',
    'data-formula': '\\left(x+y\\right)^2',
    'data-display': 'false',
  });
  katexSpan.style.color = 'red';
  katexSpan.textContent = '$\\left(x+y\\right)^2$';

  const rawText = makeText('Αποτέλεσμα: $$\\frac{a}{b}$$ και [tex]\\rot F[/tex]');
  const codeBlock = makeNode('code');
  codeBlock.appendChild(makeText('$ignore_inside_code$'));

  content.appendChild(katexSpan);
  content.appendChild(rawText);
  content.appendChild(codeBlock);
  body.appendChild(content);
  html.appendChild(head);
  html.appendChild(body);

  let appendedStyle = null;
  const doc = {
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    getElementById: id => (id === 'MJX-SVG-styles' ? appendedStyle : null),
    createElement: tag => makeNode(tag),
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => html.querySelectorAll(sel),
  };

  const renderedCalls = [];
  const win = {
    location: new URL('https://www.mathematica.gr/forum/posting.php?mode=reply&t=77599#preview'),
    MathJax: {
      svgStylesheet() {
        const s = makeNode('style', { id: 'MJX-SVG-styles' });
        appendedStyle = s;
        return s;
      },
      tex2svg(tex, opts) {
        renderedCalls.push({ tex, display: Boolean(opts?.display) });
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        mjx.appendChild(makeNode('svg'));
        return mjx;
      },
    },
  };

  const sandbox = { window: win, document: doc, URL, setTimeout, clearTimeout, console };
  win.window = win;
  vm.runInNewContext(overrideCode, sandbox);

  assert.equal(win.__mathglassOverrideMounted, true);
  assert.ok(appendedStyle, 'MathJax SVG stylesheet must be mounted once');
  assert.equal(katexSpan.getAttribute('data-mg-rendered'), '1');
  assert.equal(katexSpan.style.color, '', 'stale red fallback color must be cleared');
  assert.ok(katexSpan.querySelector('mjx-container[jax="SVG"]'), 'katexSpan must contain MathJax SVG');
  assert.deepEqual(renderedCalls, [
    { tex: '\\left(x+y\\right)^2', display: false },
    { tex: '\\frac{a}{b}', display: true },
    { tex: '\\rot F', display: false },
  ]);
  assert.equal(codeBlock.textContent, '$ignore_inside_code$', 'code elements must remain untouched');
});

test('local bundled MathJax tex-svg-full.js renders full TeX offline without external network', async () => {
  const cfgCode = fs.readFileSync(MJ_CFG_PATH, 'utf8');
  const mjCode = fs.readFileSync(MATHJAX_PATH, 'utf8');
  class NodeStub {}
  class ElementStub extends NodeStub {}
  class HTMLElementStub extends ElementStub {}
  class TextStub extends NodeStub {}
  class CommentStub extends NodeStub {}
  class DocumentTypeStub extends NodeStub {}
  class DocumentFragmentStub extends NodeStub {}
  class DocumentStub extends NodeStub {}
  class DOMParserStub {
    parseFromString() {
      const b = makeEl('body');
      b.appendChild(makeEl('math'));
      return { body: b, documentElement: b };
    }
  }
  const makeEl = tag => {
    const children = [];
    const attrs = new Map();
    const classes = new Set();
    const el = Object.assign(new HTMLElementStub(), {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      nodeName: String(tag).toUpperCase(),
      childNodes: children,
      attributes: attrs,
      style: { cssText: '', setProperty() {}, removeProperty() {} },
      classList: {
        add(...c) { c.forEach(x => classes.add(x)); attrs.set('class', Array.from(classes).join(' ')); },
        remove(...c) { c.forEach(x => classes.delete(x)); attrs.set('class', Array.from(classes).join(' ')); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      setAttributeNS(_ns, k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      hasAttribute(k) { return attrs.has(k); },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) {
        if (!c) return c;
        if (c.nodeType === 11) {
          for (const ch of [...(c.childNodes || [])]) el.appendChild(ch);
          c.childNodes = [];
          return c;
        }
        c.parentNode = el;
        children.push(c);
        return c;
      },
      insertBefore(c, refNode) {
        if (!refNode) return el.appendChild(c);
        const idx = children.indexOf(refNode);
        if (idx === -1) return el.appendChild(c);
        c.parentNode = el;
        children.splice(idx, 0, c);
        return c;
      },
      replaceChild(newNode, oldNode) {
        const idx = children.indexOf(oldNode);
        if (idx !== -1) {
          newNode.parentNode = el;
          oldNode.parentNode = null;
          children.splice(idx, 1, newNode);
        }
        return oldNode;
      },
      removeChild(c) {
        const i = children.indexOf(c);
        if (i !== -1) {
          children.splice(i, 1);
          c.parentNode = null;
        }
        return c;
      },
      cloneNode(deep) {
        const copy = makeEl(tag);
        for (const [k, v] of attrs) copy.setAttribute(k, v);
        if (deep) {
          for (const ch of children) copy.appendChild(ch.cloneNode ? ch.cloneNode(true) : ch);
        }
        return copy;
      },
      querySelectorAll() { return []; },
      getElementsByTagName() { return []; },
      getElementsByClassName() { return []; },
      addEventListener() {},
      removeEventListener() {},
    });
    Object.defineProperties(el, {
      firstChild: { get() { return children[0] || null; } },
      lastChild: { get() { return children[children.length - 1] || null; } },
      firstElementChild: { get() { return children.find(c => c.nodeType === 1) || null; } },
      outerHTML: {
        get() {
          const a = Array.from(attrs.entries()).map(([k, v]) => `${k}="${v}"`).join(' ');
          const inner = children.map(c => c.outerHTML || c.nodeValue || '').join('');
          return `<${tag}${a ? ' ' + a : ''}>${inner}</${tag}>`;
        },
      },
    });
    return el;
  };
  const head = makeEl('head');
  const body = makeEl('body');
  const docEl = makeEl('html');
  docEl.appendChild(head);
  docEl.appendChild(body);
  const doc = Object.assign(new DocumentStub(), {
    implementation: { createHTMLDocument: () => doc },
    documentElement: docEl,
    head,
    body,
    readyState: 'complete',
    createElement: makeEl,
    createElementNS: (_ns, t) => makeEl(t),
    createTextNode: s => Object.assign(new TextStub(), { nodeType: 3, nodeValue: s, outerHTML: s, cloneNode: () => doc.createTextNode(s) }),
    createDocumentFragment: () => Object.assign(new DocumentFragmentStub(), {
      nodeType: 11,
      childNodes: [],
      appendChild(c) { this.childNodes.push(c); return c; },
    }),
    getElementsByTagName: tag => (String(tag).toLowerCase() === 'head' ? [head] : []),
    getElementsByClassName: () => [],
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener() {},
  });
  const win = {
    location: new URL('https://www.mathematica.gr/forum/'),
    document: doc,
    DOMParser: DOMParserStub,
    Node: NodeStub,
    Element: ElementStub,
    HTMLElement: HTMLElementStub,
    HTMLDocument: DocumentStub,
    Text: TextStub,
    Comment: CommentStub,
    DocumentType: DocumentTypeStub,
    DocumentFragment: DocumentFragmentStub,
    Document: DocumentStub,
    NodeList: Array,
    HTMLCollection: Array,
    addEventListener() {},
    removeEventListener() {},
    navigator: { userAgent: 'node-test', platform: 'Linux x86_64' },
  };
  doc.location = win.location;
  const sandbox = {
    window: win,
    self: win,
    document: doc,
    DOMParser: DOMParserStub,
    Node: NodeStub,
    Element: ElementStub,
    HTMLElement: HTMLElementStub,
    HTMLDocument: DocumentStub,
    Text: TextStub,
    Comment: CommentStub,
    DocumentType: DocumentTypeStub,
    DocumentFragment: DocumentFragmentStub,
    Document: DocumentStub,
    NodeList: Array,
    HTMLCollection: Array,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    URL,
    console,
    setTimeout,
    clearTimeout,
  };
  win.window = win;
  win.self = win;
  sandbox.globalThis = sandbox;

  vm.runInNewContext(cfgCode, sandbox);
  vm.runInNewContext(mjCode, sandbox);
  await sandbox.MathJax.startup.promise;

  assert.equal(typeof sandbox.MathJax?.tex2svg, 'function', 'MathJax.tex2svg must be ready offline');
  const sampleFormulas = [
    '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2} + \\grad f',
    'C^{1}',
    'f\\colon\\mathbb{R}\\to\\mathbb{R}',
    '\\bullet',
    '\\color{blue}f',
    '\\exists \\delta>0\\ \\forall x\\in(\\alpha,\\alpha+\\delta)\\ f^\\prime(x)\\ne0',
  ];
  for (const tex of sampleFormulas) {
    const svgOut = sandbox.MathJax.tex2svg(tex, { display: tex.includes('\\int') });
    const html = svgOut?.outerHTML || '';
    assert.ok(html.includes('<mjx-container') && html.includes('jax="SVG"'), `must emit mjx-container SVG for ${tex}`);
    assert.ok(html.includes('<svg') && html.includes('<path'), `must emit inline path glyphs for ${tex}`);
    assert.equal(/merror/i.test(html), false, `must render ${tex} without error`);
  }
});

test('constants DEFAULTS.inlineTheme defaults to dark across popup and inline mode', () => {
  const constantsSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'constants.js'), 'utf8');
  assert.match(constantsSrc, /inlineTheme:\s*'dark'/, 'DEFAULTS.inlineTheme must be dark');
  const preInitSrc = fs.readFileSync(path.join(ROOT, 'js', 'pre-init.js'), 'utf8');
  assert.match(preInitSrc, /'dark'/, 'pre-init.js must fall back to dark in inline mode');
});

test('Desktop forum-window and Android MainActivity support targeted mathematica.gr injection and override', () => {
  const forumWindowSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'forum-window.js'), 'utf8');
  assert.ok(forumWindowSrc.includes('isTargetOverrideUrl') && forumWindowSrc.includes('isTargetReplyUrl'));
  assert.ok(forumWindowSrc.includes('cdn.jsdelivr.net') && forumWindowSrc.includes('katex'));
  assert.ok(forumWindowSrc.includes('mathematica-latex-override.js') && forumWindowSrc.includes('mathematica-inline.js'));

  const androidManifestSrc = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(androidManifestSrc.includes('www.mathematica.gr'));
  assert.ok(androidManifestSrc.includes('/forum/'));

  const mainActivitySrc = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );
  assert.ok(mainActivitySrc.includes('openForumBrowser'));
  assert.ok(mainActivitySrc.includes('isTargetOverrideUrl') && mainActivitySrc.includes('isTargetReplyUrl'));
  assert.ok(mainActivitySrc.includes('mathematica-katex-blocker.js') && mainActivitySrc.includes('mathematica-latex-override.js'));
  assert.ok(mainActivitySrc.includes('mathematica-inline.js'));
  assert.ok(mainActivitySrc.includes('forumTabStripRow') && mainActivitySrc.includes('FORUM_LAST_URL_PREF'));
  assert.ok(mainActivitySrc.includes('__enterMobileWebMode') && mainActivitySrc.includes('__exitMobileWebMode'));
});

test('override converts legacy phpBB latexrender PNG images to MathJax SVG and preserves normal images', () => {
  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');
  const html = makeNode('html');
  const head = makeNode('head');
  const body = makeNode('body');
  const content = makeNode('div', { className: 'content' });

  const latexImg1 = makeNode('img', {
    src: '/forum/ext/geomar/texintegr/latexrender/pictures/8174d8e4bb871c367ab0e2a016fd7278.png',
    title: '\\color{blue}f',
    alt: '\\color{blue}f',
  });
  const latexImg2 = makeNode('img', {
    src: '/forum/ext/geomar/texintegr/latexrender/pictures/f179e41550528022368d1a5bbe5ea619.png',
    title: '\\exists \\delta>0\\ \\forall x\\in(\\alpha,\\alpha+\\delta)\\ f^\\prime(x)\\ne0',
    alt: '\\exists \\delta>0\\ \\forall x\\in(\\alpha,\\alpha+\\delta)\\ f^\\prime(x)\\ne0',
  });
  const brokenLatexImg = makeNode('img', {
    src: '/forum/ext/geomar/texintegr/latexrender/pictures/broken123.png',
    title: '\\unsupportedBrokenCmd',
    alt: '\\unsupportedBrokenCmd',
  });
  const normalImg = makeNode('img', {
    src: '/forum/download/file.php?id=1234',
    alt: 'diagram.png',
    title: 'Diagram',
  });
  const codeBlock = makeNode('code');
  codeBlock.appendChild(makeNode('img', {
    src: '/forum/ext/geomar/texintegr/latexrender/pictures/insidecode.png',
    title: 'x^2',
  }));

  content.appendChild(latexImg1);
  content.appendChild(latexImg2);
  content.appendChild(brokenLatexImg);
  content.appendChild(normalImg);
  content.appendChild(codeBlock);
  body.appendChild(content);
  html.appendChild(head);
  html.appendChild(body);

  const doc = {
    readyState: 'complete',
    documentElement: html,
    head,
    body,
    getElementById: () => null,
    createElement: tag => makeNode(tag),
    createTextNode: txt => makeText(txt),
    querySelectorAll: sel => html.querySelectorAll(sel),
  };

  const win = {
    location: new URL('https://www.mathematica.gr/forum/viewtopic.php?p=374244'),
    MathJax: {
      svgStylesheet: () => makeNode('style', { id: 'MJX-SVG-styles' }),
      tex2svg(tex, opts) {
        const mjx = makeNode('mjx-container', { jax: 'SVG', display: opts?.display ? 'true' : 'false' });
        if (tex === '\\unsupportedBrokenCmd') {
          mjx.appendChild(makeNode('mjx-merror'));
        } else {
          mjx.appendChild(makeNode('svg'));
        }
        return mjx;
      },
    },
  };

  const sandbox = { window: win, document: doc, URL, setTimeout, clearTimeout, console };
  win.window = win;
  vm.runInNewContext(overrideCode, sandbox);

  const spans = content.children.filter(c => c.tagName === 'SPAN' && c.classList.contains('mg-math-override'));
  assert.equal(spans.length, 2, 'only valid latexrender images outside code blocks should convert to MathJax SVG');
  assert.equal(spans[0].getAttribute('data-mg-formula'), '\\color{blue}f');
  assert.equal(spans[0].getAttribute('data-mg-source'), 'latexrender-img');
  assert.ok(spans[0].querySelector('mjx-container[jax="SVG"]'));
  assert.equal(spans[1].getAttribute('data-mg-formula'), '\\exists \\delta>0\\ \\forall x\\in(\\alpha,\\alpha+\\delta)\\ f^\\prime(x)\\ne0');

  const remainingImgs = content.children.filter(c => c.tagName === 'IMG');
  assert.deepEqual(
    remainingImgs.map(i => i.getAttribute('src')),
    [
      '/forum/ext/geomar/texintegr/latexrender/pictures/broken123.png',
      '/forum/download/file.php?id=1234',
    ],
    'merror latexrender fallback and normal forum images must remain untouched'
  );
  assert.equal(codeBlock.children[0].tagName, 'IMG', 'images inside code blocks must remain untouched');
});

test('v3.8.0 requirements: dual engine harmony, source code popup, Chrome web mode, Alt+W, and tutorial step', async () => {
  const { resolveItemForEngine, translateCommandForEngine, getEngine, setEngine } = await import('../js/core/math-engine.js');
  setEngine('latex');
  assert.equal(getEngine(), 'latex');
  const dualItem = { tex: '\\text{ø}', render: '\\text{ø}', katexTex: '\\text{\\o}' };
  assert.equal(resolveItemForEngine(dualItem, 'latex').tex, '\\text{ø}');
  assert.equal(resolveItemForEngine(dualItem, 'katex').tex, '\\text{\\o}');
  assert.equal(translateCommandForEngine('\\pounds', 'latex'), '\\text{£}');
  assert.equal(translateCommandForEngine('\\text{£}', 'katex'), '\\pounds');

  const overrideCode = fs.readFileSync(OVERRIDE_PATH, 'utf8');
  const win = { location: new URL('https://www.mathematica.gr/forum/viewforum.php?f=3') };
  const doc = { readyState: 'complete', documentElement: makeNode('html'), body: makeNode('body') };
  const sandbox = { window: win, document: doc, URL, setTimeout, clearTimeout, console };
  win.window = win;
  vm.runInNewContext(overrideCode, sandbox);
  const payloads = win.__mathglassOverrideHelpers.buildSourcePayloads('\\frac{1}{2}');
  assert.equal(payloads.raw, '\\frac{1}{2}');
  assert.equal(payloads.bbcode, '[tex]\\frac{1}{2}[/tex]');
  assert.ok(overrideCode.includes('mg-source-popup'));

  const webBrowserSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'web-browser.js'), 'utf8');
  assert.ok(webBrowserSrc.includes('KEYS.forumLastUrl') && webBrowserSrc.includes('mg-web-new-tab'));

  const dispatchSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'dispatch.js'), 'utf8');
  assert.ok(dispatchSrc.includes("case 'KeyW':"));

  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');
  const steps = getAllStepDefinitions({ isDesktop: false, isMobile: false });
  assert.ok(steps.some(s => s.id === 'header-web-globe' && s.targets?.includes('#forum-open-btn')));

  const enginePickerSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'onboarding', 'engine-picker.js'), 'utf8');
  assert.ok(enginePickerSrc.includes('applyMathEngine'));

  const forumChromeHtml = fs.readFileSync(path.join(ROOT, 'desktop', 'forum-chrome.html'), 'utf8');
  assert.ok(forumChromeHtml.includes('btn-back-app') && forumChromeHtml.includes('url-input'));
});
