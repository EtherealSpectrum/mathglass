export const ENGINE_LATEX = 'latex';
export const ENGINE_KATEX = 'katex';
export const VALID_ENGINES = [ENGINE_LATEX, ENGINE_KATEX];

const FALLBACK_MATHJAX_CSS =
  'mjx-container[jax="SVG"]{direction:ltr;display:inline-block;}' +
  'mjx-container[jax="SVG"]>svg{overflow:visible;min-height:1px;min-width:1px;}' +
  'mjx-container[jax="SVG"][display="true"]{display:block;text-align:center;margin:0.8em 0;}' +
  'mjx-container[jax="SVG"][display="true"][data-fleqn="true"]{text-align:left;}' +
  'mjx-container[jax="SVG"] g[data-mml-node="merror"]>g{fill:currentColor;stroke:currentColor;}' +
  'mjx-container[jax="SVG"] g[data-mml-node="merror"]>rect[data-background]{fill:rgba(248,113,113,0.16);stroke:none;}';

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

let activeEngine = ENGINE_LATEX;

export function normalizeEngine(engine) {
  return engine === ENGINE_KATEX ? ENGINE_KATEX : ENGINE_LATEX;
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

function getMathJaxApi() {
  if (typeof window !== 'undefined' && window.MathJax && typeof window.MathJax.tex2svg === 'function') {
    return window.MathJax;
  }
  if (typeof globalThis !== 'undefined' && globalThis.MathJax && typeof globalThis.MathJax.tex2svg === 'function') {
    return globalThis.MathJax;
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
  if (options && (options.engine === ENGINE_LATEX || options.engine === ENGINE_KATEX)) {
    return options.engine;
  }
  return activeEngine;
}

function estimateErrorPosition(errInfo, tex) {
  const msg = String(errInfo?.message || '');
  const src = String(tex || '');
  if (!src) return 0;

  if (errInfo?.id === 'MissingCloseBrace' || /Missing close brace/i.test(msg)) {
    return src.length;
  }
  const undefMatch = msg.match(/Undefined control sequence\s*(\\[A-Za-z@]+|\\.)/i);
  if (undefMatch) {
    const idx = src.indexOf(undefMatch[1]);
    if (idx !== -1) return idx;
  }
  const envEndMatch = msg.match(/\\begin\{[^}]+\}\s+ended with\s+(\\end\{[^}]+\})/i);
  if (envEndMatch) {
    const idx = src.indexOf(envEndMatch[1]);
    if (idx !== -1) return idx;
  }
  const unknownEnvMatch = msg.match(/Unknown environment\s+'([^']+)'/i);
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
  return eng === ENGINE_KATEX ? Boolean(getKaTeXApi()) : Boolean(getMathJaxApi());
}

export function renderToString(tex, options = {}) {
  const eng = resolveRenderEngine(options);
  const {
    displayMode = true,
    throwOnError = false,
    fleqn = false,
    errorColor = null,
  } = options || {};

  const input = String(tex ?? '');

  if (eng === ENGINE_KATEX) {
    const kx = getKaTeXApi();
    if (!kx) {
      throw new Error('Η μηχανή απόδοσης KaTeX δεν έχει αρχικοποιηθεί.');
    }
    const html = kx.renderToString(input, {
      displayMode: Boolean(displayMode),
      throwOnError: Boolean(throwOnError),
      fleqn: Boolean(fleqn),
      errorColor: errorColor || '#cc0000',
      strict: false,
      trust: false,
    });
    if (fleqn && typeof html === 'string' && !html.includes('data-fleqn')) {
      return html.replace(/^<span class="katex-display"/, '<span class="katex-display" data-fleqn="true"');
    }
    return html;
  }

  const mj = getMathJaxApi();
  if (!mj) {
    throw new Error('Η μηχανή απόδοσης MathJax δεν έχει αρχικοποιηθεί.');
  }

  if (typeof window !== 'undefined') {
    window.__mgLastLatexError = null;
  }

  const container = mj.tex2svg(input, { display: Boolean(displayMode) });
  const captured = typeof window !== 'undefined' ? window.__mgLastLatexError : null;
  const hasMerror = Boolean(
    container?.querySelector?.('[data-mml-node="merror"], mjx-merror') ||
    /data-mml-node="merror"|mjx-merror/i.test(container?.outerHTML || '')
  );

  if (throwOnError && (captured || hasMerror)) {
    const errText = captured?.message || 'Μη έγκυρη σύνταξη LaTeX.';
    const err = new Error(errText);
    if (captured?.id) err.id = captured.id;
    err.position = estimateErrorPosition(captured, input);
    throw err;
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
  const input = String(tex ?? '');

  if (eng === ENGINE_KATEX) {
    const kx = getKaTeXApi();
    if (!kx) {
      throw new Error('Η μετατροπή MathML (KaTeX) δεν είναι διαθέσιμη.');
    }
    const html = kx.renderToString(input, {
      displayMode: options?.displayMode !== false,
      throwOnError: Boolean(options?.throwOnError),
      output: 'mathml',
      strict: false,
      trust: false,
    });
    const m = html.match(/<math[\s\S]*?<\/math>/);
    return m ? m[0] : html;
  }

  const mj = getMathJaxApi();
  if (!mj || typeof mj.tex2mml !== 'function') {
    throw new Error('Η μετατροπή MathML (MathJax) δεν είναι διαθέσιμη.');
  }

  if (typeof window !== 'undefined') {
    window.__mgLastLatexError = null;
  }

  const mml = mj.tex2mml(input, { display: options?.displayMode !== false });
  const captured = typeof window !== 'undefined' ? window.__mgLastLatexError : null;
  if (options?.throwOnError && (captured || /<merror[\s>]/i.test(mml))) {
    const err = new Error(captured?.message || 'Μη έγκυρη σύνταξη LaTeX.');
    if (captured?.id) err.id = captured.id;
    err.position = estimateErrorPosition(captured, input);
    throw err;
  }
  return mml;
}

export function getMathJaxCss() {
  if (typeof document !== 'undefined') {
    const el = document.getElementById('MJX-SVG-styles');
    if (el?.textContent) return el.textContent;
  }
  const mj = getMathJaxApi();
  try {
    const sheet = mj?.svgStylesheet?.();
    if (sheet?.textContent) return sheet.textContent;
  } catch { }
  return FALLBACK_MATHJAX_CSS;
}

export const mathEngine = {
  ENGINE_LATEX,
  ENGINE_KATEX,
  normalizeEngine,
  getEngine,
  setEngine,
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
