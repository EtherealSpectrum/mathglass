(() => {
  'use strict';
  if (window.__mathglassShortcutListenerBound) return;
  window.__mathglassShortcutListenerBound = true;

  const runtimeApi = (typeof browser !== 'undefined' && browser.runtime?.sendMessage)
    ? browser.runtime
    : ((typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) ? chrome.runtime : null);
  if (!runtimeApi) return;

  window.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.repeat) return;
    if (window.__latexPanelMounted || document.getElementById('latex-editor-floating-panel')) return;
    const isMod = Boolean(e.ctrlKey || e.metaKey);
    const isAltGr = Boolean(e.getModifierState?.('AltGraph') || (e.ctrlKey && e.altKey));
    const keyLower = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const isKeyY = e.code === 'KeyY' || keyLower === 'y' || keyLower === 'υ';
    if (!isMod || !e.shiftKey || e.altKey || isAltGr || !isKeyY) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation?.();
    try {
      const res = runtimeApi.sendMessage({ action: 'latex-toggle-editor' });
      if (res && typeof res.catch === 'function') res.catch(() => { });
    } catch { }
  }, true);
})();
