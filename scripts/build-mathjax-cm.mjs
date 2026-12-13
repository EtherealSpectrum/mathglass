import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { MathJaxModernFont } from '@mathjax/mathjax-modern-font/mjs/svg.js';
import { MathJaxNewcmFont } from '@mathjax/mathjax-newcm-font/mjs/svg.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'lib', 'mathjax-cm', 'tex-svg-cm.js');

const DYNAMIC_DIR = path.join(
  ROOT,
  'node_modules',
  '@mathjax',
  'mathjax-modern-font',
  'mjs',
  'svg',
  'dynamic'
);

const NCM_DYNAMIC_DIR = path.join(
  ROOT,
  'node_modules',
  '@mathjax',
  'mathjax-newcm-font',
  'mjs',
  'svg',
  'dynamic'
);

const dynamicFiles = fs
  .readdirSync(DYNAMIC_DIR)
  .filter(f => f.endsWith('.js'))
  .sort();

for (const f of dynamicFiles) {
  await import(pathToFileURL(path.join(DYNAMIC_DIR, f)).href);
}
for (const f of fs.readdirSync(NCM_DYNAMIC_DIR).filter(f => f.endsWith('.js')).sort()) {
  await import(pathToFileURL(path.join(NCM_DYNAMIC_DIR, f)).href);
}

const mmRef = new MathJaxModernFont();
for (const dyn of Object.values(MathJaxModernFont.dynamicFiles || {})) {
  if (dyn && typeof dyn.setup === 'function') {
    dyn.promise = Promise.resolve();
    dyn.setup(mmRef);
  }
}
const ncmRef = new MathJaxNewcmFont();
for (const dyn of Object.values(MathJaxNewcmFont.dynamicFiles || {})) {
  if (dyn && typeof dyn.setup === 'function') {
    dyn.promise = Promise.resolve();
    dyn.setup(ncmRef);
  }
}

const cmSkewPatches = [];
for (const variantName of Object.keys(mmRef.variant)) {
  const mmChars = mmRef.getVariant(variantName)?.chars || {};
  const ncmChars = ncmRef.getVariant(variantName)?.chars || {};
  for (const [k, mmData] of Object.entries(mmChars)) {
    const code = Number(k);
    const mmOpts = mmData?.[3];
    if (!mmOpts) continue;
    // Combining marks with w === 0 + dx + sk are normalized generically at runtime.
    if (mmData[2] === 0 && typeof mmOpts.dx === 'number' && typeof mmOpts.sk === 'number') {
      continue;
    }
    const ncmData = ncmChars[k];
    if (!ncmData || Math.abs((mmData[2] ?? 0) - (ncmData[2] ?? 0)) > 0.02) continue;
    const mmSk = typeof mmOpts.sk === 'number' ? mmOpts.sk : 0;
    const ncmSk = typeof ncmData[3]?.sk === 'number' ? ncmData[3].sk : null;
    if (Math.abs(mmSk - (ncmSk ?? 0)) > 0.0005) {
      cmSkewPatches.push([variantName, code, ncmSk]);
    }
  }
}

const dynamicImports = dynamicFiles
  .map(f => `import '@mathjax/mathjax-modern-font/mjs/svg/dynamic/${f}';`)
  .join('\n');

// All TeX packages from @mathjax/src matching MathJax v3 tex-svg-full (minus autoload/require/noundefined/texhtml)
const TEX_PACKAGES = [
  ['action/ActionConfiguration.js', 'ActionConfiguration'],
  ['ams/AmsConfiguration.js', 'AmsConfiguration'],
  ['amscd/AmsCdConfiguration.js', 'AmsCdConfiguration'],
  ['base/BaseConfiguration.js', 'BaseConfiguration'],
  ['bbox/BboxConfiguration.js', 'BboxConfiguration'],
  ['begingroup/BegingroupConfiguration.js', 'BegingroupConfiguration'],
  ['boldsymbol/BoldsymbolConfiguration.js', 'BoldsymbolConfiguration'],
  ['braket/BraketConfiguration.js', 'BraketConfiguration'],
  ['bussproofs/BussproofsConfiguration.js', 'BussproofsConfiguration'],
  ['cancel/CancelConfiguration.js', 'CancelConfiguration'],
  ['cases/CasesConfiguration.js', 'CasesConfiguration'],
  ['centernot/CenternotConfiguration.js', 'CenternotConfiguration'],
  ['color/ColorConfiguration.js', 'ColorConfiguration'],
  ['colortbl/ColortblConfiguration.js', 'ColortblConfiguration'],
  ['configmacros/ConfigMacrosConfiguration.js', 'ConfigMacrosConfiguration'],
  ['empheq/EmpheqConfiguration.js', 'EmpheqConfiguration'],
  ['enclose/EncloseConfiguration.js', 'EncloseConfiguration'],
  ['extpfeil/ExtpfeilConfiguration.js', 'ExtpfeilConfiguration'],
  ['fontsizev3/FontSizeV3Configuration.js', 'FontSizeV3Configuration'],
  ['gensymb/GensymbConfiguration.js', 'GensymbConfiguration'],
  ['html/HtmlConfiguration.js', 'HtmlConfiguration'],
  ['mathtools/MathtoolsConfiguration.js', 'MathtoolsConfiguration'],
  ['mhchem/MhchemConfiguration.js', 'MhchemConfiguration'],
  ['newcommand/NewcommandConfiguration.js', 'NewcommandConfiguration'],
  ['physics/PhysicsConfiguration.js', 'PhysicsConfiguration'],
  ['setoptions/SetOptionsConfiguration.js', 'SetOptionsConfiguration'],
  ['tagformat/TagFormatConfiguration.js', 'TagFormatConfiguration'],
  ['textcomp/TextcompConfiguration.js', 'TextcompConfiguration'],
  ['textmacros/TextMacrosConfiguration.js', 'TextMacrosConfiguration'],
  ['unicode/UnicodeConfiguration.js', 'UnicodeConfiguration'],
  ['units/UnitsConfiguration.js', 'UnitsConfiguration'],
  ['upgreek/UpgreekConfiguration.js', 'UpgreekConfiguration'],
  ['verb/VerbConfiguration.js', 'VerbConfiguration'],
];

const pkgImports = TEX_PACKAGES
  .map(([p, n]) => `import { ${n} } from '@mathjax/src/mjs/input/tex/${p}';`)
  .join('\n');
const pkgNames = TEX_PACKAGES.map(([, n]) => `${n}.name`).join(', ');

const entrySource = `
import { mathjax } from '@mathjax/src/mjs/mathjax.js';
import { TeX } from '@mathjax/src/mjs/input/tex.js';
import { SVG } from '@mathjax/src/mjs/output/svg.js';
import { browserAdaptor } from '@mathjax/src/mjs/adaptors/browserAdaptor.js';
import { liteAdaptor } from '@mathjax/src/mjs/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/mjs/handlers/html.js';
import { SerializedMmlVisitor } from '@mathjax/src/mjs/core/MmlTree/SerializedMmlVisitor.js';
import { STATE } from '@mathjax/src/mjs/core/MathItem.js';
import { Configuration } from '@mathjax/src/mjs/input/tex/Configuration.js';
import { HandlerType, ConfigurationType } from '@mathjax/src/mjs/input/tex/HandlerTypes.js';
import { CharacterMap } from '@mathjax/src/mjs/input/tex/TokenMap.js';
import ParseMethods from '@mathjax/src/mjs/input/tex/ParseMethods.js';
import { TexConstant } from '@mathjax/src/mjs/input/tex/TexConstants.js';
import { MathJaxModernFont } from '@mathjax/mathjax-modern-font/mjs/svg.js';
import { translateLatexErrorToGreek } from './js/core/errors.js';
${dynamicImports}
${pkgImports}

if (typeof globalThis !== 'undefined' && typeof globalThis.__mgTranslateLatexError !== 'function') {
  globalThis.__mgTranslateLatexError = translateLatexErrorToGreek;
}

new CharacterMap('mathglass-base-re-im-map', ParseMethods.mathchar0mi, {
  Re: ['\\u211C', { mathvariant: TexConstant.Variant.NORMAL }],
  Im: ['\\u2111', { mathvariant: TexConstant.Variant.NORMAL }],
});

const MathglassBaseReImConfiguration = Configuration.create('mathglass-base-re-im', {
  [ConfigurationType.HANDLER]: {
    [HandlerType.MACRO]: ['mathglass-base-re-im-map'],
  },
  priority: 1,
});

const hasRealDom =
  typeof document !== 'undefined' &&
  typeof document.createElement === 'function' &&
  typeof document.createElementNS === 'function' &&
  typeof document.createTextNode === 'function';

const adaptor = hasRealDom ? browserAdaptor() : liteAdaptor();
RegisterHTMLHandler(adaptor);

const tex = new TeX({
  packages: [${pkgNames}, MathglassBaseReImConfiguration.name],
  inlineMath: [['$', '$'], ['[tex]', '[/tex]']],
  displayMath: [['$$', '$$']],
  processEscapes: true,
  macros: {
    rot: '\\\\operatorname{rot}',
    erf: '\\\\operatorname{erf}',
    grad: '\\\\operatorname{grad}',
    Si: '\\\\operatorname{Si}',
    Ci: '\\\\operatorname{Ci}',
    Ei: '\\\\operatorname{Ei}',
    Li: '\\\\operatorname{Li}',
    sgn: '\\\\operatorname{sgn}',
    tg: '\\\\operatorname{tg}',
    ctg: '\\\\operatorname{ctg}',
    arctg: '\\\\operatorname{arctg}',
    arcctg: '\\\\operatorname{arcctg}',
    htmlClass: ['\\\\class{#1}{#2}', 2],
  },
  formatError(jax, err) {
    const rawMessage = err?.message || String(err || 'LaTeX syntax error');
    const greekMessage = translateLatexErrorToGreek(rawMessage);
    const info = {
      rawMessage,
      message: greekMessage,
      greekMessage,
      id: err?.id || '',
      args: err?.args || [],
    };
    if (typeof window !== 'undefined') {
      window.__mgLastLatexError = info;
    }
    if (typeof globalThis !== 'undefined') {
      globalThis.__mgLastLatexError = info;
    }
    const localized = (err && typeof err === 'object')
      ? Object.assign(Object.create(Object.getPrototypeOf(err)), err, { message: greekMessage })
      : { message: greekMessage };
    return jax.formatError(localized);
  },
});

const font = new MathJaxModernFont();
for (const dyn of Object.values(MathJaxModernFont.dynamicFiles || {})) {
  if (dyn && typeof dyn.setup === 'function') {
    dyn.promise = Promise.resolve();
    dyn.setup(font);
  }
}

// Fix upstream MathJaxModernFont v4 accent metrics:
// 1. Combining marks (w === 0 with dx & sk) embed an asymmetric skew offset in both dx and sk,
//    pushing \\vec, \\dddot, etc. past the right edge of single characters.
// 2. Many base glyphs carry corrupted sk values relative to New Computer Modern.
for (const vName of Object.keys(font.variant)) {
  const chars = font.getVariant(vName)?.chars;
  if (!chars) continue;
  for (const data of Object.values(chars)) {
    const opts = data?.[3];
    if (data?.[2] === 0 && opts && typeof opts.dx === 'number' && typeof opts.sk === 'number') {
      opts.dx = Number((opts.dx - opts.sk).toFixed(3));
      delete opts.sk;
    }
  }
}
const CM_SKEW_PATCHES = ${JSON.stringify(cmSkewPatches)};
for (const [vName, code, ncmSk] of CM_SKEW_PATCHES) {
  const data = font.getVariant(vName)?.chars?.[code];
  if (data?.[3]) {
    if (typeof ncmSk === 'number') data[3].sk = ncmSk;
    else delete data[3].sk;
  }
}

const svg = new SVG({
  fontData: font,
  fontCache: 'none',
  mtextInheritFont: true,
  merrorInheritFont: true,
});

const mjDoc = mathjax.document(hasRealDom ? document : '', {
  InputJax: tex,
  OutputJax: svg,
});

const mmlVisitor = new SerializedMmlVisitor();

function sanitizeStyleCss(css) {
  return String(css || '').replace(/@media[^{]*\{[^}]*\[object Object\][^}]*\}/g, '');
}

let cachedSheetCss = null;
function buildStylesheetElement(targetDoc) {
  const sheet = svg.styleSheet(mjDoc);
  const rawCss = hasRealDom ? (sheet?.textContent || '') : adaptor.textContent(sheet);
  const cleanCss = sanitizeStyleCss(rawCss);
  cachedSheetCss = cleanCss;
  if (targetDoc && typeof targetDoc.createElement === 'function') {
    const el = targetDoc.createElement('style');
    el.id = 'MJX-CM-SVG-styles';
    el.textContent = cleanCss;
    return el;
  }
  if (sheet) {
    if (hasRealDom) {
      sheet.id = 'MJX-CM-SVG-styles';
      sheet.textContent = cleanCss;
    } else {
      adaptor.setAttribute(sheet, 'id', 'MJX-CM-SVG-styles');
      adaptor.innerHTML(sheet, cleanCss);
      if (!('textContent' in sheet)) {
        Object.defineProperty(sheet, 'textContent', {
          get() { return adaptor.textContent(sheet); },
          configurable: true,
        });
      }
    }
  }
  return sheet;
}

function ensureStylesheetMounted() {
  if (!hasRealDom) return;
  if (document.getElementById('MJX-CM-SVG-styles')) return;
  const head = document.head || document.documentElement;
  if (!head) return;
  const el = buildStylesheetElement(document);
  if (el) head.appendChild(el);
}

const api = {
  version: '4.1.3-cm',
  fontName: 'MathJaxModern',
  tex2svg(src, opts = {}) {
    ensureStylesheetMounted();
    const node = mjDoc.convert(String(src ?? ''), { display: opts?.display !== false });
    if (!hasRealDom && node && typeof node === 'object' && !('outerHTML' in node)) {
      Object.defineProperty(node, 'outerHTML', {
        get() { return adaptor.outerHTML(node); },
        configurable: true,
      });
    }
    return node;
  },
  tex2mml(src, opts = {}) {
    const mml = mjDoc.convert(String(src ?? ''), {
      display: opts?.display !== false,
      end: STATE.CONVERT,
    });
    return mmlVisitor.visitTree(mml);
  },
  svgStylesheet() {
    return buildStylesheetElement(hasRealDom ? document : null);
  },
  getStylesheetCss() {
    if (cachedSheetCss === null) {
      buildStylesheetElement(null);
    }
    return cachedSheetCss || '';
  },
  startup: { promise: Promise.resolve() },
};

if (hasRealDom) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureStylesheetMounted, { once: true });
  } else {
    ensureStylesheetMounted();
  }
}

if (typeof window !== 'undefined') {
  window.MathJaxCM = api;
}
if (typeof globalThis !== 'undefined') {
  globalThis.MathJaxCM = api;
}
`;

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

await build({
  stdin: {
    contents: entrySource,
    resolveDir: ROOT,
    loader: 'js',
  },
  bundle: true,
  minify: true,
  format: 'iife',
  outfile: OUT_FILE,
  legalComments: 'none',
});

const sizeKb = Math.round(fs.statSync(OUT_FILE).size / 1024);
console.log(`Built ${path.relative(ROOT, OUT_FILE)} (${sizeKb} KB) with ${dynamicFiles.length} dynamic font tables.`);
