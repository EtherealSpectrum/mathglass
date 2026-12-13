import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  MONOTONICITY_PRESETS,
  INTERVAL_SIGN_CYCLE,
  POINT_SIGN_CYCLE,
  INTERVAL_ARROW_CYCLE,
  INTERVAL_CONCAVITY_CYCLE,
  createPresetState,
  addCriticalPoint,
  removeCriticalPoint,
  buildMonotonicityLatex,
  cycleValue,
} from '../js/popup/monotonicity/index.js';
import { buildAliasList, scoreTextMatch, normalizeSearchStr } from '../js/core/latex-search.js';

const ROOT = process.cwd();

function loadKatex() {
  const code = fs.readFileSync(path.join(ROOT, 'lib', 'katex', 'katex.min.js'), 'utf8');
  const win = { location: { href: 'http://localhost/' } };
  const sandbox = { window: win, self: win, globalThis: win };
  win.window = win;
  vm.runInNewContext(code, sandbox);
  return win.katex || sandbox.katex;
}

test('buildMonotonicityLatex generates valid array markup for all presets and critical point mutations', () => {
  for (const presetId of Object.keys(MONOTONICITY_PRESETS)) {
    const cfg = createPresetState(presetId);
    const latex = buildMonotonicityLatex(cfg);
    assert.match(latex, /^\\begin\{array\}\{c\|c+\}/);
    assert.match(latex, /\\end\{array\}$/);
    assert.ok(latex.includes('\\hline'), `preset ${presetId} must include horizontal rules`);
  }

  // Test adding & removing critical points
  let cfg = createPresetState('single-extremum');
  assert.equal(cfg.points.length, 3);
  cfg = addCriticalPoint(cfg);
  assert.equal(cfg.points.length, 4);
  assert.equal(cfg.fPrime.points.length, 4);
  assert.equal(cfg.fPrime.intervals.length, 3);
  const latex4 = buildMonotonicityLatex(cfg);
  assert.match(latex4, /^\\begin\{array\}\{c\|c{7}\}/);

  cfg = removeCriticalPoint(cfg);
  assert.equal(cfg.points.length, 3);
  cfg = removeCriticalPoint(cfg);
  assert.equal(cfg.points.length, 2);
  // Cannot drop below 2 endpoints
  cfg = removeCriticalPoint(cfg);
  assert.equal(cfg.points.length, 2);

  // Vertical lines toggle
  const vertCfg = { ...createPresetState('single-extremum'), verticalLines: true };
  assert.match(buildMonotonicityLatex(vertCfg), /^\\begin\{array\}\{c\|c\|c\|c\|c\|c\}/);
});

test('cycleValue cycles forward and backward across all monotonicity value lists', () => {
  assert.equal(cycleValue(INTERVAL_SIGN_CYCLE, '+', 1), '-');
  assert.equal(cycleValue(INTERVAL_SIGN_CYCLE, '+', -1), '');
  assert.equal(cycleValue(POINT_SIGN_CYCLE, '0', 1), '\\Big\\|');
  assert.equal(cycleValue(INTERVAL_ARROW_CYCLE, '\\nearrow', 1), '\\searrow');
  assert.equal(cycleValue(INTERVAL_CONCAVITY_CYCLE, '\\cup', 1), '\\cap');
});

test('KaTeX renders every monotonicity preset and toolbar preview cleanly', () => {
  const katex = loadKatex();
  assert.ok(katex && typeof katex.renderToString === 'function');

  for (const presetId of Object.keys(MONOTONICITY_PRESETS)) {
    const latex = buildMonotonicityLatex(createPresetState(presetId));
    const html = katex.renderToString(latex, { displayMode: true, throwOnError: true, strict: false, trust: false });
    assert.ok(html.includes('katex'), `KaTeX output must render for preset ${presetId}`);
  }

  const cardPreview = "\\begin{array}{c|cc}f'&+&-\\\\f&\\nearrow&\\searrow\\end{array}";
  const toolbarPreview = "\\begin{array}{c|cc}+&-\\\\\\nearrow&\\searrow\\end{array}";
  assert.doesNotThrow(() => katex.renderToString(cardPreview, { displayMode: false, throwOnError: true, strict: false, trust: false }));
  assert.doesNotThrow(() => katex.renderToString(toolbarPreview, { displayMode: false, throwOnError: true, strict: false, trust: false }));
});

test('MathJax renders every monotonicity preset and toolbar preview without merror', async () => {
  const cfgCode = fs.readFileSync(path.join(ROOT, 'js', 'core', 'mathjax-config.js'), 'utf8');
  const mjCode = fs.readFileSync(path.join(ROOT, 'lib', 'mathjax', 'tex-svg-full.js'), 'utf8');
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
        if (i !== -1) { children.splice(i, 1); c.parentNode = null; }
        return c;
      },
      cloneNode(deep) {
        const copy = makeEl(tag);
        for (const [k, v] of attrs) copy.setAttribute(k, v);
        if (deep) for (const ch of children) copy.appendChild(ch.cloneNode ? ch.cloneNode(true) : ch);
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

  for (const presetId of Object.keys(MONOTONICITY_PRESETS)) {
    win.__mgLastLatexError = null;
    const latex = buildMonotonicityLatex(createPresetState(presetId));
    const svgOut = sandbox.MathJax.tex2svg(latex, { display: true });
    const html = svgOut?.outerHTML || '';
    assert.ok(html.includes('<mjx-container'), `MathJax must emit mjx-container for ${presetId}`);
    assert.equal(win.__mgLastLatexError, null, `MathJax must not error on ${presetId}`);
    assert.equal(/merror/i.test(html), false, `MathJax must not emit merror on ${presetId}`);
  }
});

test('Toolbar datasets, search aliases, autocomplete catalog, and shortcuts wire monotonicity builder', async () => {
  const win = {};
  const loadDataset = rel => {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInNewContext(code, { window: win });
  };
  loadDataset('js/data/basic-math.js');
  loadDataset('js/data/advanced-math.js');
  loadDataset('js/data/stem-science.js');

  for (const key of ['TOOLBARS_BASIC_MATH', 'TOOLBARS_ADVANCED_MATH', 'TOOLBARS_STEM_SCIENCE']) {
    const allItems = win[key].flatMap(tb => tb.groups).flatMap(g => g.items);
    const monoItem = allItems.find(it => it.action === 'monotonicity-builder');
    assert.ok(monoItem, `${key} must contain monotonicity-builder item`);
    assert.equal(monoItem.title, 'Πίνακας Μονοτονίας');

    const aliases = buildAliasList(monoItem, 'matrix', 'Πίνακες');
    assert.ok(aliases.includes('μονοτονια'));
    assert.ok(aliases.includes('κυρτοτητα'));

    const entry = {
      cmdsNorm: ['\\begin{array}'],
      titleNorm: normalizeSearchStr(monoItem.title),
      titleWords: normalizeSearchStr(monoItem.title).split(/\s+/),
      aliasesNorm: aliases,
      aliasWords: aliases.split(/\s+/),
      groupNorm: 'πινακεσ',
      hay: `${normalizeSearchStr(monoItem.title)} ${aliases}`,
    };
    assert.ok(scoreTextMatch(entry, ['μονοτονια'], 'μονοτονια') > 0);
    assert.ok(scoreTextMatch(entry, ['κυρτοτητα'], 'κυρτοτητα') > 0);
  }

  // Verify autocomplete-data handles monotonicity-builder without throwing or emitting undefined
  globalThis.window = win;
  const { getAutocompleteCatalog } = await import('../js/popup/editor/autocomplete-data.js');
  const catalog = getAutocompleteCatalog();
  const monoAc = catalog.find(e => e.desc === 'Πίνακας Μονοτονίας');
  assert.ok(monoAc, 'Autocomplete catalog must include Πίνακας Μονοτονίας');
  assert.ok(!monoAc.ins.includes('undefined'));
  assert.ok(monoAc.ins.includes('\\begin{array}'));

  // Verify shortcuts & HTML bundles stay synced
  const shortcutsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'index.js'), 'utf8');
  assert.ok(shortcutsSrc.includes('#monotonicity-modal'));

  for (const htmlPath of [
    path.join(ROOT, 'popup.html'),
    path.join(ROOT, 'desktop', '.bundle', 'web', 'popup.html'),
    path.join(ROOT, 'mobile', 'www', 'popup.html'),
    path.join(ROOT, 'mobile', 'www', 'index.html'),
  ]) {
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(html.includes('id="monotonicity-modal"'), `${htmlPath} must contain #monotonicity-modal`);
    assert.ok(html.includes('id="open-monotonicity-from-matrix"'), `${htmlPath} must contain #open-monotonicity-from-matrix`);
  }
});
