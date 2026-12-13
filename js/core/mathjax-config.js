(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  if (window.MathJax && typeof window.MathJax.tex2svg === 'function') return;

  window.MathJax = {
    tex: {
      inlineMath: [['$', '$']],
      displayMath: [['$$', '$$']],
      processEscapes: true,
      packages: { '[-]': ['noundefined'] },
      macros: {
        rot: '\\operatorname{rot}',
        erf: '\\operatorname{erf}',
        grad: '\\operatorname{grad}',
        Si: '\\operatorname{Si}',
        Ci: '\\operatorname{Ci}',
        Ei: '\\operatorname{Ei}',
        Li: '\\operatorname{Li}',
        sgn: '\\operatorname{sgn}',
        tg: '\\operatorname{tg}',
        ctg: '\\operatorname{ctg}',
        arctg: '\\operatorname{arctg}',
        arcctg: '\\operatorname{arcctg}',
        htmlClass: ['\\class{#1}{#2}', 2],
      },
      formatError(jax, err) {
        const rawMessage = err?.message || String(err || 'LaTeX syntax error');
        const translator = typeof globalThis !== 'undefined' && typeof globalThis.__mgTranslateLatexError === 'function'
          ? globalThis.__mgTranslateLatexError
          : null;
        const greekMessage = translator ? translator(rawMessage) : rawMessage;
        const info = {
          rawMessage,
          message: greekMessage,
          greekMessage,
          id: err?.id || '',
          args: err?.args || [],
        };
        window.__mgLastLatexError = info;
        if (typeof globalThis !== 'undefined') globalThis.__mgLastLatexError = info;
        const localized = (err && typeof err === 'object')
          ? Object.assign(Object.create(Object.getPrototypeOf(err)), err, { message: greekMessage })
          : { message: greekMessage };
        return jax.formatError(localized);
      },
    },
    svg: {
      fontCache: 'none',
      mtextInheritFont: true,
      merrorInheritFont: true,
    },
    options: {
      enableMenu: false,
      enableAssistiveMml: false,
      menuOptions: {
        settings: {
          assistiveMml: false,
        },
      },
    },
    startup: {
      typeset: false,
    },
  };
})();
