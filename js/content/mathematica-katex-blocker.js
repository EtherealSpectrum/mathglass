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

  if (typeof window !== 'undefined') {
    window.__mathglassIsTargetOverrideUrl = isTargetOverrideUrl;
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const effectiveUrl = (typeof window.__mathglassVirtualUrl === 'string' && window.__mathglassVirtualUrl)
    ? window.__mathglassVirtualUrl
    : window.location.href;
  if (!isTargetOverrideUrl(effectiveUrl)) return;
  let forumOverrideEnabled = true;
  try {
    if (typeof window.__mathglassOverrideEnabled === 'boolean') {
      forumOverrideEnabled = window.__mathglassOverrideEnabled;
    } else if (
      window.localStorage?.getItem?.('latex_forum_override_enabled') === 'false' ||
      window.localStorage?.getItem?.('mg_forum_override_enabled') === '0'
    ) {
      forumOverrideEnabled = false;
    }
  } catch { }
  if (!forumOverrideEnabled) return;
  if (window.__mathglassKatexBlockerInstalled) return;
  window.__mathglassKatexBlockerInstalled = true;

  // Neutralize KaTeX before any inline/deferred phpBB script can render or flash errors
  const katexStub = Object.freeze({
    __mathglassBlocked: true,
    version: '0.0.0-disabled',
    render() {},
    renderToString() { return ''; },
    ParseError: class ParseError extends Error {},
  });

  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'katex');
    if (!desc || desc.configurable) {
      Object.defineProperty(window, 'katex', {
        configurable: false,
        enumerable: false,
        get() { return katexStub; },
        set() {},
      });
    } else {
      window.katex = katexStub;
    }
  } catch {
    try { window.katex = katexStub; } catch { }
  }

  function isOwnMathGlassAssetUrl(url) {
    if (
      url.startsWith('chrome-extension://') ||
      url.startsWith('moz-extension://') ||
      url.startsWith('https://appassets.mathglass.local/')
    ) {
      return true;
    }
    try {
      const origin = (typeof window !== 'undefined' && window.location?.origin) || '';
      if (url.startsWith('/lib/katex/')) return true;
      if (origin) {
        const parsed = new URL(url, origin);
        if (parsed.origin === origin && parsed.pathname.startsWith('/lib/katex/')) {
          return true;
        }
      }
    } catch { }
    return false;
  }

  function isKatexElement(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.id === 'mg-katex-css' || node.getAttribute?.('data-mg-katex') === '1') return false;
    const tag = node.tagName;
    if (tag === 'LINK') {
      const href = (node.getAttribute('href') || '').toLowerCase();
      if (isOwnMathGlassAssetUrl(href)) return false;
      return href.includes('katex');
    }
    if (tag === 'SCRIPT') {
      const src = (node.getAttribute('src') || '').toLowerCase();
      if (isOwnMathGlassAssetUrl(src)) return false;
      return src.includes('katex');
    }
    return false;
  }

  function disableNode(node) {
    if (!isKatexElement(node)) return;
    try {
      if (node.tagName === 'LINK') node.disabled = true;
      if (node.tagName === 'SCRIPT') node.type = 'javascript/blocked';
      node.remove();
    } catch { }
  }

  try {
    document.querySelectorAll('link[href*="katex"], script[src*="katex"]').forEach(disableNode);
  } catch { }

  if (typeof MutationObserver === 'function' && document.documentElement) {
    const earlyObserver = new MutationObserver(mutations => {
      for (const m of mutations) {
        if (!m.addedNodes) continue;
        for (const node of m.addedNodes) {
          if (isKatexElement(node)) {
            disableNode(node);
          } else if (node && node.nodeType === 1 && node.querySelectorAll) {
            node.querySelectorAll('link[href*="katex"], script[src*="katex"]').forEach(disableNode);
          }
        }
      }
    });
    earlyObserver.observe(document.documentElement, { childList: true, subtree: true });
    window.__mathglassKatexBlockerObserver = earlyObserver;
  }
})();
