import { hasTikzPicture, isPureTikzDocument, splitTikzSegments, renderTikzToSvg } from './tikz/index.js';
import { translateLatexErrorToGreek, extractLatexErrorPosition } from './errors.js';
import { renderBusyTexAtlasMarkup } from './busytex-toolbar-atlas.js';

export const ENGINE_LATEX = 'latex';
export const ENGINE_CLASSIC = 'classic';
export const ENGINE_KATEX = 'katex';
export const ENGINE_CM = 'cm';
export const ENGINE_BUSYTEX = 'busytex';
export const VALID_ENGINES = [ENGINE_LATEX, ENGINE_CLASSIC, ENGINE_KATEX, ENGINE_CM, ENGINE_BUSYTEX];
export const BUSYTEX_FALLBACK_NONE = 'none';
export const VALID_BUSYTEX_FALLBACKS = [BUSYTEX_FALLBACK_NONE, ENGINE_CLASSIC, ENGINE_LATEX, ENGINE_KATEX, ENGINE_CM];

const CLASSIC_MATHJAX_CSS =
  'mjx-container[jax="SVG"][data-mg-engine="classic"]{font-size:1em;letter-spacing:0;}' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg{shape-rendering:geometricPrecision;}' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg g > path,' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg g > use{stroke-width:22;stroke-linejoin:round;paint-order:stroke fill;}' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg g[data-mml-node="merror"] path{stroke-width:0;}' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg rect{stroke:none;}' +
  'mjx-container[jax="SVG"][data-mg-engine="classic"] svg text{font-family:"Latin Modern Roman","CMU Serif","Computer Modern",Georgia,serif;}';

const CM_MATHJAX_CSS =
  'mjx-container[jax="SVG"][data-mg-engine="cm"] svg{shape-rendering:geometricPrecision;}' +
  'mjx-container[jax="SVG"][data-mg-engine="cm"] svg text{font-family:"Latin Modern Roman","CMU Serif","Computer Modern",Georgia,serif;}';

const FALLBACK_MATHJAX_CSS =
  'mjx-container[jax="SVG"]{direction:ltr;display:inline-block;}' +
  'mjx-container[jax="SVG"]>svg{overflow:visible;min-height:1px;min-width:1px;}' +
  'mjx-container[jax="SVG"][display="true"]{display:block;text-align:center;margin:0.8em 0;}' +
  'mjx-container[jax="SVG"][display="true"][data-fleqn="true"]{text-align:left;}' +
  'mjx-container[jax="SVG"] g[data-mml-node="merror"]>g{fill:currentColor;stroke:currentColor;}' +
  'mjx-container[jax="SVG"] g[data-mml-node="merror"]>rect[data-background]{fill:rgba(248,113,113,0.16);stroke:none;}' +
  CLASSIC_MATHJAX_CSS +
  CM_MATHJAX_CSS;

// Antistoixish syntax μεταξυ LaTeX (MathJax) και KaTeX για εντολές που διαφέρουν (P1-CRIT-01 & P2-FUNC-03)
export const ENGINE_SYNTAX_PAIRS = [
  { latex: '\\text{ø}', katex: '\\text{\\o}' },
  { latex: '\\text{Ø}', katex: '\\text{\\O}' },
  { latex: '\\text{ß}', katex: '\\text{\\ss}' },
  { latex: '\\text{æ}', katex: '\\text{\\ae}' },
  { latex: '\\text{Æ}', katex: '\\text{\\AE}' },
  { latex: '\\text{œ}', katex: '\\text{\\oe}' },
  { latex: '\\text{Œ}', katex: '\\text{\\OE}' },
  { latex: '\\text{£}', katex: '\\pounds' },
  { latex: '\\text{¶}', katex: '\\P' },
  { latex: '\\text{©}', katex: '\\copyright' },
];

let activeEngine = ENGINE_CM;
let activeBusyTexFallback = BUSYTEX_FALLBACK_NONE;

export function normalizeEngine(engine) {
  if (engine === ENGINE_KATEX) return ENGINE_KATEX;
  if (engine === ENGINE_CLASSIC) return ENGINE_CLASSIC;
  if (engine === ENGINE_CM) return ENGINE_CM;
  if (engine === ENGINE_BUSYTEX) return ENGINE_BUSYTEX;
  return ENGINE_LATEX;
}

export function normalizeBusyTexFallbackEngine(engine) {
  if (engine === BUSYTEX_FALLBACK_NONE || engine === 'off' || engine === false) return BUSYTEX_FALLBACK_NONE;
  if (engine === ENGINE_LATEX) return ENGINE_LATEX;
  if (engine === ENGINE_KATEX) return ENGINE_KATEX;
  if (engine === ENGINE_CM) return ENGINE_CM;
  return ENGINE_CLASSIC;
}

export function getEngine() {
  return activeEngine;
}

export function setEngine(engine) {
  activeEngine = normalizeEngine(engine);
  if (typeof globalThis !== 'undefined') {
    globalThis.__mgMathEngine = activeEngine;
  }
  return activeEngine;
}

export function getBusyTexFallbackEngine() {
  return activeBusyTexFallback;
}

export function setBusyTexFallbackEngine(engine) {
  activeBusyTexFallback = normalizeBusyTexFallbackEngine(engine);
  if (typeof globalThis !== 'undefined') {
    globalThis.__mgBusyTexFallbackEngine = activeBusyTexFallback;
  }
  return activeBusyTexFallback;
}

function getMathJaxApi() {
  if (typeof window !== 'undefined' && window.MathJax && typeof window.MathJax.tex2svg === 'function') {
    return window.MathJax;
  }
  if (typeof globalThis !== 'undefined' && globalThis.MathJax && typeof globalThis.MathJax.tex2svg === 'function') {
    return globalThis.MathJax;
  }
  return null;
}

function getMathJaxCmApi() {
  if (typeof window !== 'undefined' && window.MathJaxCM && typeof window.MathJaxCM.tex2svg === 'function') {
    return window.MathJaxCM;
  }
  if (typeof globalThis !== 'undefined' && globalThis.MathJaxCM && typeof globalThis.MathJaxCM.tex2svg === 'function') {
    return globalThis.MathJaxCM;
  }
  return null;
}

function getKaTeXApi() {
  if (typeof window !== 'undefined' && window.katex && typeof window.katex.renderToString === 'function') {
    return window.katex;
  }
  if (typeof globalThis !== 'undefined' && globalThis.katex && typeof globalThis.katex.renderToString === 'function') {
    return globalThis.katex;
  }
  return null;
}

function resolveRenderEngine(options) {
  if (options && VALID_ENGINES.includes(options.engine)) {
    return options.engine;
  }
  return activeEngine;
}

function estimateErrorPosition(errInfo, tex) {
  const msg = String(errInfo?.rawMessage || errInfo?.message || '');
  const src = String(tex || '');
  if (!src) return 0;

  if (errInfo?.id === 'MissingCloseBrace' || /Missing close brace|Λείπει κλείσιμο αγκίστρου/i.test(msg)) {
    return src.length;
  }
  const undefMatch =
    msg.match(/Undefined control sequence:?\s*(\\[A-Za-z@]+|\\.)/i) ||
    msg.match(/Άγνωστη εντολή LaTeX:\s*(\\[A-Za-z@]+|\\.)/);
  if (undefMatch) {
    const idx = src.indexOf(undefMatch[1]);
    if (idx !== -1) return idx;
  }
  const envEndMatch =
    msg.match(/\\begin\{[^}]+\}\s+(?:ended with|έκλεισε με)\s+(\\end\{[^}]+\})/i);
  if (envEndMatch) {
    const idx = src.indexOf(envEndMatch[1]);
    if (idx !== -1) return idx;
  }
  const unknownEnvMatch =
    msg.match(/Unknown environment\s+'([^']+)'/i) ||
    msg.match(/Άγνωστο περιβάλλον LaTeX:\s*«([^»]+)»/);
  if (unknownEnvMatch) {
    const idx = src.indexOf(`\\begin{${unknownEnvMatch[1]}}`);
    if (idx !== -1) return idx;
  }
  return 0;
}

/**
 * Translates KaTeX/LaTeX command fragments inside a snippet so it renders and inserts cleanly
 * under the selected engine (`'latex'` MathJax or `'katex'` KaTeX).
 * @param {string} str
 * @param {'latex' | 'katex'} [engine=activeEngine]
 * @returns {string}
 */
export function translateCommandForEngine(str, engine = activeEngine) {
  if (typeof str !== 'string' || !str) return str;
  const eng = normalizeEngine(engine);
  let out = str;
  if (eng === ENGINE_KATEX) {
    for (const pair of ENGINE_SYNTAX_PAIRS) {
      if (out.includes(pair.latex)) {
        out = out.split(pair.latex).join(pair.katex);
      }
    }
    return out;
  }
  for (const pair of ENGINE_SYNTAX_PAIRS) {
    if (out.includes(pair.katex)) {
      // Avoid replacing \P inside longer commands like \Pi, \Phi, \Psi, \Pr
      if (pair.katex === '\\P') {
        out = out.replace(/\\P(?![A-Za-z])/g, pair.latex);
      } else if (pair.katex === '\\pounds') {
        out = out.replace(/\\pounds(?![A-Za-z])/g, pair.latex);
      } else if (pair.katex === '\\copyright') {
        out = out.replace(/\\copyright(?![A-Za-z])/g, pair.latex);
      } else {
        out = out.split(pair.katex).join(pair.latex);
      }
    }
  }
  return out;
}

/**
 * Resolves a toolbar/autocomplete/keyboard descriptor object for the active engine.
 * Preserves non-engine properties untouched while switching syntax fields dynamically.
 * @template {Record<string, any>} T
 * @param {T} item
 * @param {'latex' | 'katex'} [engine=activeEngine]
 * @returns {T}
 */
export function resolveItemForEngine(item, engine = activeEngine) {
  if (!item || typeof item !== 'object') return item;
  const eng = normalizeEngine(engine);
  const isKatex = eng === ENGINE_KATEX;

  const next = { ...item };
  if (isKatex) {
    if (item.katexRender !== undefined) next.render = item.katexRender;
    else if (typeof item.render === 'string') next.render = translateCommandForEngine(item.render, eng);

    if (item.katexBefore !== undefined) next.before = item.katexBefore;
    else if (typeof item.before === 'string') next.before = translateCommandForEngine(item.before, eng);

    if (item.katexAfter !== undefined) next.after = item.katexAfter;
    else if (typeof item.after === 'string') next.after = translateCommandForEngine(item.after, eng);

    if (item.katexTex !== undefined) next.tex = item.katexTex;
    else if (typeof item.tex === 'string') next.tex = translateCommandForEngine(item.tex, eng);

    if (item.katexCmd !== undefined) next.cmd = item.katexCmd;
    else if (typeof item.cmd === 'string') next.cmd = translateCommandForEngine(item.cmd, eng);

    if (item.katexIns !== undefined) next.ins = item.katexIns;
    else if (typeof item.ins === 'string') next.ins = translateCommandForEngine(item.ins, eng);
  } else {
    if (item.latexRender !== undefined) next.render = item.latexRender;
    else if (typeof item.render === 'string') next.render = translateCommandForEngine(item.render, eng);

    if (item.latexBefore !== undefined) next.before = item.latexBefore;
    else if (typeof item.before === 'string') next.before = translateCommandForEngine(item.before, eng);

    if (item.latexAfter !== undefined) next.after = item.latexAfter;
    else if (typeof item.after === 'string') next.after = translateCommandForEngine(item.after, eng);

    if (item.latexTex !== undefined) next.tex = item.latexTex;
    else if (typeof item.tex === 'string') next.tex = translateCommandForEngine(item.tex, eng);

    if (item.latexCmd !== undefined) next.cmd = item.latexCmd;
    else if (typeof item.cmd === 'string') next.cmd = translateCommandForEngine(item.cmd, eng);

    if (item.latexIns !== undefined) next.ins = item.latexIns;
    else if (typeof item.ins === 'string') next.ins = translateCommandForEngine(item.ins, eng);
  }
  return next;
}

export function isEngineReady(engine = activeEngine) {
  const eng = normalizeEngine(engine);
  if (eng === ENGINE_KATEX) return Boolean(getKaTeXApi());
  if (eng === ENGINE_CM) return Boolean(getMathJaxCmApi() || getMathJaxApi());
  return Boolean(getMathJaxApi());
}

const KATEX_MACROS = {
  '\\rot': '\\operatorname{rot}',
  '\\grad': '\\operatorname{grad}',
  '\\erf': '\\operatorname{erf}',
  '\\Si': '\\operatorname{Si}',
  '\\Ci': '\\operatorname{Ci}',
  '\\Ei': '\\operatorname{Ei}',
  '\\Li': '\\operatorname{Li}',
  '\\sgn': '\\operatorname{sgn}',
  '\\arccot': '\\operatorname{arccot}',
  '\\arcsec': '\\operatorname{arcsec}',
  '\\arccsc': '\\operatorname{arccsc}',
  '\\sech': '\\operatorname{sech}',
  '\\csch': '\\operatorname{csch}',
  '\\mbox': '\\text{#1}',
};

export function normalizeTexCompat(tex) {
  let out = String(tex ?? '');
  if (!out) return out;
  if (!out.includes('\\noalign') && !out.includes('\\vspace')) return out;

  // Μετατροπή \\\noalign{\vspace{dim}} / \cr\noalign{\vspace{dim}} κ.λπ. σε \\[dim]
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}\s*\}/g,
    (_m, br, dim) => `${br}[${dim.trim()}]`
  );
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\vskip\s*([^{}\s]+)\s*\}/g,
    '$1[$2]'
  );
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\(smallskip|medskip|bigskip)\s*\}/g,
    (_m, br, kind) => `${br}[${kind === 'smallskip' ? '3pt' : kind === 'medskip' ? '6pt' : '12pt'}]`
  );
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}/g,
    (_m, br, dim) => `${br}[${dim.trim()}]`
  );

  // Μεμονωμένα \noalign{\vspace{...}} / \vspace{...} εκτός αλλαγής γραμμής
  out = out.replace(
    /\\noalign\s*\{\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}\s*\}/g,
    (_m, dim) => `\\rule{0pt}{${dim.trim()}}`
  );
  out = out.replace(
    /\\noalign\s*\{\s*\\vskip\s*([^{}\s]+)\s*\}/g,
    (_m, dim) => `\\rule{0pt}{${dim.trim()}}`
  );
  out = out.replace(
    /\\noalign\s*\{\s*\\(smallskip|medskip|bigskip)\s*\}/g,
    (_m, kind) => `\\rule{0pt}{${kind === 'smallskip' ? '3pt' : kind === 'medskip' ? '6pt' : '12pt'}}`
  );
  out = out.replace(
    /\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}/g,
    (_m, dim) => `\\rule{0pt}{${dim.trim()}}`
  );

  return out;
}

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function localizeKatexErrorHtml(html) {
  if (typeof html !== 'string' || !html.includes('katex-error')) return html;
  return html.replace(/(<span\b[^>]*class="katex-error"[^>]*\btitle=")([^"]*)(")/gi, (_m, p1, rawTitle, p3) => {
    const greek = translateLatexErrorToGreek(unescapeHtmlAttr(rawTitle));
    return `${p1}${escapeHtmlAttr(greek)}${p3}`;
  });
}

function localizeThrownLatexError(err, rawSource) {
  const rawMsg = err?.rawMessage || (err instanceof Error ? err.message : String(err ?? ''));
  const greekMsg = translateLatexErrorToGreek(err);
  const pos = extractLatexErrorPosition(err, rawSource);
  if (err && typeof err === 'object') {
    if (!err.rawMessage) err.rawMessage = rawMsg;
    err.greekMessage = greekMsg;
    if (pos !== null && (typeof err.position !== 'number' || Number.isNaN(err.position))) {
      err.position = pos;
    }
    try { err.message = greekMsg; } catch { }
    return err;
  }
  const wrapped = new Error(greekMsg);
  wrapped.rawMessage = rawMsg;
  wrapped.greekMessage = greekMsg;
  if (pos !== null) wrapped.position = pos;
  return wrapped;
}

function readLastCapturedLatexError() {
  if (typeof window !== 'undefined' && window.__mgLastLatexError) {
    return window.__mgLastLatexError;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__mgLastLatexError) {
    return globalThis.__mgLastLatexError;
  }
  return null;
}

function clearLastCapturedLatexError() {
  if (typeof window !== 'undefined') {
    window.__mgLastLatexError = null;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.__mgLastLatexError = null;
  }
}

export function renderToString(tex, options = {}) {
  const eng = resolveRenderEngine(options);
  const {
    displayMode = true,
    throwOnError = false,
    fleqn = false,
    errorColor = null,
  } = options || {};

  const rawInput = String(tex ?? '');

  if (hasTikzPicture(rawInput)) {
    const segments = splitTikzSegments(rawInput);
    const pureTikz = isPureTikzDocument(rawInput);
    const parts = [];
    for (const seg of segments) {
      if (seg.type === 'tikz') {
        const res = renderTikzToSvg(seg.raw, { inkColor: 'currentColor' });
        if (res?.svgMarkup) {
          parts.push(`<span class="mg-tikz-diagram">${res.svgMarkup}</span>`);
        } else if (throwOnError) {
          throw new Error('Μη έγκυρο διάγραμμα TikZ.');
        }
      } else if (seg.content) {
        parts.push(renderToString(seg.content, { ...options, displayMode: Boolean(displayMode) }));
      }
    }
    if (parts.length > 0) {
      const dispAttr = displayMode ? 'true' : 'false';
      const fleqnAttr = fleqn ? ' data-fleqn="true"' : '';
      return `<span class="mg-tikz-host" data-display="${dispAttr}" data-pure-tikz="${pureTikz ? '1' : '0'}"${fleqnAttr}>${parts.join('')}</span>`;
    }
    if (throwOnError) {
      throw new Error('Μη έγκυρο διάγραμμα TikZ.');
    }
  }

  const input = normalizeTexCompat(rawInput);

  if (eng === ENGINE_BUSYTEX && options?.symbolAtlas && !displayMode) {
    const atlasHtml = renderBusyTexAtlasMarkup(input, rawInput);
    if (atlasHtml) return atlasHtml;
  }

  if (eng === ENGINE_KATEX) {
    const kx = getKaTeXApi();
    if (!kx) {
      throw new Error('Η μηχανή απόδοσης KaTeX δεν έχει αρχικοποιηθεί.');
    }
    let html;
    try {
      html = kx.renderToString(input, {
        displayMode: Boolean(displayMode),
        throwOnError: Boolean(throwOnError),
        fleqn: Boolean(fleqn),
        errorColor: errorColor || '#cc0000',
        macros: KATEX_MACROS,
        strict: false,
        trust: false,
      });
    } catch (err) {
      throw localizeThrownLatexError(err, rawInput);
    }
    if (!throwOnError) {
      html = localizeKatexErrorHtml(html);
    }
    if (fleqn && typeof html === 'string' && !html.includes('data-fleqn')) {
      return html.replace(/^<span class="katex-display"/, '<span class="katex-display" data-fleqn="true"');
    }
    return html;
  }

  const useCm = eng === ENGINE_CM;
  const mj = useCm ? (getMathJaxCmApi() || getMathJaxApi()) : getMathJaxApi();
  if (!mj) {
    throw new Error(
      useCm
        ? 'Η μηχανή απόδοσης Computer Modern δεν έχει αρχικοποιηθεί.'
        : 'Η μηχανή απόδοσης MathJax δεν έχει αρχικοποιηθεί.'
    );
  }

  clearLastCapturedLatexError();

  const container = mj.tex2svg(input, { display: Boolean(displayMode) });
  const captured = readLastCapturedLatexError();
  const hasMerror = Boolean(
    container?.querySelector?.('[data-mml-node="merror"], mjx-merror') ||
    /data-mml-node="merror"|mjx-merror/i.test(container?.outerHTML || '')
  );

  if (throwOnError && (captured || hasMerror)) {
    const errText = translateLatexErrorToGreek(captured?.greekMessage || captured?.message || 'Μη έγκυρη σύνταξη LaTeX.');
    const err = new Error(errText);
    if (captured?.rawMessage) err.rawMessage = captured.rawMessage;
    err.greekMessage = errText;
    if (captured?.id) err.id = captured.id;
    err.position = estimateErrorPosition(captured, rawInput);
    throw err;
  }

  if ((eng === ENGINE_CLASSIC || eng === ENGINE_CM || eng === ENGINE_BUSYTEX) && container?.setAttribute) {
    container.setAttribute('data-mg-engine', eng === ENGINE_BUSYTEX ? ENGINE_CLASSIC : eng);
  }

  if (fleqn && container?.setAttribute) {
    container.setAttribute('data-fleqn', 'true');
  }

  if (hasMerror && errorColor && container?.querySelectorAll) {
    container.querySelectorAll('g[data-mml-node="merror"] > g').forEach(g => {
      g.setAttribute('fill', errorColor);
      g.setAttribute('stroke', errorColor);
    });
  }

  return container?.outerHTML || '';
}

export function render(tex, targetEl, options = {}) {
  if (!targetEl) return;
  const html = renderToString(tex, options);
  targetEl.innerHTML = html;
}

export function renderToMathML(tex, options = {}) {
  const eng = resolveRenderEngine(options);
  const rawInput = String(tex ?? '');
  const input = normalizeTexCompat(rawInput);

  if (eng === ENGINE_KATEX) {
    const kx = getKaTeXApi();
    if (!kx) {
      throw new Error('Η μετατροπή MathML (KaTeX) δεν είναι διαθέσιμη.');
    }
    let html;
    try {
      html = kx.renderToString(input, {
        displayMode: options?.displayMode !== false,
        throwOnError: Boolean(options?.throwOnError),
        output: 'mathml',
        macros: KATEX_MACROS,
        strict: false,
        trust: false,
      });
    } catch (err) {
      throw localizeThrownLatexError(err, rawInput);
    }
    const m = html.match(/<math[\s\S]*?<\/math>/);
    return m ? m[0] : html;
  }

  const useCm = eng === ENGINE_CM;
  const mj = useCm ? (getMathJaxCmApi() || getMathJaxApi()) : getMathJaxApi();
  if (!mj || typeof mj.tex2mml !== 'function') {
    throw new Error(
      useCm
        ? 'Η μετατροπή MathML (Computer Modern) δεν είναι διαθέσιμη.'
        : 'Η μετατροπή MathML (MathJax) δεν είναι διαθέσιμη.'
    );
  }

  clearLastCapturedLatexError();

  const mml = mj.tex2mml(input, { display: options?.displayMode !== false });
  const captured = readLastCapturedLatexError();
  if (options?.throwOnError && (captured || /<merror[\s>]/i.test(mml))) {
    const errText = translateLatexErrorToGreek(captured?.greekMessage || captured?.message || 'Μη έγκυρη σύνταξη LaTeX.');
    const err = new Error(errText);
    if (captured?.rawMessage) err.rawMessage = captured.rawMessage;
    err.greekMessage = errText;
    if (captured?.id) err.id = captured.id;
    err.position = estimateErrorPosition(captured, rawInput);
    throw err;
  }
  return mml;
}

export function getMathJaxCss(engine = activeEngine) {
  const eng = normalizeEngine(engine);
  if (eng === ENGINE_CM) {
    if (typeof document !== 'undefined') {
      const cmEl = document.getElementById('MJX-CM-SVG-styles');
      if (cmEl?.textContent) return `${cmEl.textContent}\n${CM_MATHJAX_CSS}`;
    }
    const cm = getMathJaxCmApi();
    try {
      const rawCss = cm?.getStylesheetCss?.() || cm?.svgStylesheet?.()?.textContent;
      if (rawCss) return `${rawCss}\n${CM_MATHJAX_CSS}`;
    } catch { }
    return FALLBACK_MATHJAX_CSS;
  }
  if (typeof document !== 'undefined') {
    const el = document.getElementById('MJX-SVG-styles');
    if (el?.textContent) return `${el.textContent}\n${CLASSIC_MATHJAX_CSS}\n${CM_MATHJAX_CSS}`;
  }
  const mj = getMathJaxApi();
  try {
    const sheet = mj?.svgStylesheet?.();
    if (sheet?.textContent) return `${sheet.textContent}\n${CLASSIC_MATHJAX_CSS}\n${CM_MATHJAX_CSS}`;
  } catch { }
  return FALLBACK_MATHJAX_CSS;
}

export const mathEngine = {
  ENGINE_LATEX,
  ENGINE_CLASSIC,
  ENGINE_KATEX,
  ENGINE_CM,
  ENGINE_BUSYTEX,
  BUSYTEX_FALLBACK_NONE,
  VALID_BUSYTEX_FALLBACKS,
  normalizeEngine,
  normalizeBusyTexFallbackEngine,
  normalizeTexCompat,
  getEngine,
  setEngine,
  getBusyTexFallbackEngine,
  setBusyTexFallbackEngine,
  isEngineReady,
  renderToString,
  render,
  renderToMathML,
  getMathJaxCss,
  translateCommandForEngine,
  resolveItemForEngine,
};

if (typeof window !== 'undefined') {
  window.MathGlassEngine = mathEngine;
}
