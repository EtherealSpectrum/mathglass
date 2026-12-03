(() => {
  'use strict';

  function isTargetOverrideUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, 'https://www.mathematica.gr');
      if (u.protocol !== 'https:' || u.hostname !== 'www.mathematica.gr') return false;
      if (u.pathname === '/forum/' && u.search === '') return true;
      if (u.pathname === '/forum/viewtopic.php') {
        return u.searchParams.has('p') && String(u.searchParams.get('p') || '').trim().length > 0;
      }
      if (u.pathname === '/forum/posting.php') {
        return (
          u.searchParams.get('mode') === 'reply' &&
          u.searchParams.has('t') &&
          String(u.searchParams.get('t') || '').trim().length > 0
        );
      }
      return false;
    } catch {
      return false;
    }
  }

  if (typeof window === 'undefined') return;
  if (!isTargetOverrideUrl(window.location.href)) return;
  if (window.MathJax && typeof window.MathJax.tex2svg === 'function') return;

  window.MathJax = {
    tex: {
      inlineMath: [['$', '$'], ['[tex]', '[/tex]']],
      displayMath: [['$$', '$$']],
      processEscapes: true,
      macros: {
        rot: '\\operatorname{rot}',
        erf: '\\operatorname{erf}',
        grad: '\\operatorname{grad}',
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
