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
        htmlClass: ['\\class{#1}{#2}', 2],
      },
      formatError(jax, err) {
        window.__mgLastLatexError = {
          message: err?.message || String(err || 'LaTeX syntax error'),
          id: err?.id || '',
          args: err?.args || [],
        };
        return jax.formatError(err);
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
