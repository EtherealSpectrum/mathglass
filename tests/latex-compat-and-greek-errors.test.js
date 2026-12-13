import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  translateLatexErrorToGreek,
  extractLatexErrorPosition,
} from '../js/core/errors.js';
import {
  normalizeTexCompat,
  setEngine,
  renderToString,
  renderToMathML,
  ENGINE_KATEX,
  ENGINE_CM,
} from '../js/core/math-engine.js';
import {
  buildBusyTexDocument,
  parseBusyTexLogError,
} from '../js/core/busytex/index.js';

const ROOT = process.cwd();

const IMAGE2_FORMULA = String.raw`\begin{aligned} 
\int_{0}^{\frac{\pi}{2}}x\sin\big({\tfrac{\pi}{2x}}\big)\,{\rm{d}}{x}&\stackrel{\begin{subarray}{c} 
		{t\,=\,\frac{\pi}{2x}}  \\\noalign{\vspace{0.05cm}} 
		{{\rm{d}}{x}\,=\,-\frac{\pi}{2t}\,{\rm{d}}{t}} \\\noalign{\vspace{0.05cm}} 
\end{subarray}}{=\!=\!=\!=\!=\!=}-\frac{\pi^2}{4}\int_{+\infty}^{1}\frac{\sin{t}}{t^3}\,{\rm{d}}{t}\\\noalign{\vspace{0.2cm}} 
 &=\frac{\pi^2}{4}\int_{1}^{+\infty}\Big({-\frac{1}{2t^2}}\Big)'\sin{t}\,{\rm{d}}{t}\\\noalign{\vspace{0.2cm}} 
 &=-\frac{\pi^2}{4}\,\frac{\sin{t}}{2t^2}\bigg|_{1}^{+\infty}+\frac{\pi^2}{8}\int_{1}^{+\infty}\frac{\cos{t}}{t^2}\,{\rm{d}}{t}\\\noalign{\vspace{0.2cm}} 
 &=\frac{\pi^2}{8}\sin{1}+\frac{\pi^2}{8}\int_{1}^{+\infty}\Big({-\frac{1}{t}}\Big)'\cos{t}\,{\rm{d}}{t}\\\noalign{\vspace{0.2cm}} 
 &=\frac{\pi^2}{8}\sin{1}-\frac{\pi^2}{8}\,\frac{\cos{t}}{t}\bigg|_{1}^{+\infty}+\frac{\pi^2}{8}\int_{1}^{+\infty}\frac{\sin{t}}{t}\,{\rm{d}}{t}\\\noalign{\vspace{0.2cm}} 
 &=\frac{\pi^2}{8}\sin{1}+\frac{\pi^2}{8}\cos{1}-\frac{\pi^2}{8}\,\Big({\frac{\pi}{2}-\Si(1)}\Big)\\\noalign{\vspace{0.2cm}} 
 &=\frac{\pi^2}{8}\,\Big({\sin{1}+\cos{1}-\frac{\pi}{2}+\Si(1)}\Big) 
\end{aligned}`;

function ensureDomRuntime() {
  const katexPath = path.join(ROOT, 'lib', 'katex', 'katex.min.js');
  const cmPath = path.join(ROOT, 'lib', 'mathjax-cm', 'tex-svg-cm.js');
  const katexCode = fs.readFileSync(katexPath, 'utf8');
  const cmCode = fs.readFileSync(cmPath, 'utf8');

  if (!globalThis.window) {
    globalThis.window = {
      location: { href: 'http://localhost/' },
      navigator: { appVersion: 'Linux', userAgent: 'node' },
    };
  }
  vm.runInThisContext(katexCode, { filename: 'katex.min.js' });
  globalThis.katex = globalThis.katex || globalThis.window.katex;
  vm.runInThisContext(cmCode, { filename: 'tex-svg-cm.js' });
  globalThis.MathJaxCM = globalThis.MathJaxCM || globalThis.window.MathJaxCM;

  // Adapt liteDOM nodes produced by MathJaxCM into HTML strings when math-engine uses .outerHTML
  const cm = globalThis.MathJaxCM;
  const origTex2svg = cm.tex2svg.bind(cm);
  cm.tex2svg = (tex, opts) => {
    const node = origTex2svg(tex, opts);
    if (node && typeof node.outerHTML !== 'string') {
      const ser = cm._core?.adaptor?.outerHTML?.(node);
      if (typeof ser === 'string') {
        Object.defineProperty(node, 'outerHTML', { value: ser, configurable: true });
      }
    }
    return node;
  };
}

ensureDomRuntime();

test('normalizeTexCompat converts \\\\\\noalign{\\vspace{...}} cleanly', () => {
  const normalized = normalizeTexCompat(IMAGE2_FORMULA);
  assert.ok(!normalized.includes('\\noalign'), 'No \\noalign should remain');
  assert.ok(!normalized.includes('\\vspace'), 'No \\vspace should remain');
  assert.ok(normalized.includes('\\\\[0.05cm]'), '0.05cm spacing converted to \\\\[0.05cm]');
  assert.ok(normalized.includes('\\\\[0.2cm]'), '0.2cm spacing converted to \\\\[0.2cm]');
  assert.ok(normalized.includes('\\Si(1)'), '\\Si(1) preserved');
});

test('image(2) formula renders without error in KaTeX (HTML & MathML)', () => {
  setEngine(ENGINE_KATEX);
  const html = renderToString(IMAGE2_FORMULA, { throwOnError: true, displayMode: true });
  assert.ok(html.includes('katex'), 'KaTeX rendered output');
  assert.ok(!html.includes('katex-error'), 'No KaTeX error span');
  assert.ok(html.includes('Si'), 'Si operator rendered');
  assert.ok(!html.includes('noalign'), 'No literal \\noalign text rendered');
  assert.ok(!html.includes('vspace'), 'No literal \\vspace text rendered');

  const mml = renderToMathML(IMAGE2_FORMULA, { throwOnError: true, displayMode: true });
  assert.ok(mml.includes('<math'), 'KaTeX MathML output produced');
  assert.ok(!mml.includes('katex-error'), 'No KaTeX MathML error');
});

test('image(2) formula renders without error in MathJaxCM (SVG & MathML)', () => {
  setEngine(ENGINE_CM);
  const svg = renderToString(IMAGE2_FORMULA, { throwOnError: true, displayMode: true });
  assert.ok(svg.includes('<mjx-container'), 'MathJaxCM rendered container');
  assert.ok(!/<merror[\s>]/i.test(svg), 'No <merror> element in SVG');
  assert.ok(!svg.includes('data-mjx-error'), 'No data-mjx-error attribute');
  assert.ok(svg.includes('svg'), 'SVG rendered');

  const mml = renderToMathML(IMAGE2_FORMULA, { throwOnError: true, displayMode: true });
  assert.ok(mml.includes('<math'), 'MathJaxCM MathML output');
  assert.ok(!/<merror[\s>]/i.test(mml), 'No <merror> in MathML');
  assert.ok(mml.includes('>Si<'), 'Si operator rendered in MathML');
});

test('image(2) formula prepares cleanly in BusyTeX document builder', () => {
  const { texDocument } = buildBusyTexDocument(IMAGE2_FORMULA, { displayMode: true });
  assert.ok(texDocument.includes('\\providecommand{\\Si}{\\operatorname{Si}}'), 'BusyTeX defines \\Si');
  assert.ok(texDocument.includes('\\begin{aligned}'), 'BusyTeX includes formula');
});

test('BusyTeX document builder defines extensible arrows (\\xRightarrow etc.) and collapses blank lines in math mode', () => {
  const arrowFormula = String.raw`\xRightarrow{(1)} 0 \leq f(x^4 + f(x)) = 16x^{16}\Rightarrow`;
  const arrowDoc = buildBusyTexDocument(arrowFormula, { displayMode: true });
  assert.ok(arrowDoc.texDocument.includes('\\makeatletter'), 'Wraps arrow fill macros in \\makeatletter');
  assert.ok(arrowDoc.texDocument.includes('\\newcommand*{\\mg@Rightarrowfill@}{\\arrowfill@\\Relbar\\Relbar\\Rightarrow}'), 'Defines single-token fill helper for \\ext@arrow');
  assert.ok(arrowDoc.texDocument.includes('\\providecommand{\\xRightarrow}[2][]{\\ext@arrow 0359\\mg@Rightarrowfill@{#1}{#2}}'), 'Provides \\xRightarrow');
  assert.ok(arrowDoc.texDocument.includes('\\makeatother'), 'Closes \\makeatother');

  const multiArrowDoc = buildBusyTexDocument('\\xLeftarrow{a} + \\xLeftrightarrow[u]{o} + \\xhookrightarrow{h} + \\xmapsto{m} + \\xlongequal{e}', { displayMode: true });
  for (const cmd of ['\\xLeftarrow', '\\xLeftrightarrow', '\\xhookrightarrow', '\\xmapsto', '\\xlongequal']) {
    assert.ok(multiArrowDoc.texDocument.includes(`\\providecommand{${cmd}}`), `Provides ${cmd}`);
  }

  const multilineBlankFormula = '\\textstyle { \\displaystyle { ATB,BSI,36=x(x+y),(2), \n\n (1),(2)  x=6\\sqrt{\\frac{2}{5}},y=9\\frac{2}{5},\\frac{x}{y}=\\frac{2}{3} } }';
  const blankDoc = buildBusyTexDocument(multilineBlankFormula, { displayMode: true });
  assert.ok(!/\n[ \t]*\n/.test(blankDoc.processed), 'Collapses blank lines inside math expression');
  assert.ok(blankDoc.texDocument.includes('(1),(2)'), 'Preserves all tokens after collapsed blank line');

  const crlfAndParDoc = buildBusyTexDocument('a + b\r\n\r\n\\par c \\parallel d', { displayMode: true });
  assert.ok(!crlfAndParDoc.processed.includes('\r'), 'Normalizes CRLF');
  assert.ok(!/\n[ \t]*\n/.test(crlfAndParDoc.processed), 'Collapses CRLF blank lines');
  assert.ok(!/\\par(?![A-Za-z])/.test(crlfAndParDoc.processed), 'Strips standalone \\par');
  assert.ok(crlfAndParDoc.processed.includes('\\parallel'), 'Preserves \\parallel');

  const alignBlankDoc = buildBusyTexDocument('\\begin{aligned}\na &= 1\\\\\n\nb &= 2\n\\end{aligned}', { displayMode: true });
  assert.ok(!/\n[ \t]*\n/.test(alignBlankDoc.processed), 'Collapses blank lines in pure math environments');

  const commentEndDoc = buildBusyTexDocument('x^2 + 1 % trailing comment', { displayMode: true });
  assert.ok(commentEndDoc.texDocument.includes('$\\displaystyle x^2 + 1 % trailing comment\n$'), 'Adds newline before closing $ after trailing % comment');
});

test('KaTeX errors are always translated to Greek (thrown & soft modes)', () => {
  setEngine(ENGINE_KATEX);
  const invalidCases = [
    '\\foo',
    '\\frac{1}{',
    '\\left( x',
    '\\begin{aligned} a \\end{matrix}',
    '\\begin{array}{z} a \\end{array}',
    '\\sqrt',
    'a & b',
    'x^{a^b}^c',
    '\\textcolor{#zz}{x}',
    '\\rule{bad}{1cm}',
  ];

  for (const expr of invalidCases) {
    assert.throws(
      () => renderToString(expr, { throwOnError: true, displayMode: true }),
      err => {
        assert.match(err.message, /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek thrown message for "${expr}", got: ${err.message}`);
        assert.ok(!/^KaTeX parse error/i.test(err.message), `Should not start with English KaTeX prefix: ${err.message}`);
        return true;
      }
    );

    const softHtml = renderToString(expr, { throwOnError: false, displayMode: true });
    if (softHtml.includes('katex-error')) {
      const titleMatch = softHtml.match(/title="([^"]*)"/);
      assert.ok(titleMatch, `Expected title on katex-error for "${expr}"`);
      assert.match(titleMatch[1], /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek title tooltip for "${expr}", got: ${titleMatch[1]}`);
    }
  }
});

test('MathJaxCM errors are always translated to Greek (thrown & <merror>)', () => {
  setEngine(ENGINE_CM);
  const invalidCases = [
    '\\foo',
    '\\frac{1}{',
    '\\left( x',
    '\\begin{aligned} a \\end{matrix}',
    '\\begin{unknownenv} a \\end{unknownenv}',
    '\\sqrt',
    'x^a^b',
    'x_1_2',
    '\\begin{array}{z} a \\end{array}',
  ];

  for (const expr of invalidCases) {
    assert.throws(
      () => renderToString(expr, { throwOnError: true, displayMode: true }),
      err => {
        assert.match(err.message, /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek thrown message for "${expr}", got: ${err.message}`);
        assert.ok(!/Undefined control sequence|Extra close brace|Missing close brace|Double exponent|Mismatched/i.test(err.message), `Untranslated English error: ${err.message}`);
        return true;
      }
    );

    const softSvg = renderToString(expr, { throwOnError: false, displayMode: true });
    assert.match(softSvg, /<merror|<g data-mml-node="merror"/, `Expected merror in soft MathJaxCM output for "${expr}"`);
    assert.match(softSvg, /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek text inside SVG merror for "${expr}"`);
    assert.ok(!/Undefined control sequence|Extra close brace|Missing close brace|Double exponent/i.test(softSvg), `Found untranslated English in SVG for "${expr}"`);
  }
});

test('MathJax v3 (tex-svg-full.js + mathematica-mathjax-config.js) renders image(2) cleanly and shows Greek <merror>', async () => {
  const mjCfgCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-mathjax-config.js'), 'utf8');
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
  win.window = win;
  win.self = win;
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
    __mgTranslateLatexError: translateLatexErrorToGreek,
    navigator: win.navigator,
    console,
    setTimeout,
    clearTimeout,
    URL,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(mjCfgCode, sandbox);
  sandbox.MathJax = win.MathJax;
  vm.runInNewContext(mjCode, sandbox);
  await sandbox.MathJax.startup.promise;

  // 1. Render normalized image(2) formula via MathJax v3 (tex-svg-full)
  const compatFormula = normalizeTexCompat(IMAGE2_FORMULA);
  const svgEl = sandbox.MathJax.tex2svg(compatFormula, { display: true });
  const svgOut = svgEl.outerHTML;
  assert.ok(svgOut.includes('<mjx-container'), 'MathJax v3 produced SVG container');
  assert.ok(!/<merror[\s>]/i.test(svgOut), 'MathJax v3 must not produce <merror> for image(2) formula');
  assert.ok(!svgOut.includes('data-mjx-error'), 'MathJax v3 must not emit data-mjx-error');

  // 2. Render invalid LaTeX via MathJax v3 -> formatError must localize to Greek
  for (const bad of ['\\foo', '\\frac{1}{', '\\begin{aligned} a \\end{matrix}']) {
    const errSvgEl = sandbox.MathJax.tex2svg(bad, { display: true });
    const errOut = errSvgEl.outerHTML;
    assert.ok(/data-mml-node="merror"|data-mjx-error|<merror/i.test(errOut), `Expected merror/data-mjx-error SVG for "${bad}", got: ${errOut.slice(0, 600)}`);
    assert.match(errOut, /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek text in MathJax v3 error SVG for "${bad}", got: ${errOut.slice(0, 600)}`);
    assert.ok(!/Undefined control sequence|Missing close brace|Mismatched/i.test(errOut), `Found English text in MathJax v3 merror for "${bad}"`);
    assert.match(win.__mgLastLatexError?.greekMessage || '', /[\u0370-\u03FF\u1F00-\u1FFF]/);
  }
});

test('BusyTeX pdfLaTeX log errors are always translated to Greek with positions', () => {
  const sampleLogs = [
    {
      tex: 'x + \\foo + 1',
      log: '! Undefined control sequence.\nl.42 $x + \\foo\n              + 1$',
      expectPos: 4,
    },
    {
      tex: '\\begin{aligned} a \\end{matrix}',
      log: '! LaTeX Error: \\begin{aligned} on input line 32 ended by \\end{matrix}.\n\nSee the LaTeX manual...',
      expectPos: 18,
    },
    {
      tex: '\\frac{1}{2',
      log: '! Missing } inserted.\n<inserted text>\n}',
      expectPos: 10,
    },
    {
      tex: '\\begin{foo} x \\end{foo}',
      log: '! LaTeX Error: Environment foo undefined.',
      expectPos: 0,
    },
    {
      tex: '\\left( x',
      log: '! Missing \\right. inserted.',
    },
    {
      tex: 'x \\right)',
      log: '! Extra \\right.',
    },
    {
      tex: 'a & b',
      log: '! Extra alignment tab has been changed to \\cr.',
    },
    {
      tex: '\\hspace{bad}',
      log: '! Illegal unit of measure (pt inserted).',
    },
    {
      tex: '\\begin{array}{z} a \\end{array}',
      log: '! Package array Error: Illegal pream-token (z): `c\' used.',
    },
  ];

  for (const sample of sampleLogs) {
    const err = parseBusyTexLogError(sample.log, sample.tex);
    assert.match(err.message, /[\u0370-\u03FF\u1F00-\u1FFF]/, `Expected Greek BusyTeX error message, got: ${err.message}`);
    assert.equal(err.message, err.greekMessage, 'err.message matches err.greekMessage');
    if (typeof sample.expectPos === 'number') {
      assert.equal(err.position, sample.expectPos, `Expected position ${sample.expectPos} for "${sample.tex}"`);
    }
  }
});

test('translateLatexErrorToGreek avoids double prefix and extractLatexErrorPosition handles Greek & English', () => {
  const once = translateLatexErrorToGreek('Undefined control sequence \\foo');
  const twice = translateLatexErrorToGreek(once);
  assert.equal(once, twice, 'Translator should be idempotent');
  assert.match(once, /^Σφάλμα σύνταξης LaTeX: Άγνωστη εντολή LaTeX: \\foo/);

  assert.equal(extractLatexErrorPosition(new Error(once), 'a + \\foo'), 4);
  assert.equal(extractLatexErrorPosition({ message: once, rawMessage: 'Undefined control sequence \\foo', position: 4 }, 'a + \\foo'), 4);
});

test('MathJaxCM error positions point to the start of the error instead of defaulting to 0', () => {
  setEngine(ENGINE_CM);
  const cases = [
    { expr: 'x + \\foo + y', expectPos: 4 },
    { expr: '\\frac{1}{2} + \\frac', expectPos: 14 },
    { expr: '\\frac{1}{2} + \\frac{3}', expectPos: 14 },
    { expr: 'x + \\sqrt', expectPos: 4 },
    { expr: 'x + \\hat', expectPos: 4 },
    { expr: 'x^2 + y^a^b', expectPos: 9 },
    { expr: 'x_0 + x_1_2', expectPos: 9 },
    { expr: '{a} + b} + c', expectPos: 7 },
    { expr: '\\left(a\\right) + \\left( y', expectPos: 17 },
    { expr: 'x + y \\right)', expectPos: 6 },
    { expr: '\\begin{pmatrix}1\\end{pmatrix} + \\begin{aligned} a', expectPos: 32 },
    { expr: 'x + \\begin{aligned} a \\end{matrix}', expectPos: 22 },
    { expr: 'x + \\begin{unknown} a \\end{unknown}', expectPos: 4 },
    { expr: 'x + a & b', expectPos: 6 },
    { expr: '\\begin{array}{z} a \\end{array}', expectPos: 14 },
    { expr: 'x + y^', expectPos: 5 },
    { expr: 'x + y_', expectPos: 5 },
    { expr: 'x + \\rule{bad}{1cm}', expectPos: 4 },
    { expr: 'x + \\limits', expectPos: 4 },
    { expr: 'x + \\middle|', expectPos: 4 },
  ];

  for (const { expr, expectPos } of cases) {
    assert.throws(
      () => renderToString(expr, { throwOnError: true, displayMode: true }),
      err => {
        assert.equal(err.position, expectPos, `Expected error position ${expectPos} for "${expr}", got ${err.position} (${err.message})`);
        return true;
      }
    );
  }
});

test('BusyTeX log parser resolves mid-expression double scripts, extra tabs, and l.N context positions accurately', () => {
  const doubleSup = parseBusyTexLogError('! Double superscript.\nl.42 $\\displaystyle x^2 + y^3^\n                               4$', 'x^2 + y^3^4');
  assert.equal(doubleSup.position, 9);

  const extraTab = parseBusyTexLogError('! Extra alignment tab has been changed to \\cr.', 'a + b & c');
  assert.equal(extraTab.position, 6);

  const extraRight = parseBusyTexLogError('! Extra \\right.', 'a + b \\right)');
  assert.equal(extraRight.position, 6);
});

test('BusyTeX error jump resolves exact fault offsets across logcat wrappers, <argument>, multiline userStartLine, and avoids false 0', () => {
  // 1. BusyTeX logcat wrapper + <argument> inside align* with \end{align*} on l.N
  const alignSrc = '\\begin{align*}\na &= 1 \\\\\nb &= \\badcmd + 2\n\\end{align*}';
  const alignDoc = buildBusyTexDocument(alignSrc, { displayMode: true });
  const alignEndLine = alignDoc.userStartLine + 3;
  const alignLogcat = [
    '$ pdflatex -interaction=batchmode main.tex',
    'EXITCODE: 1',
    '',
    'TEXMFLOG:',
    '==',
    'MISSFONTLOG:',
    '==',
    'LOG:',
    '! Undefined control sequence.',
    '<recently read> \\badcmd ',
    '                        ',
    '<argument> a &= 1 \\\\',
    ' b &= \\badcmd ',
    '              + 2',
    `l.${alignEndLine} \\end{align*}`,
    '==',
    'STDOUT:',
    '==',
    'STDERR:',
    '======',
  ].join('\n');
  const alignErr = parseBusyTexLogError(alignLogcat, alignSrc, alignDoc);
  assert.equal(alignErr.position, alignSrc.indexOf('\\badcmd'));
  assert.equal(extractLatexErrorPosition(alignErr, alignSrc), alignSrc.indexOf('\\badcmd'));
  assert.match(alignErr.message, /\\badcmd/);

  // 2. \scalebox + \color[rgb] + trailing $ wrapper around error
  const wrappedSrc = 'x = \\frac{1}{2} + \\unknown';
  const wrappedDoc = buildBusyTexDocument(wrappedSrc, { scale: 1.2, textColor: '#ff0000' });
  const wrappedLog = [
    '! Undefined control sequence.',
    '<recently read> \\unknown ',
    `l.${wrappedDoc.userStartLine} \\scalebox{1.200}{{\\color[rgb]{1.000,0.000,0.000}$\\displaystyle x = \\frac {1}{2} + \\unknown$}}`,
  ].join('\n');
  const wrappedErr = parseBusyTexLogError(wrappedLog, wrappedSrc, wrappedDoc);
  assert.equal(wrappedErr.position, wrappedSrc.indexOf('\\unknown'));

  // 3. Missing $ inserted inside \text{a_b} with trailing $ on l.N
  const missingDollarSrc = 'a = 1 + \\text{bad_sub} + 2';
  const missingDollarLog = [
    '! Missing $ inserted.',
    '<inserted text> ',
    '                $',
    '<to be read again> ',
    '                   _',
    'l.42 $\\displaystyle a = 1 + \\text{bad_sub} + 2$',
  ].join('\n');
  const missingDollarErr = parseBusyTexLogError(missingDollarLog, missingDollarSrc);
  assert.equal(missingDollarErr.position, missingDollarSrc.indexOf('_'));

  // 4. Paragraph ended before \frac was complete with empty l.N before Emergency stop
  const runawaySrc = 'a + \\frac{1}{2';
  const runawayLog = [
    'Runaway argument?',
    '{1}{2 ',
    '! Paragraph ended before \\frac  was complete.',
    '<to be read again> ',
    '                   \\par ',
    'l.45 ',
    '     ',
    '! Emergency stop.',
  ].join('\n');
  const runawayErr = parseBusyTexLogError(runawayLog, runawaySrc);
  assert.equal(runawayErr.position, runawaySrc.indexOf('\\frac'));

  // 5. \begin{aligned} missing \end{aligned} ending at \end{document}
  const unclosedEnvSrc = 'x + \\begin{aligned} a + b';
  const unclosedEnvLog = '! LaTeX Error: \\begin{aligned} on input line 43 ended by \\end{document}.';
  const unclosedEnvErr = parseBusyTexLogError(unclosedEnvLog, unclosedEnvSrc);
  assert.equal(unclosedEnvErr.position, unclosedEnvSrc.indexOf('\\begin{aligned}'));

  // 6. Misplaced alignment tab character &
  const misplacedAmpSrc = 'a + b & c';
  const misplacedAmpLog = '! Misplaced alignment tab character &.\nl.42 $\\displaystyle a + b &';
  const misplacedAmpErr = parseBusyTexLogError(misplacedAmpLog, misplacedAmpSrc);
  assert.equal(misplacedAmpErr.position, misplacedAmpSrc.indexOf('&'));

  // 7. Multiline userStartLine disambiguates duplicate errors on later line
  const multiSrc = 'a + \\foo\nb + \\foo\nc + \\foo';
  const multiDoc = buildBusyTexDocument(multiSrc, { displayMode: true, textColor: '#112233' });
  const multiLog = [
    '! Undefined control sequence.',
    '<recently read> \\foo ',
    `l.${multiDoc.userStartLine + 2} c + \\foo$}`,
  ].join('\n');
  const multiErr = parseBusyTexLogError(multiLog, multiSrc, multiDoc);
  assert.equal(multiErr.position, multiSrc.lastIndexOf('\\foo'));

  // 8. Missing { inserted (e.g. \sqrt without brace or ^ followed by nothing/invalid)
  const missingOpenBraceSrc = 'a + x^ + b';
  const missingOpenBraceLog = '! Missing { inserted.\nl.42 $\\displaystyle a + x^ ';
  const missingOpenBraceErr = parseBusyTexLogError(missingOpenBraceLog, missingOpenBraceSrc);
  assert.equal(missingOpenBraceErr.position, missingOpenBraceSrc.indexOf('^'));

  // 9. Runtime/unlocatable BusyTeX errors return null rather than falsely jumping to 0
  assert.equal(extractLatexErrorPosition(new Error('BusyTeX runner timeout'), 'a + b'), null);
  const unlocatableErr = parseBusyTexLogError('! Emergency stop.\n<*> main.tex', 'a + b');
  assert.equal(extractLatexErrorPosition(unlocatableErr, 'a + b'), null);
});

