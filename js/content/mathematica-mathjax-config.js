(() => {
  'use strict';

  function isTargetOverrideUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, 'https://www.mathematica.gr');
      if (u.protocol !== 'https:' || u.hostname !== 'www.mathematica.gr') return false;
      if (u.pathname === '/forum/' && u.search === '') return true;
      if (u.pathname === '/forum/viewtopic.php') {
        return ['p', 't', 'f'].some(
          k => u.searchParams.has(k) && String(u.searchParams.get(k) || '').trim().length > 0
        );
      }
      if (u.pathname === '/forum/posting.php') {
        return u.searchParams.has('mode') && String(u.searchParams.get('mode') || '').trim().length > 0;
      }
      return false;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined') return;
  const effectiveUrl = (typeof window.__mathglassVirtualUrl === 'string' && window.__mathglassVirtualUrl)
    ? window.__mathglassVirtualUrl
    : window.location.href;
  if (!isTargetOverrideUrl(effectiveUrl)) return;
  if (window.MathJax && typeof window.MathJax.tex2svg === 'function') return;

  window.MathJax = {
    tex: {
      inlineMath: [['$', '$'], ['[tex]', '[/tex]']],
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
