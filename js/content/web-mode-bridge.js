(() => {
  'use strict';

  const runtimeApi = (typeof browser !== 'undefined' && browser.runtime?.sendMessage)
    ? browser.runtime
    : ((typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) ? chrome.runtime : null);
  if (!runtimeApi) return;

  function isMathGlassWebPage() {
    try {
      return Boolean(
        document.getElementById('latex-input') ||
        document.getElementById('mg-web-browser') ||
        (document.title && document.title.includes('MathGlass'))
      );
    } catch {
      return false;
    }
  }

  function announceReady() {
    try {
      window.postMessage({ type: 'mg-bridge-pong', version: '4.0.4' }, window.location.origin);
    } catch { }
  }

  window.addEventListener('message', event => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'mg-bridge-ping') {
      if (isMathGlassWebPage()) announceReady();
      return;
    }

    if (msg.type === 'mg-bridge-fetch') {
      if (!isMathGlassWebPage()) return;
      const requestId = msg.requestId;
      try {
        const maybePromise = runtimeApi.sendMessage({
          type: 'mg-bridge-fetch',
          url: msg.url,
          method: msg.method || 'GET',
          contentType: msg.contentType || '',
          body: msg.body || '',
        }, resp => {
          const errMsg = (typeof chrome !== 'undefined' && chrome.runtime?.lastError?.message) || '';
          try {
            window.postMessage({
              type: 'mg-bridge-fetch-result',
              requestId,
              response: errMsg ? { ok: false, error: errMsg } : (resp || { ok: false, error: 'Empty bridge response' }),
            }, window.location.origin);
          } catch { }
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(resp => {
            try {
              window.postMessage({
                type: 'mg-bridge-fetch-result',
                requestId,
                response: resp || { ok: false, error: 'Empty bridge response' },
              }, window.location.origin);
            } catch { }
          }).catch(err => {
            try {
              window.postMessage({
                type: 'mg-bridge-fetch-result',
                requestId,
                response: { ok: false, error: String(err?.message || err || 'Bridge fetch error') },
              }, window.location.origin);
            } catch { }
          });
        }
      } catch (err) {
        try {
          window.postMessage({
            type: 'mg-bridge-fetch-result',
            requestId,
            response: { ok: false, error: String(err?.message || err || 'Bridge send error') },
          }, window.location.origin);
        } catch { }
      }
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (isMathGlassWebPage()) announceReady();
    }, { once: true });
  } else if (isMathGlassWebPage()) {
    announceReady();
  }
})();
