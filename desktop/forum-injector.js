const {
  isTargetOverrideUrl,
  isTargetReplyUrl,
  normalizeMathEngine,
  normalizeBusyTexFallback,
} = require('./forum-utils');

function createForumInjector({
  readWebText,
  readStorageAll,
  isForumOverrideEnabled,
  getTabs,
  getActiveTab,
  webContents,
  getStaticBaseUrl,
}) {
  let hooksInstalled = false;

  function installSessionHooks(ses) {
    if (hooksInstalled || !ses) return;
    hooksInstalled = true;

    ses.webRequest.onBeforeRequest({ urls: ['https://cdn.jsdelivr.net/*katex*', 'http://cdn.jsdelivr.net/*katex*'] }, (details, callback) => {
      let curUrl = '';
      try {
        const targetWc = details?.webContentsId && webContents?.fromId ? webContents.fromId(details.webContentsId) : null;
        if (targetWc && !targetWc.isDestroyed()) curUrl = targetWc.getURL();
        else {
          const active = getActiveTab();
          if (active?.view && !active.view.webContents.isDestroyed()) curUrl = active.view.webContents.getURL();
        }
      } catch { }
      if (isTargetOverrideUrl(curUrl) && isForumOverrideEnabled()) {
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    });

    ses.webRequest.onHeadersReceived({ urls: ['https://www.mathematica.gr/*', 'http://127.0.0.1/*'] }, (details, callback) => {
      const headers = { ...(details.responseHeaders || {}) };
      const staticBaseUrl = getStaticBaseUrl();
      if (details.url.startsWith('https://www.mathematica.gr/')) {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'content-security-policy' && Array.isArray(headers[key])) {
            headers[key] = headers[key].map(policy => {
              let next = policy;
              for (const dir of ['frame-src', 'style-src', 'font-src']) {
                const re = new RegExp(`(${dir})\\s+([^;]+)`, 'i');
                if (re.test(next) && staticBaseUrl && !next.includes(staticBaseUrl)) {
                  next = next.replace(re, (_, d, vals) => `${d} ${vals} ${staticBaseUrl}`);
                }
              }
              return next;
            });
          }
        }
      }
      callback({ responseHeaders: headers });
    });
  }

  async function injectForCurrentUrl(wc) {
    if (!wc || wc.isDestroyed()) return;
    const currentUrl = wc.getURL();
    if (!isTargetOverrideUrl(currentUrl)) return;

    const staticBaseUrl = getStaticBaseUrl();

    if (isForumOverrideEnabled()) {
      const overrideCss = readWebText('css', 'mathematica-latex-override.css');
      const blockerJs = readWebText('js', 'content', 'mathematica-katex-blocker.js');
      const mjConfigJs = readWebText('js', 'content', 'mathematica-mathjax-config.js');
      const mjBundleJs = readWebText('lib', 'mathjax', 'tex-svg-full.js');
      const mjCmBundleJs = readWebText('lib', 'mathjax-cm', 'tex-svg-cm.js');
      const katexCssRaw = readWebText('lib', 'katex', 'katex.min.css');
      const katexJs = readWebText('lib', 'katex', 'katex.min.js');
      const overrideJs = readWebText('js', 'content', 'mathematica-latex-override.js');
      const storedPrefs = readStorageAll();
      const currentEngine = normalizeMathEngine(storedPrefs.latex_math_engine ?? 'cm');
      const currentBusyTexFallback = normalizeBusyTexFallback(storedPrefs.latex_busytex_fallback_engine ?? 'none');

      try {
        if (blockerJs) await wc.executeJavaScript(blockerJs, true).catch(() => { });
        if (overrideCss) await wc.insertCSS(overrideCss).catch(() => { });
        if (katexCssRaw && staticBaseUrl) {
          const katexCssRewritten = katexCssRaw.replace(/url\(fonts\//g, `url(${staticBaseUrl}/lib/katex/fonts/`);
          const injectKatexCssJs = `(function(){try{var id='mg-katex-css';if(document.getElementById(id))return;var s=document.createElement('style');s.id=id;s.setAttribute('data-mg-katex','1');s.textContent=${JSON.stringify(katexCssRewritten)};(document.head||document.documentElement).appendChild(s);}catch(e){}})();`;
          await wc.executeJavaScript(injectKatexCssJs, true).catch(() => { });
        }
        if (katexJs) {
          const katexLoaderJs = `(function(){try{if(window.__mathglassKatex&&typeof window.__mathglassKatex.renderToString==='function')return;var module={exports:{}};var exports=module.exports;\n${katexJs}\nwindow.__mathglassKatex=(module.exports&&module.exports.default)||module.exports||exports.katex;}catch(e){}})();`;
          await wc.executeJavaScript(katexLoaderJs, true).catch(() => { });
        }
        await wc.executeJavaScript(`window.__mathglassOverrideEnabled=true;window.__mathglassOverrideEngine=${JSON.stringify(currentEngine)};window.__mathglassOverrideBusytexFallback=${JSON.stringify(currentBusyTexFallback)};`, true).catch(() => { });
        const hasMathJax = await wc.executeJavaScript('Boolean(window.MathJax && typeof window.MathJax.tex2svg === "function")', true).catch(() => false);
        if (!hasMathJax && mjConfigJs && mjBundleJs) {
          await wc.executeJavaScript(`${mjConfigJs}\n${mjBundleJs}`, true);
        }
        const hasMathJaxCm = await wc.executeJavaScript('Boolean(window.MathJaxCM && typeof window.MathJaxCM.tex2svg === "function")', true).catch(() => false);
        if (!hasMathJaxCm && mjCmBundleJs) {
          await wc.executeJavaScript(mjCmBundleJs, true).catch(() => { });
        }
        if (overrideJs) {
          await wc.executeJavaScript(overrideJs, true);
        }
      } catch (err) {
        console.warn('[desktop-forum] Failed injecting LaTeX override:', err);
      }
    }

    if (isTargetReplyUrl(currentUrl)) {
      const inlineCss = readWebText('css', 'inline-mathematica.css');
      const inlineJs = readWebText('js', 'content', 'mathematica-inline.js');
      try {
        if (inlineCss) await wc.insertCSS(inlineCss).catch(() => { });
        if (inlineJs) await wc.executeJavaScript(inlineJs, true);
      } catch (err) {
        console.warn('[desktop-forum] Failed injecting inline MathGlass panel:', err);
      }
    }
  }

  function pushEngineToForumTabs(engine) {
    const eng = normalizeMathEngine(engine);
    const code = `try{window.__mathglassOverrideEngine=${JSON.stringify(eng)};if(typeof window.__mathglassSetForumEngine==='function'){window.__mathglassSetForumEngine(${JSON.stringify(eng)});}}catch(e){}`;
    for (const tab of getTabs()) {
      const wc = tab?.view?.webContents;
      if (wc && !wc.isDestroyed() && isTargetOverrideUrl(wc.getURL())) {
        wc.executeJavaScript(code, true).catch(() => { });
      }
    }
  }

  function pushBusyTexFallbackToForumTabs(fallbackEngine) {
    const fb = normalizeBusyTexFallback(fallbackEngine);
    const code = `try{window.__mathglassOverrideBusytexFallback=${JSON.stringify(fb)};if(typeof window.__mathglassSetForumBusytexFallback==='function'){window.__mathglassSetForumBusytexFallback(${JSON.stringify(fb)});}}catch(e){}`;
    for (const tab of getTabs()) {
      const wc = tab?.view?.webContents;
      if (wc && !wc.isDestroyed() && isTargetOverrideUrl(wc.getURL())) {
        wc.executeJavaScript(code, true).catch(() => { });
      }
    }
  }

  function pushForumOverrideToForumTabs(enabled) {
    const on = enabled !== false;
    const code = `try{window.__mathglassOverrideEnabled=${JSON.stringify(on)};if(typeof window.__mathglassSetForumOverrideEnabled==='function'){window.__mathglassSetForumOverrideEnabled(${JSON.stringify(on)});}}catch(e){}`;
    for (const tab of getTabs()) {
      const wc = tab?.view?.webContents;
      if (!wc || wc.isDestroyed() || !isTargetOverrideUrl(wc.getURL())) continue;
      wc.executeJavaScript('Boolean(window.__mathglassOverrideMounted)', true)
        .then(mounted => {
          if (mounted) return wc.executeJavaScript(code, true);
          if (on) return injectForCurrentUrl(wc);
          return null;
        })
        .catch(() => { });
    }
  }

  return {
    installSessionHooks,
    injectForCurrentUrl,
    pushEngineToForumTabs,
    pushBusyTexFallbackToForumTabs,
    pushForumOverrideToForumTabs,
  };
}

module.exports = { createForumInjector };
