(() => {
  'use strict';

  const OVERRIDE_CLASS = 'mg-math-override';
  const ENGINE_LATEX = 'latex';
  const ENGINE_CLASSIC = 'classic';
  const ENGINE_KATEX = 'katex';
  const ENGINE_CM = 'cm';
  const ENGINE_BUSYTEX = 'busytex';
  const ENGINE_STORAGE_KEY = 'latex_math_engine';
  const BUSYTEX_FALLBACK_STORAGE_KEY = 'latex_busytex_fallback_engine';
  const BUSYTEX_FALLBACK_NONE = 'none';
  const FORUM_OVERRIDE_STORAGE_KEY = 'latex_forum_override_enabled';
  const FORUM_OVERRIDE_LS_KEY = 'mg_forum_override_enabled';
  const BUSYTEX_RUNNER_FRAME_ID = 'mg-busytex-runner-frame';
  const BUSYTEX_PROGRESS_ID = 'mg-busytex-forum-progress';
  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
    'CODE',
    'PRE',
    'KBD',
    'SAMP',
    'SVG',
    'MJX-CONTAINER',
    'TITLE',
  ]);

  function normalizeEngine(engine) {
    if (engine === ENGINE_KATEX) return ENGINE_KATEX;
    if (engine === ENGINE_CLASSIC) return ENGINE_CLASSIC;
    if (engine === ENGINE_CM) return ENGINE_CM;
    if (engine === ENGINE_BUSYTEX) return ENGINE_BUSYTEX;
    return ENGINE_LATEX;
  }

  function normalizeBusyTexFallbackEngine(fbEngine) {
    if (fbEngine === BUSYTEX_FALLBACK_NONE || fbEngine === 'off' || fbEngine === false) {
      return BUSYTEX_FALLBACK_NONE;
    }
    if (fbEngine === ENGINE_LATEX) return ENGINE_LATEX;
    if (fbEngine === ENGINE_KATEX) return ENGINE_KATEX;
    if (fbEngine === ENGINE_CM) return ENGINE_CM;
    return ENGINE_CLASSIC;
  }

  let activeEngine = normalizeEngine(
    (typeof window !== 'undefined' && window.__mathglassOverrideEngine) || ENGINE_CM
  );
  let busytexFallbackEngine = normalizeBusyTexFallbackEngine(
    typeof window !== 'undefined' && window.__mathglassOverrideBusytexFallback !== undefined
      ? window.__mathglassOverrideBusytexFallback
      : BUSYTEX_FALLBACK_NONE
  );
  let overrideEnabled = typeof window !== 'undefined' && typeof window.__mathglassOverrideEnabled === 'boolean'
    ? window.__mathglassOverrideEnabled
    : (() => {
        try {
          if (window?.localStorage?.getItem?.(FORUM_OVERRIDE_STORAGE_KEY) === 'false') return false;
          return window?.localStorage?.getItem?.(FORUM_OVERRIDE_LS_KEY) !== '0';
        } catch {
          return true;
        }
      })();
  let engineGeneration = 0;

  const texintegrSnapshots = new Map();
  const latexrenderSnapshots = new Map();
  const textNodeSnapshots = new Set();

  function syncOverrideLocalStorageMirror(enabled) {
    try {
      window?.localStorage?.setItem?.(FORUM_OVERRIDE_LS_KEY, enabled ? '1' : '0');
    } catch { }
  }

  function syncOverrideDomFlag(enabled, doc = typeof document !== 'undefined' ? document : null) {
    const root = doc?.documentElement;
    if (!root) return;
    try {
      if (enabled) root.removeAttribute?.('data-mg-forum-override');
      else root.setAttribute?.('data-mg-forum-override', 'off');
    } catch { }
  }

  function getEngine() {
    return activeEngine;
  }

  function setEngine(engine) {
    const next = normalizeEngine(engine);
    if (next !== activeEngine) {
      engineGeneration++;
    }
    activeEngine = next;
    if (typeof window !== 'undefined') {
      window.__mathglassOverrideEngine = activeEngine;
    }
    if (activeEngine !== ENGINE_BUSYTEX) {
      hideBusyTexProgressUi();
    }
    return activeEngine;
  }

  function getBusyTexFallbackEngine() {
    return busytexFallbackEngine;
  }

  function setBusyTexFallbackEngine(fbEngine) {
    busytexFallbackEngine = normalizeBusyTexFallbackEngine(fbEngine);
    if (typeof window !== 'undefined') {
      window.__mathglassOverrideBusytexFallback = busytexFallbackEngine;
    }
    return busytexFallbackEngine;
  }

  function getMathJaxApi() {
    const mj = (typeof window !== 'undefined' && window.MathJax) || (typeof globalThis !== 'undefined' && globalThis.MathJax);
    return mj && typeof mj.tex2svg === 'function' ? mj : null;
  }

  function getMathJaxCmApi() {
    const mj = (typeof window !== 'undefined' && window.MathJaxCM) || (typeof globalThis !== 'undefined' && globalThis.MathJaxCM);
    return mj && typeof mj.tex2svg === 'function' ? mj : null;
  }

  function getKaTeXApi() {
    const scoped = (typeof window !== 'undefined' && window.__mathglassKatex) || (typeof globalThis !== 'undefined' && globalThis.__mathglassKatex);
    if (scoped && typeof scoped.renderToString === 'function') return scoped;
    const direct = (typeof window !== 'undefined' && window.katex) || (typeof globalThis !== 'undefined' && globalThis.katex);
    if (direct && !direct.__mathglassBlocked && typeof direct.renderToString === 'function') return direct;
    return null;
  }

  function isEngineApiReady(engine = activeEngine) {
    const eng = normalizeEngine(engine);
    if (eng === ENGINE_KATEX) return Boolean(getKaTeXApi());
    if (eng === ENGINE_CM) return Boolean(getMathJaxCmApi() || getMathJaxApi());
    if (eng === ENGINE_BUSYTEX) return true;
    return Boolean(getMathJaxApi());
  }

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

  function isEscapedAt(str, index) {
    let slashes = 0;
    for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
      slashes++;
    }
    return slashes % 2 === 1;
  }

  function findClosingDoubleDollar(str, startIdx) {
    for (let i = startIdx; i < str.length - 1; i++) {
      if (str[i] === '$' && str[i + 1] === '$' && !isEscapedAt(str, i)) {
        return i;
      }
    }
    return -1;
  }

  function findClosingSingleDollar(str, startIdx) {
    for (let i = startIdx; i < str.length; i++) {
      const ch = str[i];
      if (ch === '\n' || ch === '\r') return -1;
      if (ch === '$' && !isEscapedAt(str, i)) {
        if (str[i + 1] === '$') {
          i++;
          continue;
        }
        return i;
      }
    }
    return -1;
  }

  function findClosingDelim(str, startIdx, closeDelim) {
    for (let i = startIdx; i <= str.length - closeDelim.length; i++) {
      if (str.startsWith(closeDelim, i) && !isEscapedAt(str, i)) {
        return i;
      }
    }
    return -1;
  }

  function tokenizeMathText(input) {
    const str = String(input ?? '');
    if (!str) return [];
    const hasDollar = str.includes('$');
    const hasTexTag = /\[tex\]/i.test(str);
    const hasBracketMath = str.includes('\\[') || str.includes('\\(');
    if (!hasDollar && !hasTexTag && !hasBracketMath) return [{ type: 'text', value: str }];

    const tokens = [];
    let cursor = 0;
    let textBuf = '';

    const flushText = () => {
      if (textBuf) {
        tokens.push({ type: 'text', value: textBuf });
        textBuf = '';
      }
    };

    while (cursor < str.length) {
      const ch = str[cursor];

      // Check [tex]...[/tex]
      if (ch === '[' && /^\[tex\]/i.test(str.slice(cursor, cursor + 5))) {
        const restLower = str.slice(cursor + 5).toLowerCase();
        const closeRel = restLower.indexOf('[/tex]');
        if (closeRel !== -1) {
          const formula = str.slice(cursor + 5, cursor + 5 + closeRel);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: false,
              delimiter: 'tex',
            });
            cursor += 5 + closeRel + 6;
            continue;
          }
        }
      }

      // Preserve escaped backslashes (\\) and escaped dollar signs (\$)
      if (ch === '\\' && str[cursor + 1] === '\\') {
        textBuf += '\\\\';
        cursor += 2;
        continue;
      }
      if (ch === '\\' && str[cursor + 1] === '$') {
        textBuf += '\\$';
        cursor += 2;
        continue;
      }

      // Check \[...\]
      if (ch === '\\' && str[cursor + 1] === '[') {
        const closeIdx = findClosingDelim(str, cursor + 2, '\\]');
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 2, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: true,
              delimiter: '\\[',
            });
            cursor = closeIdx + 2;
            continue;
          }
        }
      }

      // Check \(...\)
      if (ch === '\\' && str[cursor + 1] === '(') {
        const closeIdx = findClosingDelim(str, cursor + 2, '\\)');
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 2, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: false,
              delimiter: '\\(',
            });
            cursor = closeIdx + 2;
            continue;
          }
        }
      }

      // Check $$...$$
      if (ch === '$' && str[cursor + 1] === '$') {
        const closeIdx = findClosingDoubleDollar(str, cursor + 2);
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 2, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: true,
              delimiter: '$$',
            });
            cursor = closeIdx + 2;
            continue;
          }
        }
        textBuf += '$$';
        cursor += 2;
        continue;
      }

      // Check $...$
      if (ch === '$') {
        const closeIdx = findClosingSingleDollar(str, cursor + 1);
        if (closeIdx !== -1) {
          const formula = str.slice(cursor + 1, closeIdx);
          if (formula.trim().length > 0) {
            flushText();
            tokens.push({
              type: 'math',
              value: formula.trim(),
              display: false,
              delimiter: '$',
            });
            cursor = closeIdx + 1;
            continue;
          }
        }
      }

      textBuf += ch;
      cursor++;
    }

    flushText();
    return tokens;
  }

  function ensureMathJaxStylesheet(doc = document, engine = activeEngine) {
    if (!doc) return;
    const eng = normalizeEngine(engine);
    if (eng === ENGINE_CM) {
      const cm = getMathJaxCmApi();
      if (cm && !doc.getElementById?.('MJX-CM-SVG-styles') && typeof cm.svgStylesheet === 'function') {
        try {
          const sheet = cm.svgStylesheet();
          if (sheet && (doc.head || doc.documentElement)) {
            (doc.head || doc.documentElement).appendChild(sheet);
          }
        } catch { }
        return;
      }
    }
    if (doc.getElementById?.('MJX-SVG-styles')) return;
    const mj = getMathJaxApi();
    if (!mj || typeof mj.svgStylesheet !== 'function') return;
    try {
      const sheet = mj.svgStylesheet();
      if (sheet && (doc.head || doc.documentElement)) {
        (doc.head || doc.documentElement).appendChild(sheet);
      }
    } catch { }
  }

  function getExtensionRuntimeUrl(relPath) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        return chrome.runtime.getURL(relPath);
      }
      if (typeof browser !== 'undefined' && browser.runtime?.getURL) {
        return browser.runtime.getURL(relPath);
      }
      if (typeof window !== 'undefined' && typeof window.__mathglassInlineRuntime?.getURL === 'function') {
        return window.__mathglassInlineRuntime.getURL(relPath);
      }
    } catch { }
    return '';
  }

  function ensureKatexStylesheet(doc = document) {
    if (!doc || !doc.createElement) return;
    if (doc.getElementById?.('mg-katex-css')) return;
    const href = getExtensionRuntimeUrl('lib/katex/katex.min.css');
    if (!href) return;
    try {
      const link = doc.createElement('link');
      link.id = 'mg-katex-css';
      link.setAttribute('rel', 'stylesheet');
      link.setAttribute('href', href);
      link.setAttribute('data-mg-katex', '1');
      (doc.head || doc.documentElement)?.appendChild(link);
    } catch { }
  }

  function removeResidualKatexAssets(doc = document) {
    if (!doc?.querySelectorAll) return;
    try {
      doc.querySelectorAll('link[href*="katex"], script[src*="katex"]').forEach(el => {
        try {
          if (el.id === 'mg-katex-css' || el.getAttribute?.('data-mg-katex') === '1') return;
          if (el.tagName === 'LINK') el.disabled = true;
          el.remove();
        } catch { }
      });
    } catch { }
  }

  function resolveElementHexColor(el) {
    if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return '#111111';
    }
    try {
      const raw = String(window.getComputedStyle(el)?.color || '').trim();
      const m = raw.match(/rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i);
      if (m) {
        const r = Math.max(0, Math.min(255, Math.round(Number(m[1]) || 0)));
        const g = Math.max(0, Math.min(255, Math.round(Number(m[2]) || 0)));
        const b = Math.max(0, Math.min(255, Math.round(Number(m[3]) || 0)));
        return '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
      }
    } catch { }
    return '#111111';
  }

  // --- BusyTeX (pdfLaTeX WASM) extension-origin runner bridge, LRU cache & % progress UI ---
  const BUSYTEX_CACHE_MAX = 250;
  const busytexCache = new Map(); // key -> { ok, empty, dataUrl, widthPx, heightPx, widthEm, heightEm, depthEm }
  const busytexInFlight = new Map(); // key -> { promise, targets: Set<Element>, formula, displayMode }
  const pendingRpcCalls = new Map(); // id -> { resolve, reject, timer, timeoutMs, isCompile }
  const compileQueue = []; // [{ id, msg, timeoutMs, gen }]
  let activeCompileRpcId = null;
  let rpcSeq = 0;
  let runnerFrame = null;
  let runnerReady = false;
  let runnerMessageBound = false;
  let runnerOutboundQueue = [];
  let runnerLoadFailed = false;
  let runnerEngineInitialized = false;

  let progressEl = null;
  let progressHideTimer = null;
  const batchKeys = new Set();
  let batchTotal = 0;
  let batchDone = 0;
  let lastWorkerProgress = { status: 'idle', percent: 0, phase: 'idle', label: '' };

  function ensureBusyTexProgressUi() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (progressEl && document.body.contains?.(progressEl)) return progressEl;
    const el = document.createElement('div');
    el.id = BUSYTEX_PROGRESS_ID;
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<span class="mg-btp-label">BusyTeX · 0%</span><span class="mg-btp-track"><span class="mg-btp-fill"></span></span>';
    document.body.appendChild(el);
    progressEl = el;
    return el;
  }

  function hideBusyTexProgressUi(delay = 0) {
    if (progressHideTimer) {
      clearTimeout(progressHideTimer);
      progressHideTimer = null;
    }
    if (delay > 0) {
      progressHideTimer = setTimeout(() => {
        progressHideTimer = null;
        if (progressEl) {
          progressEl.classList.remove('is-visible', 'is-ready', 'is-error');
        }
      }, delay);
      return;
    }
    if (progressEl) {
      progressEl.classList.remove('is-visible', 'is-ready', 'is-error');
    }
  }

  function updateBusyTexProgressUi(stateOverride = null) {
    if (!overrideEnabled || activeEngine !== ENGINE_BUSYTEX) {
      hideBusyTexProgressUi();
      return;
    }
    const ui = ensureBusyTexProgressUi();
    if (!ui) return;
    const labelEl = ui.querySelector('.mg-btp-label');
    const fillEl = ui.querySelector('.mg-btp-fill');
    if (progressHideTimer) {
      clearTimeout(progressHideTimer);
      progressHideTimer = null;
    }

    if (stateOverride === 'error') {
      ui.classList.add('is-visible', 'is-error');
      ui.classList.remove('is-ready');
      if (labelEl) labelEl.textContent = 'BusyTeX · σφάλμα';
      if (fillEl) fillEl.style.width = '100%';
      hideBusyTexProgressUi(2400);
      return;
    }

    const prog = lastWorkerProgress || {};
    if (!runnerEngineInitialized && prog.status === 'loading') {
      const pct = Math.max(0, Math.min(100, Math.round(Number(prog.percent) || 0)));
      ui.classList.add('is-visible');
      ui.classList.remove('is-ready', 'is-error');
      if (labelEl) labelEl.textContent = `Φόρτωση BusyTeX… ${pct}%`;
      if (fillEl) fillEl.style.width = `${pct}%`;
      return;
    }

    if (batchTotal > 0) {
      if (batchDone >= batchTotal) {
        ui.classList.add('is-visible', 'is-ready');
        ui.classList.remove('is-error');
        if (labelEl) labelEl.textContent = `BusyTeX · 100% (${batchDone}/${batchTotal})`;
        if (fillEl) fillEl.style.width = '100%';
        batchTotal = 0;
        batchDone = 0;
        batchKeys.clear();
        hideBusyTexProgressUi(1400);
        return;
      }

      let pct = 0;
      if (batchTotal === 1) {
        pct = Math.max(2, Math.min(99, Math.round(Number(prog.percent) || 5)));
      } else {
        const sub = prog.status === 'compiling' ? (Math.max(0, Math.min(99, Number(prog.percent) || 0)) / 100) : 0;
        pct = Math.max(1, Math.min(99, Math.round(((batchDone + sub) / batchTotal) * 100)));
      }
      ui.classList.add('is-visible');
      ui.classList.remove('is-ready', 'is-error');
      if (labelEl) {
        labelEl.textContent = batchTotal > 1
          ? `BusyTeX · ${pct}% (${batchDone}/${batchTotal})`
          : `BusyTeX · ${pct}%`;
      }
      if (fillEl) fillEl.style.width = `${pct}%`;
    }
  }

  function startRpcWatchdog(id) {
    const pending = pendingRpcCalls.get(id);
    if (!pending) return;
    if (pending.timer) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    const ms = pending.timeoutMs || 45000;
    pending.timer = setTimeout(() => {
      pendingRpcCalls.delete(id);
      if (activeCompileRpcId === id) {
        activeCompileRpcId = null;
        pumpCompileQueue();
      }
      const err = new Error('Χρονικό όριο εκτέλεσης BusyTeX');
      err.mgTransient = true;
      pending.reject(err);
    }, ms);
  }

  function pumpCompileQueue() {
    if (activeCompileRpcId !== null) return;
    if (!runnerReady || !runnerFrame?.contentWindow) return;

    while (compileQueue.length > 0) {
      const next = compileQueue.shift();
      const pending = pendingRpcCalls.get(next.id);
      if (!pending) continue;

      if (next.gen !== undefined && (next.gen !== engineGeneration || activeEngine !== ENGINE_BUSYTEX)) {
        pendingRpcCalls.delete(next.id);
        const err = new Error('Αλλαγή μηχανής απόδοσης BusyTeX');
        err.mgTransient = true;
        pending.reject(err);
        continue;
      }

      activeCompileRpcId = next.id;
      startRpcWatchdog(next.id);
      try {
        runnerFrame.contentWindow.postMessage(next.msg, '*');
      } catch (err) {
        if (pending.timer) clearTimeout(pending.timer);
        pendingRpcCalls.delete(next.id);
        activeCompileRpcId = null;
        pending.reject(err);
        continue;
      }
      return;
    }
  }

  function drainStaleCompileQueue() {
    for (let i = compileQueue.length - 1; i >= 0; i--) {
      const item = compileQueue[i];
      if (item.gen !== undefined && (item.gen !== engineGeneration || activeEngine !== ENGINE_BUSYTEX)) {
        compileQueue.splice(i, 1);
        const pending = pendingRpcCalls.get(item.id);
        if (pending) {
          pendingRpcCalls.delete(item.id);
          const err = new Error('Αλλαγή μηχανής απόδοσης BusyTeX');
          err.mgTransient = true;
          pending.reject(err);
        }
      }
    }
  }

  function installRunnerMessageListener() {
    if (runnerMessageBound || typeof window === 'undefined') return;
    runnerMessageBound = true;
    window.addEventListener('message', event => {
      if (!runnerFrame?.contentWindow || event.source !== runnerFrame.contentWindow) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'mg-busytex-runner-ready') {
        runnerReady = true;
        runnerLoadFailed = false;
        const queued = runnerOutboundQueue.splice(0);
        for (const item of queued) {
          const pending = pendingRpcCalls.get(item.id);
          if (!pending) continue;
          startRpcWatchdog(item.id);
          try {
            runnerFrame.contentWindow.postMessage(item.msg, '*');
          } catch (err) {
            if (pending.timer) clearTimeout(pending.timer);
            pendingRpcCalls.delete(item.id);
            pending.reject(err);
          }
        }
        pumpCompileQueue();
        return;
      }

      if (msg.type === 'mg-busytex-progress' && msg.progress) {
        lastWorkerProgress = msg.progress;
        if (msg.progress.status === 'ready' || msg.progress.phase === 'ready' || msg.progress.phase === 'done') {
          runnerEngineInitialized = true;
        }
        if (activeCompileRpcId !== null) {
          startRpcWatchdog(activeCompileRpcId);
        }
        updateBusyTexProgressUi();
        return;
      }

      if (msg.type === 'mg-busytex-result' || msg.type === 'mg-busytex-warmup-result') {
        const pending = pendingRpcCalls.get(msg.id);
        if (activeCompileRpcId === msg.id) {
          activeCompileRpcId = null;
        }
        if (pending) {
          pendingRpcCalls.delete(msg.id);
          if (pending.timer) clearTimeout(pending.timer);
          if (msg.ok) {
            runnerEngineInitialized = true;
            pending.resolve(msg.result || { ok: true });
          } else {
            const rawErr = msg.error || 'Αποτυχία μεταγλώττισης BusyTeX';
            const tr = typeof globalThis !== 'undefined' && typeof globalThis.__mgTranslateLatexError === 'function'
              ? globalThis.__mgTranslateLatexError
              : null;
            pending.reject(new Error(tr ? tr(rawErr) : rawErr));
          }
        }
        pumpCompileQueue();
      }
    });
  }

  function ensureBusyTexRunnerFrame() {
    if (typeof document === 'undefined' || !document.body) return null;
    if (runnerFrame && document.body.contains(runnerFrame)) {
      if (!runnerLoadFailed) return runnerFrame;
      try { runnerFrame.remove(); } catch { }
      runnerFrame = null;
      runnerReady = false;
      runnerLoadFailed = false;
    }
    const runnerUrl = getExtensionRuntimeUrl('busytex-runner.html');
    if (!runnerUrl) {
      runnerLoadFailed = true;
      return null;
    }
    installRunnerMessageListener();
    runnerReady = false;
    runnerLoadFailed = false;
    const frame = document.createElement('iframe');
    frame.id = BUSYTEX_RUNNER_FRAME_ID;
    frame.src = runnerUrl;
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0.001;pointer-events:none;z-index:-1;';
    frame.addEventListener('error', () => {
      runnerLoadFailed = true;
    });
    document.body.appendChild(frame);
    runnerFrame = frame;
    return frame;
  }

  function callBusyTexRunner(payload, timeoutMs = null, gen = undefined) {
    const frame = ensureBusyTexRunnerFrame();
    if (!frame || runnerLoadFailed) {
      const err = new Error('Ο μεταγλωττιστής BusyTeX δεν είναι διαθέσιμος');
      err.mgTransient = true;
      return Promise.reject(err);
    }
    const id = ++rpcSeq;
    const msg = { ...payload, id };
    const isCompile = payload?.type === 'mg-busytex-compile';
    const effectiveTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : (runnerEngineInitialized ? 45000 : 120000);

    return new Promise((resolve, reject) => {
      pendingRpcCalls.set(id, {
        resolve,
        reject,
        timer: null,
        timeoutMs: effectiveTimeout,
        isCompile,
      });

      if (isCompile) {
        compileQueue.push({ id, msg, timeoutMs: effectiveTimeout, gen });
        pumpCompileQueue();
        return;
      }

      if (runnerReady && frame.contentWindow) {
        startRpcWatchdog(id);
        try {
          frame.contentWindow.postMessage(msg, '*');
        } catch (err) {
          const p = pendingRpcCalls.get(id);
          if (p?.timer) clearTimeout(p.timer);
          pendingRpcCalls.delete(id);
          reject(err);
        }
      } else {
        runnerOutboundQueue.push({ id, msg });
      }
    });
  }

  function buildBusyTexForumNode(res, displayMode, formula, doc = document) {
    const host = doc.createElement('span');
    host.className = 'mg-busytex-forum-host';
    host.setAttribute('data-mg-engine', ENGINE_BUSYTEX);
    host.setAttribute('data-busytex-display', displayMode ? '1' : '0');

    const img = doc.createElement('img');
    img.className = 'mg-busytex-forum-img';
    img.src = res.dataUrl;
    img.alt = String(formula ?? '');
    img.setAttribute('draggable', 'false');

    const wEm = Number(res.widthEm) || 0;
    const hEm = Number(res.heightEm) || 0;
    if (wEm > 0 && hEm > 0) {
      img.style.width = `${wEm.toFixed(4)}em`;
      img.style.height = `${hEm.toFixed(4)}em`;
    }
    if (!displayMode && Number.isFinite(res.depthEm)) {
      img.style.verticalAlign = `${(-res.depthEm).toFixed(4)}em`;
    } else if (!displayMode) {
      img.style.verticalAlign = 'middle';
    }

    host.appendChild(img);
    return host;
  }

  function findBlockContainer(el) {
    let cur = el?.parentElement;
    while (cur && cur.tagName !== 'BODY' && cur.tagName !== 'HTML') {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const disp = window.getComputedStyle(cur)?.display;
          if (disp && disp !== 'inline' && disp !== 'contents') {
            return cur;
          }
        } catch { }
      } else if (/^(DIV|P|BLOCKQUOTE|TD|TH|LI|SECTION|ARTICLE|MAIN)$/.test(cur.tagName || '')) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return el?.ownerDocument?.body || null;
  }

  function getContainerInnerWidth(container) {
    if (!container) return 0;
    let w = Number(container.clientWidth) || Number(container.getBoundingClientRect?.()?.width) || 0;
    if (!w) return 0;
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const cs = window.getComputedStyle(container);
        const pl = parseFloat(cs?.paddingLeft) || 0;
        const pr = parseFloat(cs?.paddingRight) || 0;
        w = Math.max(0, w - pl - pr);
      }
    } catch { }
    return w;
  }

  function getInlineMathContentWidth(el) {
    if (!el) return 0;
    const inner = el.querySelector?.('.mg-busytex-forum-img, .mg-tikz-svg, .mg-tikz-host, mjx-container[jax="SVG"] > svg, mjx-container[jax="SVG"], .katex');
    const target = inner || el;
    const rectW = Number(target.getBoundingClientRect?.()?.width) || 0;
    const scrollW = el.classList?.contains?.('mg-math-scroll-x')
      ? (Number(el.scrollWidth) || 0)
      : (Number(target.scrollWidth) || 0);
    return Math.max(rectW, scrollW);
  }

  function syncOverflowForElement(el) {
    if (!el || el.isConnected === false) return;
    const isDisplay =
      el.getAttribute?.('data-display') === 'true' ||
      el.classList?.contains?.('mg-tex-display') ||
      Boolean(el.querySelector?.('.katex-display') || /\bkatex-display\b/.test(el.innerHTML || ''));
    if (isDisplay) {
      el.classList?.remove?.('mg-math-scroll-x');
      return;
    }
    const container = findBlockContainer(el);
    const availW = getContainerInnerWidth(container);
    if (availW <= 0) return;
    const contentW = getInlineMathContentWidth(el);
    if (contentW > availW + 2) {
      el.classList?.add?.('mg-math-scroll-x');
    } else {
      el.classList?.remove?.('mg-math-scroll-x');
    }
  }

  function syncAllOverflowElements(rootNode) {
    const scope = rootNode || (typeof document !== 'undefined' ? (document.body || document.documentElement) : null);
    if (!scope?.querySelectorAll) return;
    try {
      scope.querySelectorAll(`.${OVERRIDE_CLASS}`).forEach(el => syncOverflowForElement(el));
    } catch { }
  }

  // --- Embedded lightweight TikZ-to-SVG engine for forum override (matches js/core/tikz-svg.js) ---
  let forumTikzUid = 0;
  const TKZ_CM = 96 / 2.54;
  const TKZ_PT = 96 / 72;
  const TKZ_MM = TKZ_CM / 10;
  const TKZ_EM = 16;
  const TKZ_COLORS = {
    black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008800', blue: '#0000ff',
    cyan: '#06b6d4', magenta: '#d946ef', yellow: '#eab308', orange: '#f97316', violet: '#7c3aed',
    purple: '#9333ea', pink: '#ec4899', brown: '#92400e', lime: '#84cc16', olive: '#65a30d',
    teal: '#0d9488', gray: '#6b7280', grey: '#6b7280', darkgray: '#374151', darkgrey: '#374151',
    lightgray: '#d1d5db', lightgrey: '#d1d5db', none: 'none',
  };
  const TKZ_WIDTHS_PT = {
    'ultra thin': 0.1, 'very thin': 0.2, thin: 0.4, semithick: 0.6,
    thick: 0.8, 'very thick': 1.2, 'ultra thick': 1.6,
  };
  const TKZ_SYMS = [
    ['\\alpha', 'α'], ['\\beta', 'β'], ['\\gamma', 'γ'], ['\\delta', 'δ'], ['\\varepsilon', 'ε'],
    ['\\epsilon', 'ϵ'], ['\\zeta', 'ζ'], ['\\eta', 'η'], ['\\theta', 'θ'], ['\\vartheta', 'ϑ'],
    ['\\iota', 'ι'], ['\\kappa', 'κ'], ['\\lambda', 'λ'], ['\\mu', 'μ'], ['\\nu', 'ν'],
    ['\\xi', 'ξ'], ['\\pi', 'π'], ['\\rho', 'ρ'], ['\\sigma', 'σ'], ['\\tau', 'τ'],
    ['\\upsilon', 'υ'], ['\\varphi', 'φ'], ['\\phi', 'ϕ'], ['\\chi', 'χ'], ['\\psi', 'ψ'],
    ['\\omega', 'ω'], ['\\Gamma', 'Γ'], ['\\Delta', 'Δ'], ['\\Theta', 'Θ'], ['\\Lambda', 'Λ'],
    ['\\Xi', 'Ξ'], ['\\Pi', 'Π'], ['\\Sigma', 'Σ'], ['\\Phi', 'Φ'], ['\\Psi', 'Ψ'],
    ['\\Omega', 'Ω'], ['\\infty', '∞'], ['\\pm', '±'], ['\\times', '×'], ['\\cdot', '·'],
    ['\\div', '÷'], ['\\leq', '≤'], ['\\le', '≤'], ['\\geq', '≥'], ['\\ge', '≥'],
    ['\\neq', '≠'], ['\\ne', '≠'], ['\\approx', '≈'], ['\\to', '→'], ['\\rightarrow', '→'],
    ['\\leftarrow', '←'], ['\\deg', '°'], ['\\circ', '°'], ['\\ldots', '…'], ['\\cdots', '⋯'],
    ['\\mathbb{R}', 'ℝ'], ['\\mathbb{N}', 'ℕ'], ['\\mathbb{Z}', 'ℤ'],
  ];
  const TKZ_ENV_RE = /\\begin\s*\{\s*tikzpicture\s*\}(?:\s*\[([\s\S]*?)\])?([\s\S]*?)\\end\s*\{\s*tikzpicture\s*\}/;
  const TKZ_ENV_G_RE = /\\begin\s*\{\s*tikzpicture\s*\}(?:\s*\[([\s\S]*?)\])?([\s\S]*?)\\end\s*\{\s*tikzpicture\s*\}/g;

  function hasTikzPicture(raw) {
    return TKZ_ENV_RE.test(String(raw ?? ''));
  }

  function stripTikzWrappers(raw) {
    let s = String(raw ?? '').trim();
    if (s.startsWith('\\[') && s.endsWith('\\]') && s.indexOf('\\]', 2) === s.length - 2) s = s.slice(2, -2).trim();
    else if (s.startsWith('\\(') && s.endsWith('\\)') && s.indexOf('\\)', 2) === s.length - 2) s = s.slice(2, -2).trim();
    else if (s.startsWith('$$') && s.endsWith('$$') && s.length >= 4) s = s.slice(2, -2).trim();
    return s.replace(/^(?:\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle)\s*)+/g, '').trim();
  }

  function splitTikzSegments(raw) {
    const cleaned = stripTikzWrappers(raw);
    const out = [];
    let last = 0;
    TKZ_ENV_G_RE.lastIndex = 0;
    let m;
    while ((m = TKZ_ENV_G_RE.exec(cleaned)) !== null) {
      if (m.index > last) {
        const before = cleaned.slice(last, m.index).trim();
        if (before) out.push({ type: 'math', content: before });
      }
      out.push({ type: 'tikz', options: m[1] || '', body: m[2] || '', raw: m[0] });
      last = m.index + m[0].length;
    }
    if (last < cleaned.length) {
      const tail = cleaned.slice(last).trim();
      if (tail) out.push({ type: 'math', content: tail });
    }
    return out;
  }

  function tkzEsc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function tkzSplitComma(str) {
    const res = [];
    let cur = '', p = 0, b = 0, k = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '{') b++; else if (ch === '}' && b > 0) b--;
      else if (ch === '(') p++; else if (ch === ')' && p > 0) p--;
      else if (ch === '[') k++; else if (ch === ']' && k > 0) k--;
      if (ch === ',' && !b && !p && !k) { if (cur.trim()) res.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) res.push(cur.trim());
    return res;
  }

  function tkzEval(exprStr, vars = {}) {
    let src = String(exprStr ?? '').trim();
    if (!src) return NaN;
    for (const [k, v] of Object.entries(vars)) {
      src = src.replace(new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'g'), `(${Number(v)})`);
    }
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        const m = src.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
        if (!m) return NaN;
        toks.push({ t: 'n', v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
        const id = m[0];
        if (id === 'r' && toks.length) toks.push({ t: 'r' });
        else toks.push({ t: 'i', v: id });
        i += id.length; continue;
      }
      if ('+-*/^(),?:'.includes(ch)) { toks.push({ t: 'o', v: ch }); i++; continue; }
      return NaN;
    }
    let pos = 0;
    const pk = () => toks[pos] || null;
    const nx = () => toks[pos++];
    function pTern() {
      let c = pAdd();
      if (pk()?.t === 'o' && pk().v === '?') { nx(); const a = pTern(); if (pk()?.v === ':') nx(); return c ? a : pTern(); }
      return c;
    }
    function pAdd() {
      let l = pMul();
      while (pk()?.t === 'o' && (pk().v === '+' || pk().v === '-')) { const op = nx().v; l = op === '+' ? l + pMul() : l - pMul(); }
      return l;
    }
    function pMul() {
      let l = pPow();
      while (pk()?.t === 'o' && (pk().v === '*' || pk().v === '/')) { const op = nx().v; l = op === '*' ? l * pPow() : l / pPow(); }
      return l;
    }
    function pPow() {
      let b = pUn();
      if (pk()?.t === 'o' && pk().v === '^') { nx(); b = Math.pow(b, pPow()); }
      return b;
    }
    function pUn() {
      if (pk()?.t === 'o' && (pk().v === '+' || pk().v === '-')) { const op = nx().v; const v = pUn(); return op === '-' ? -v : v; }
      let v = pPrim();
      if (pk()?.t === 'r') { nx(); v = (v * 180) / Math.PI; }
      return v;
    }
    function pPrim() {
      const tk = pk();
      if (!tk) return NaN;
      if (tk.t === 'n') { nx(); return tk.v; }
      if (tk.t === 'o' && tk.v === '(') { nx(); const v = pTern(); if (pk()?.v === ')') nx(); return v; }
      if (tk.t === 'i') {
        nx(); const nm = tk.v.toLowerCase();
        if (pk()?.v === '(') {
          nx(); const args = [];
          if (pk()?.v !== ')') {
            args.push(pTern());
            while (pk()?.v === ',') { nx(); args.push(pTern()); }
          }
          if (pk()?.v === ')') nx();
          const dg = a => (a * Math.PI) / 180;
          switch (nm) {
            case 'sin': return Math.sin(dg(args[0]));
            case 'cos': return Math.cos(dg(args[0]));
            case 'tan': return Math.tan(dg(args[0]));
            case 'asin': return (Math.asin(args[0]) * 180) / Math.PI;
            case 'acos': return (Math.acos(args[0]) * 180) / Math.PI;
            case 'atan': return (Math.atan(args[0]) * 180) / Math.PI;
            case 'atan2': return (Math.atan2(args[0], args[1]) * 180) / Math.PI;
            case 'deg': return (args[0] * 180) / Math.PI;
            case 'rad': return (args[0] * Math.PI) / 180;
            case 'sqrt': return Math.sqrt(args[0]);
            case 'abs': return Math.abs(args[0]);
            case 'ln': return Math.log(args[0]);
            case 'log': return Math.log10(args[0]);
            case 'exp': return Math.exp(args[0]);
            case 'floor': return Math.floor(args[0]);
            case 'ceil': return Math.ceil(args[0]);
            case 'round': return Math.round(args[0]);
            case 'min': return Math.min(...args);
            case 'max': return Math.max(...args);
            default: return NaN;
          }
        }
        if (nm === 'pi') return Math.PI;
        if (nm === 'e') return Math.E;
      }
      return NaN;
    }
    const out = pTern();
    return Number.isFinite(out) ? out : NaN;
  }

  function tkzDim(raw, defPx = TKZ_PT) {
    const s = String(raw ?? '').trim();
    const m = s.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(cm|mm|pt|px|in|em)?$/i);
    if (!m) { const v = tkzEval(s); return Number.isFinite(v) ? v * defPx : NaN; }
    const num = parseFloat(m[1]), u = (m[2] || '').toLowerCase();
    if (!u) return num * defPx;
    if (u === 'cm') return num * TKZ_CM;
    if (u === 'mm') return num * TKZ_MM;
    if (u === 'pt') return num * TKZ_PT;
    if (u === 'in') return num * 96;
    if (u === 'em') return num * TKZ_EM;
    return num;
  }

  function tkzColor(raw) {
    const r = String(raw ?? '').trim().toLowerCase();
    if (!r) return null;
    if (r === 'none') return 'none';
    if (r.includes('!')) {
      const pts = r.split('!').map(x => x.trim()).filter(Boolean);
      const hex = c => {
        let h = (TKZ_COLORS[c] || (/^#[0-9a-f]{3,6}$/.test(c) ? c : '#000000')).replace('#', '');
        if (h.length === 3) h = h.split('').map(x => x + x).join('');
        return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
      };
      const [r1, g1, b1] = hex(pts[0]);
      const pct = Math.max(0, Math.min(100, parseFloat(pts[1]) || 50)) / 100;
      const [r2, g2, b2] = hex(pts[2] || 'white');
      return '#' + [Math.round(r1 * pct + r2 * (1 - pct)), Math.round(g1 * pct + g2 * (1 - pct)), Math.round(b1 * pct + b2 * (1 - pct))].map(n => n.toString(16).padStart(2, '0')).join('');
    }
    if (TKZ_COLORS[r]) return TKZ_COLORS[r];
    if (/^#[0-9a-f]{3,8}$/i.test(r)) return r;
    return null;
  }

  function tkzReadGrp(s, i, o = '{', c = '}') {
    if (s[i] !== o) return null;
    let d = 0;
    for (let k = i; k < s.length; k++) {
      if (s[k] === '\\') { k++; continue; }
      if (s[k] === o) d++;
      else if (s[k] === c) { d--; if (d === 0) return { content: s.slice(i + 1, k), endIdx: k + 1 }; }
    }
    return null;
  }

  function tkzSkipWs(s, i) { while (i < s.length && /\s/.test(s[i])) i++; return i; }

  function tkzApplyOpts(base, rawOpts, defPaint = null) {
    const st = { ...base };
    if (defPaint === 'draw' && !st.stroke) st.stroke = 'ink';
    if (defPaint === 'fill' && !st.fill) st.fill = 'ink';
    if (defPaint === 'filldraw') { if (!st.stroke) st.stroke = 'ink'; if (!st.fill) st.fill = 'ink'; }
    if (!rawOpts || !rawOpts.trim()) return st;
    for (const item of tkzSplitComma(rawOpts)) {
      const t = item.trim();
      if (!t) continue;
      if (t === '->') { st.arrowStart = null; st.arrowEnd = st.arrowTip || 'stealth'; continue; }
      if (t === '<-') { st.arrowStart = st.arrowTip || 'stealth'; st.arrowEnd = null; continue; }
      if (t === '<->') { st.arrowStart = st.arrowTip || 'stealth'; st.arrowEnd = st.arrowTip || 'stealth'; continue; }
      if (t.startsWith('>=')) {
        const tip = t.slice(2).trim().toLowerCase();
        st.arrowTip = tip.includes('latex') ? 'latex' : (tip.includes('to') ? 'to' : 'stealth');
        if (st.arrowEnd) st.arrowEnd = st.arrowTip;
        if (st.arrowStart) st.arrowStart = st.arrowTip;
        continue;
      }
      const eq = t.indexOf('=');
      if (eq === -1) {
        const lw = t.toLowerCase();
        if (TKZ_WIDTHS_PT[lw] !== undefined) { st.lineWidthPx = TKZ_WIDTHS_PT[lw] * TKZ_PT; continue; }
        if (lw === 'draw') { if (!st.stroke) st.stroke = 'ink'; continue; }
        if (lw === 'fill') { if (!st.fill) st.fill = 'ink'; continue; }
        if (lw === 'dashed' || lw === 'densely dashed') { st.dashArray = '4,3'; continue; }
        if (lw === 'dotted' || lw === 'densely dotted') { st.dashArray = '1.2,2.4'; continue; }
        if (lw === 'solid') { st.dashArray = null; continue; }
        if (lw === 'midway') { st.pos = 0.5; continue; }
        if (/^(above|below|left|right|center|above left|above right|below left|below right)$/.test(lw)) { st.anchor = lw; continue; }
        const rc = tkzColor(t);
        if (rc) {
          const c = rc === '#000000' ? 'ink' : rc;
          if (defPaint === 'fill') st.fill = c; else if (defPaint === 'filldraw') { st.stroke = c; st.fill = c; } else st.stroke = c;
        }
        continue;
      }
      const k = t.slice(0, eq).trim().toLowerCase(), v = t.slice(eq + 1).trim();
      if (k === 'x') { const px = tkzDim(v, TKZ_CM); if (px > 0) st.unitX = px; }
      else if (k === 'y') { const px = tkzDim(v, TKZ_CM); if (px > 0) st.unitY = px; }
      else if (k === 'scale') { const sc = tkzEval(v); if (sc > 0) { st.xscale *= sc; st.yscale *= sc; } }
      else if (k === 'xscale') { const sc = tkzEval(v); if (Number.isFinite(sc) && sc !== 0) st.xscale *= sc; }
      else if (k === 'yscale') { const sc = tkzEval(v); if (Number.isFinite(sc) && sc !== 0) st.yscale *= sc; }
      else if (k === 'line width') { const px = tkzDim(v, TKZ_PT); if (px >= 0) st.lineWidthPx = px; }
      else if (k === 'line cap') { st.lineCap = v.toLowerCase() === 'rect' ? 'square' : (v.toLowerCase() === 'round' ? 'round' : 'butt'); }
      else if (k === 'line join') { const j = v.toLowerCase(); st.lineJoin = (j === 'round' || j === 'bevel') ? j : 'miter'; }
      else if (k === 'color') { const rc = tkzColor(v); if (rc) { const c = rc === '#000000' ? 'ink' : rc; if (defPaint === 'fill') st.fill = c; else st.stroke = c; st.textColor = c; } }
      else if (k === 'draw') { const rc = tkzColor(v); if (rc) st.stroke = rc === '#000000' ? 'ink' : rc; }
      else if (k === 'fill') { const rc = tkzColor(v); if (rc) st.fill = rc === '#000000' ? 'ink' : rc; }
      else if (k === 'opacity') { const o = tkzEval(v); if (Number.isFinite(o)) st.opacity = Math.max(0, Math.min(1, o)); }
      else if (k === 'fill opacity') { const o = tkzEval(v); if (Number.isFinite(o)) st.fillOpacity = Math.max(0, Math.min(1, o)); }
      else if (k === 'pos') { const p = tkzEval(v); if (Number.isFinite(p)) st.pos = Math.max(0, Math.min(1, p)); }
      else if (k === 'step') { const s = tkzEval(v.replace(/cm|pt|mm/gi, '')); if (s > 0) { st.xStep = s; st.yStep = s; } }
      else if (k === 'domain') { const dm = v.split(':'); if (dm.length === 2) { const a = tkzEval(dm[0]), b = tkzEval(dm[1]); if (Number.isFinite(a) && Number.isFinite(b)) { st.domainStart = a; st.domainEnd = b; } } }
      else if (k === 'samples') { const sm = Math.round(tkzEval(v)); if (sm >= 2) st.samples = Math.min(300, sm); }
    }
    return st;
  }

  function renderForumTikzToSvg(optStr, rawBody, inkColor = 'currentColor') {
    const uid = ++forumTikzUid;
    const baseSt = tkzApplyOpts({
      unitX: TKZ_CM, unitY: TKZ_CM, xscale: 1, yscale: 1, xshiftPx: 0, yshiftPx: 0,
      stroke: null, fill: null, lineWidthPx: 0.4 * TKZ_PT, lineCap: 'butt', lineJoin: 'miter',
      dashArray: null, opacity: 1, fillOpacity: 1, arrowStart: null, arrowEnd: null, arrowTip: 'stealth',
      textColor: null, fontScale: 1, anchor: 'center', pos: 0.5, xStep: 1, yStep: 1,
      domainStart: -5, domainEnd: 5, samples: 36,
    }, optStr);
    const vars = {}, named = new Map(), els = [], defs = new Map();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const track = (x, y, pad = 0) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x - pad < minX) minX = x - pad;
      if (x + pad > maxX) maxX = x + pad;
      if (y - pad < minY) minY = y - pad;
      if (y + pad > maxY) maxY = y + pad;
    };
    const markerId = (kind, colKey) => {
      const col = colKey === 'ink' ? inkColor : (colKey || inkColor);
      const id = `mg-tkz-${uid}-${kind}-${col.replace(/[^a-zA-Z0-9]/g, '')}`;
      if (!defs.has(id)) {
        const shape = kind === 'to'
          ? `<path d="M -6,-3.2 L 0,0 L -6,3.2" fill="none" stroke="${tkzEsc(col)}" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`
          : `<path d="${kind === 'latex' ? 'M 0,0 L -9,-3.2 L -9,3.2 Z' : 'M 0,0 L -8,-3 L -6,0 L -8,3 Z'}" fill="${tkzEsc(col)}" stroke="none"/>`;
        defs.set(id, `<marker id="${id}" viewBox="-10 -5 12 10" refX="-1" refY="0" markerWidth="9" markerHeight="9" orient="auto-start-reverse" markerUnits="userSpaceOnUse">${shape}</marker>`);
      }
      return id;
    };
    const parsePt = (spec, st, isRel) => {
      const s = spec.trim();
      if (named.has(s) && !s.includes(',') && !s.includes(':')) return { ...named.get(s) };
      const colIdx = s.indexOf(':');
      if (colIdx !== -1 && !s.includes(',')) {
        const ang = tkzEval(s.slice(0, colIdx), vars), rad = tkzEval(s.slice(colIdx + 1).replace(/cm|pt|mm/gi, ''), vars);
        if (Number.isFinite(ang) && Number.isFinite(rad)) {
          const r = (ang * Math.PI) / 180;
          const dx = rad * Math.cos(r) * st.unitX * st.xscale, dy = -rad * Math.sin(r) * st.unitY * st.yscale;
          return isRel ? { x: dx, y: dy } : { x: dx + st.xshiftPx, y: dy + st.yshiftPx };
        }
      }
      const c = tkzSplitComma(s);
      if (c.length >= 2) {
        const xv = tkzEval(c[0], vars) * st.unitX * st.xscale, yv = tkzEval(c[1], vars) * st.unitY * st.yscale;
        if (Number.isFinite(xv) && Number.isFinite(yv)) return { x: xv + (isRel ? 0 : st.xshiftPx), y: -yv + (isRel ? 0 : st.yshiftPx) };
      }
      return null;
    };
    const cleanLabel = raw => {
      let s = String(raw ?? '').trim().replace(/^\$+|\$+$/g, '').replace(/\\(?:mathrm|textbf|text|mathbf)\s*\{([^{}]*)\}/g, '$1');
      for (const [cmd, uni] of TKZ_SYMS) { if (s.includes(cmd)) s = s.split(cmd).join(uni); }
      return s.replace(/\\[,;:\s!]/g, ' ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    };
    const emitText = (lbl, pt, st, clipId) => {
      const fs = Math.max(9, Math.round(12.5 * st.fontScale * 10) / 10);
      const col = st.textColor && st.textColor !== 'none' ? (st.textColor === 'ink' ? inkColor : st.textColor) : inkColor;
      let dx = 0, dy = 0, anc = 'middle', base = 'central';
      if (st.anchor.includes('left')) { anc = 'end'; dx = -5; } else if (st.anchor.includes('right')) { anc = 'start'; dx = 5; }
      if (st.anchor.includes('above')) { base = 'auto'; dy = -6; } else if (st.anchor.includes('below')) { base = 'hanging'; dy = 6; }
      const tx = pt.x + dx, ty = pt.y + dy, estW = Math.max(8, lbl.length * fs * 0.62);
      const lx = anc === 'end' ? tx - estW : (anc === 'start' ? tx : tx - estW / 2);
      track(lx, ty - fs * 0.6, 3); track(lx + estW, ty + fs * 0.6, 3);
      els.push(`<text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" fill="${tkzEsc(col)}" font-family="Latin Modern Roman, KaTeX_Main, Georgia, serif" font-size="${fs}" text-anchor="${anc}" dominant-baseline="${base}"${clipId ? ` clip-path="url(#${clipId})"` : ''}>${tkzEsc(lbl)}</text>`);
    };

    let cleaned = String(rawBody ?? '').split(/\r?\n/).map(l => l.replace(/(^|[^\\])%.*/, '$1')).join('\n');
    cleaned = cleaned.replace(/\\pgfmathsetmacro\s*\{\s*(\\[A-Za-z]+)\s*\}\s*\{([^{}]*)\}/g, (_, nm, ex) => {
      const v = tkzEval(ex, vars); if (Number.isFinite(v)) vars[nm] = v; return '';
    });
    for (let pass = 0; pass < 4; pass++) {
      const fi = cleaned.search(/\\foreach\b/);
      if (fi === -1) break;
      let c = tkzSkipWs(cleaned, fi + 8);
      const vm = cleaned.slice(c).match(/^(\\[A-Za-z]+)/);
      if (!vm) break;
      c = tkzSkipWs(cleaned, c + vm[1].length);
      if (!cleaned.slice(c).startsWith('in')) break;
      const lg = tkzReadGrp(cleaned, tkzSkipWs(cleaned, c + 2), '{', '}');
      if (!lg) break;
      const bg = tkzReadGrp(cleaned, tkzSkipWs(cleaned, lg.endIdx), '{', '}');
      if (!bg) break;
      const rawItems = tkzSplitComma(lg.content), items = [];
      if (rawItems.includes('...')) {
        const di = rawItems.indexOf('...'), a = tkzEval(rawItems[0], vars), b = tkzEval(rawItems[di + 1], vars);
        const s2 = di >= 2 ? tkzEval(rawItems[1], vars) : (b >= a ? a + 1 : a - 1), step = s2 - a;
        if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(step) > 1e-6) {
          for (let k = 0, v = a; k < 100 && (step > 0 ? v <= b + 1e-6 : v >= b - 1e-6); k++, v += step) items.push(String(Number(v.toFixed(6))));
        }
      } else items.push(...rawItems);
      const vr = new RegExp(vm[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z])', 'g');
      cleaned = cleaned.slice(0, fi) + items.map(it => bg.content.replace(vr, it)).join('\n') + cleaned.slice(bg.endIdx);
    }

    const walkStmts = (src, scopeSt, clipId = null) => {
      let i = 0;
      while (i < src.length) {
        i = tkzSkipWs(src, i);
        if (i >= src.length) break;
        if (src.startsWith('\\begin{scope}', i)) {
          let c = tkzSkipWs(src, i + 13), so = '';
          if (src[c] === '[') { const g = tkzReadGrp(src, c, '[', ']'); if (g) { so = g.content; c = g.endIdx; } }
          const ep = src.indexOf('\\end{scope}', c);
          walkStmts(src.slice(c, ep === -1 ? src.length : ep), tkzApplyOpts(scopeSt, so), clipId);
          i = ep === -1 ? src.length : ep + 11;
          continue;
        }
        const cm = src.slice(i).match(/^\\(draw|filldraw|fill|path|shade|shadedraw|clip|node|coordinate)\b/);
        if (!cm) { i++; continue; }
        const cmd = cm[1];
        let c = i + cm[0].length, end = c, br = 0, bk = 0;
        while (end < src.length) {
          if (src[end] === '\\') { end += 2; continue; }
          if (src[end] === '{') br++; else if (src[end] === '}' && br > 0) br--;
          else if (src[end] === '[') bk++; else if (src[end] === ']' && bk > 0) bk--;
          else if (src[end] === ';' && !br && !bk) break;
          end++;
        }
        const body = src.slice(c, end);
        i = end < src.length ? end + 1 : src.length;
        const defPaint = cmd === 'draw' ? 'draw' : (cmd === 'fill' ? 'fill' : ((cmd === 'filldraw' || cmd === 'shade' || cmd === 'shadedraw') ? 'filldraw' : null));
        let p = tkzSkipWs(body, 0), opt = '';
        if (body[p] === '[') { const g = tkzReadGrp(body, p, '[', ']'); if (g) { opt = g.content; p = g.endIdx; } }
        const st = tkzApplyOpts(scopeSt, opt, defPaint);
        if (cmd === 'coordinate') {
          const m = body.slice(p).match(/^\s*\(([^)]+)\)\s+at\s+\(([^)]+)\)/);
          if (m) { const pt = parsePt(m[2], st, false); if (pt) named.set(m[1].trim(), pt); }
          continue;
        }
        if (cmd === 'node') {
          const rest = body.slice(p);
          let rc = tkzSkipWs(rest, 0), nm = '';
          if (rest[rc] === '(') { const g = tkzReadGrp(rest, rc, '(', ')'); if (g) { nm = g.content.trim(); rc = tkzSkipWs(rest, g.endIdx); } }
          if (rest[rc] === '[') { const g = tkzReadGrp(rest, rc, '[', ']'); if (g) rc = tkzSkipWs(rest, g.endIdx); }
          let pt = { x: st.xshiftPx, y: st.yshiftPx };
          if (rest.slice(rc).startsWith('at')) {
            rc = tkzSkipWs(rest, rc + 2);
            if (rest[rc] === '(') { const g = tkzReadGrp(rest, rc, '(', ')'); if (g) { const parsed = parsePt(g.content, st, false); if (parsed) pt = parsed; rc = tkzSkipWs(rest, g.endIdx); } }
          }
          if (nm) named.set(nm, pt);
          if (rest[rc] === '{') { const tg = tkzReadGrp(rest, rc, '{', '}'); if (tg) { const l = cleanLabel(tg.content); if (l) emitText(l, pt, st, clipId); } }
          continue;
        }
        const segs = [], pad = Math.max(2, st.lineWidthPx * 0.8 + (st.arrowStart || st.arrowEnd ? 7 : 0));
        let curPt = null, startPt = null, prevPt = null, opMode = 'move';
        const resPt = (sp, rel) => {
          if (rel && curPt) { const d = parsePt(sp, st, true); return d ? { x: curPt.x + d.x, y: curPt.y + d.y } : null; }
          return parsePt(sp, st, false);
        };
        while (p < body.length) {
          p = tkzSkipWs(body, p);
          if (p >= body.length) break;
          if (body.startsWith('--', p)) { opMode = 'line'; p += 2; continue; }
          if (body.startsWith('|-', p)) { opMode = 'vh'; p += 2; continue; }
          if (body.startsWith('-|', p)) { opMode = 'hv'; p += 2; continue; }
          if (/^cycle\b/.test(body.slice(p))) { segs.push('Z'); if (startPt) curPt = { ...startPt }; p += 5; continue; }
          if (body.startsWith('..', p)) {
            const cm2 = body.slice(p).match(/^\.\.\s*controls\s*(\+{0,2})\(([^)]+)\)(?:\s*and\s*(\+{0,2})\(([^)]+)\))?\s*\.\.\s*(\+{0,2})\(([^)]+)\)/);
            if (cm2 && curPt) {
              const c1 = resPt(cm2[2], cm2[1].length > 0), c2 = cm2[4] ? resPt(cm2[4], cm2[3].length > 0) : c1, ep = resPt(cm2[6], cm2[5].length > 0);
              if (c1 && c2 && ep) {
                segs.push(`C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)} ${c2.x.toFixed(2)} ${c2.y.toFixed(2)} ${ep.x.toFixed(2)} ${ep.y.toFixed(2)}`);
                track(c1.x, c1.y, pad); track(c2.x, c2.y, pad); track(ep.x, ep.y, pad);
                prevPt = curPt; curPt = ep; p += cm2[0].length; continue;
              }
            }
            p += 2; continue;
          }
          if (/^rectangle\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 9);
            let rel = 0; if (body.startsWith('++', p)) { rel = 2; p += 2; } else if (body[p] === '+') { rel = 1; p += 1; }
            p = tkzSkipWs(body, p);
            if (body[p] === '(') {
              const g = tkzReadGrp(body, p, '(', ')');
              if (g && curPt) {
                const p2 = resPt(g.content, rel > 0);
                if (p2) {
                  const rx = Math.min(curPt.x, p2.x), ry = Math.min(curPt.y, p2.y), rw = Math.abs(p2.x - curPt.x), rh = Math.abs(p2.y - curPt.y);
                  segs.push(`M ${rx.toFixed(2)} ${ry.toFixed(2)} H ${(rx + rw).toFixed(2)} V ${(ry + rh).toFixed(2)} H ${rx.toFixed(2)} Z`);
                  track(rx, ry, pad); track(rx + rw, ry + rh, pad);
                  if (rel !== 1) curPt = p2;
                }
                p = g.endIdx; continue;
              }
            }
            continue;
          }
          if (/^circle\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 6);
            let rx = 0, ry = 0;
            if (body[p] === '(') {
              const g = tkzReadGrp(body, p, '(', ')');
              if (g) { rx = Math.abs(tkzDim(g.content, st.unitX * st.xscale)); ry = Math.abs(rx * (st.unitY * st.yscale) / (st.unitX * st.xscale)); p = g.endIdx; }
            } else if (body[p] === '[') {
              const g = tkzReadGrp(body, p, '[', ']');
              if (g) { const rm = g.content.match(/radius\s*=\s*([^,\]]+)/i); if (rm) { rx = Math.abs(tkzDim(rm[1], st.unitX * st.xscale)); ry = Math.abs(tkzDim(rm[1], st.unitY * st.yscale)); } p = g.endIdx; }
            }
            if (curPt && rx > 0 && ry > 0) {
              segs.push(`M ${(curPt.x + rx).toFixed(2)} ${curPt.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(curPt.x - rx).toFixed(2)} ${curPt.y.toFixed(2)} A ${rx.toFixed(2)} ${ry.toFixed(2)} 0 1 0 ${(curPt.x + rx).toFixed(2)} ${curPt.y.toFixed(2)} Z`);
              track(curPt.x - rx, curPt.y - ry, pad); track(curPt.x + rx, curPt.y + ry, pad);
            }
            continue;
          }
          if (/^arc\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 3);
            let a0 = NaN, a1 = NaN, rx = 0, ry = 0;
            if (body[p] === '(') {
              const g = tkzReadGrp(body, p, '(', ')');
              if (g) {
                const sp = g.content.split(':');
                if (sp.length >= 3) {
                  a0 = tkzEval(sp[0], vars); a1 = tkzEval(sp[1], vars);
                  const rp = sp[2].split(/\band\b/i);
                  rx = Math.abs(tkzDim(rp[0], st.unitX * st.xscale)); ry = rp[1] ? Math.abs(tkzDim(rp[1], st.unitY * st.yscale)) : rx;
                }
                p = g.endIdx;
              }
            }
            if (curPt && Number.isFinite(a0) && Number.isFinite(a1) && rx > 0 && ry > 0) {
              const r0 = (a0 * Math.PI) / 180, cx = curPt.x - rx * Math.cos(r0), cy = curPt.y + ry * Math.sin(r0);
              const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 5));
              for (let k = 1; k <= steps; k++) {
                const ar = ((a0 + ((a1 - a0) * k) / steps) * Math.PI) / 180;
                const px = cx + rx * Math.cos(ar), py = cy - ry * Math.sin(ar);
                segs.push(`L ${px.toFixed(2)} ${py.toFixed(2)}`); track(px, py, pad);
                if (k === steps) curPt = { x: px, y: py };
              }
            }
            continue;
          }
          if (/^grid\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 4);
            let gst = st; if (body[p] === '[') { const g = tkzReadGrp(body, p, '[', ']'); if (g) { gst = tkzApplyOpts(st, g.content); p = tkzSkipWs(body, g.endIdx); } }
            let rel = 0; if (body.startsWith('++', p)) { rel = 2; p += 2; } else if (body[p] === '+') { rel = 1; p += 1; }
            p = tkzSkipWs(body, p);
            if (body[p] === '(') {
              const g = tkzReadGrp(body, p, '(', ')');
              if (g && curPt) {
                const p2 = resPt(g.content, rel > 0);
                if (p2) {
                  const gx0 = Math.min(curPt.x, p2.x), gx1 = Math.max(curPt.x, p2.x), gy0 = Math.min(curPt.y, p2.y), gy1 = Math.max(curPt.y, p2.y);
                  const sx = Math.max(4, gst.xStep * gst.unitX * gst.xscale), sy = Math.max(4, gst.yStep * gst.unitY * gst.yscale);
                  for (let gx = gx0; gx <= gx1 + 0.5; gx += sx) segs.push(`M ${gx.toFixed(2)} ${gy0.toFixed(2)} L ${gx.toFixed(2)} ${gy1.toFixed(2)}`);
                  for (let gy = gy0; gy <= gy1 + 0.5; gy += sy) segs.push(`M ${gx0.toFixed(2)} ${gy.toFixed(2)} L ${gx1.toFixed(2)} ${gy.toFixed(2)}`);
                  track(gx0, gy0, pad); track(gx1, gy1, pad);
                  if (rel !== 1) curPt = p2;
                }
                p = g.endIdx; continue;
              }
            }
            continue;
          }
          if (/^plot\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 4);
            let pst = st; if (body[p] === '[') { const g = tkzReadGrp(body, p, '[', ']'); if (g) { pst = tkzApplyOpts(st, g.content); p = tkzSkipWs(body, g.endIdx); } }
            if (body[p] === '(') {
              const g = tkzReadGrp(body, p, '(', ')');
              if (g) {
                const ep = tkzSplitComma(g.content);
                if (ep.length >= 2) {
                  const xe = ep[0].replace(/^\{|\}$/g, '').trim(), ye = ep[1].replace(/^\{|\}$/g, '').trim();
                  const vs = (xe.match(/\\[A-Za-z]+/) || ye.match(/\\[A-Za-z]+/) || ['\\x'])[0];
                  let fp = true;
                  for (let k = 0; k <= pst.samples; k++) {
                    const t = pst.domainStart + ((pst.domainEnd - pst.domainStart) * k) / pst.samples;
                    const pv = { ...vars, [vs]: t };
                    const xv = tkzEval(xe, pv), yv = tkzEval(ye, pv);
                    if (Number.isFinite(xv) && Number.isFinite(yv)) {
                      const px = xv * pst.unitX * pst.xscale + pst.xshiftPx, py = -yv * pst.unitY * pst.yscale + pst.yshiftPx;
                      segs.push(`${fp ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`); track(px, py, pad);
                      fp = false; curPt = { x: px, y: py }; if (!startPt) startPt = curPt;
                    } else fp = true;
                  }
                }
                p = g.endIdx; continue;
              }
            }
            continue;
          }
          if (/^node\b/.test(body.slice(p))) {
            p = tkzSkipWs(body, p + 4);
            let nst = st; if (body[p] === '[') { const g = tkzReadGrp(body, p, '[', ']'); if (g) { nst = tkzApplyOpts(st, g.content); p = tkzSkipWs(body, g.endIdx); } }
            if (body[p] === '(') { const g = tkzReadGrp(body, p, '(', ')'); if (g) p = tkzSkipWs(body, g.endIdx); }
            if (body[p] === '{') {
              const tg = tkzReadGrp(body, p, '{', '}');
              if (tg) {
                const lbl = cleanLabel(tg.content);
                if (lbl && curPt) {
                  const a = prevPt || curPt, b = curPt;
                  emitText(lbl, { x: a.x + (b.x - a.x) * nst.pos, y: a.y + (b.y - a.y) * nst.pos }, nst, clipId);
                }
                p = tg.endIdx; continue;
              }
            }
            continue;
          }
          let rel = 0, sp = p;
          if (body.startsWith('++', sp)) { rel = 2; sp += 2; } else if (body[sp] === '+') { rel = 1; sp += 1; }
          sp = tkzSkipWs(body, sp);
          if (body[sp] === '(') {
            const g = tkzReadGrp(body, sp, '(', ')');
            if (g) {
              const pt = resPt(g.content, rel > 0);
              if (pt) {
                if (!curPt || opMode === 'move') { segs.push(`M ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`); startPt = pt; }
                else if (opMode === 'vh') { segs.push(`V ${pt.y.toFixed(2)} H ${pt.x.toFixed(2)}`); track(curPt.x, pt.y, pad); }
                else if (opMode === 'hv') { segs.push(`H ${pt.x.toFixed(2)} V ${pt.y.toFixed(2)}`); track(pt.x, curPt.y, pad); }
                else { segs.push(`L ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`); prevPt = curPt; }
                track(pt.x, pt.y, pad);
                if (rel !== 1) curPt = pt;
              }
              opMode = 'move'; p = g.endIdx; continue;
            }
          }
          p++;
        }
        if (segs.length > 0) {
          const dAttr = segs.join(' ');
          if (cmd === 'clip') {
            const cid = `mg-tkz-clip-${uid}-${defs.size + 1}`;
            defs.set(cid, `<clipPath id="${cid}"><path d="${dAttr}"/></clipPath>`);
            clipId = cid;
            continue;
          }
          const sc = st.stroke && st.stroke !== 'none' ? (st.stroke === 'ink' ? inkColor : st.stroke) : 'none';
          const fc = st.fill && st.fill !== 'none' ? (st.fill === 'ink' ? inkColor : st.fill) : 'none';
          const at = [`d="${dAttr}"`, `fill="${tkzEsc(fc)}"`, `stroke="${tkzEsc(sc)}"`];
          if (sc !== 'none') {
            at.push(`stroke-width="${st.lineWidthPx.toFixed(2)}"`, `stroke-linecap="${st.lineCap}"`, `stroke-linejoin="${st.lineJoin}"`);
            if (st.dashArray) at.push(`stroke-dasharray="${st.dashArray}"`);
            if (st.arrowStart) at.push(`marker-start="url(#${markerId(st.arrowStart, st.stroke)})"`);
            if (st.arrowEnd) at.push(`marker-end="url(#${markerId(st.arrowEnd, st.stroke)})"`);
          }
          if (fc !== 'none' && st.fillOpacity < 1) at.push(`fill-opacity="${st.fillOpacity.toFixed(2)}"`);
          if (st.opacity < 1) at.push(`opacity="${st.opacity.toFixed(2)}"`);
          if (clipId) at.push(`clip-path="url(#${clipId})"`);
          els.push(`<path ${at.join(' ')}/>`);
        }
      }
    };
    walkStmts(cleaned, baseSt, null);
    if (els.length === 0 || !Number.isFinite(minX)) return null;
    const pad = 6, vbX = minX - pad, vbY = minY - pad, vbW = Math.max(12, maxX - minX + pad * 2), vbH = Math.max(12, maxY - minY + pad * 2);
    const wEm = vbW / TKZ_EM;
    return `<svg class="mg-tikz-svg" xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}" width="${vbW.toFixed(2)}" height="${vbH.toFixed(2)}" style="width:${wEm.toFixed(3)}em;max-width:100%;height:auto;aspect-ratio:${vbW.toFixed(2)}/${vbH.toFixed(2)};vertical-align:middle;overflow:visible">${defs.size ? `<defs>${Array.from(defs.values()).join('')}</defs>` : ''}${els.join('')}</svg>`;
  }

  function buildTikzHostNode(formula, displayMode, doc = document, eng = activeEngine) {
    const segs = splitTikzSegments(formula);
    if (!segs.length) return null;
    const host = doc.createElement('span');
    host.className = 'mg-tikz-host';
    host.setAttribute('data-mg-tikz', '1');
    host.setAttribute('data-display', displayMode ? 'true' : 'false');
    const inkColor = 'currentColor';
    let renderedAny = false;
    for (const seg of segs) {
      if (seg.type === 'tikz') {
        const svgHtml = renderForumTikzToSvg(seg.options, seg.body, inkColor);
        if (svgHtml) {
          const box = doc.createElement('span');
          box.className = 'mg-tikz-diagram';
          box.innerHTML = svgHtml;
          host.appendChild(box);
          renderedAny = true;
        }
      } else if (seg.content) {
        try {
          const fallbackEng = eng === ENGINE_BUSYTEX
            ? (busytexFallbackEngine === BUSYTEX_FALLBACK_NONE ? ENGINE_CLASSIC : busytexFallbackEngine)
            : eng;
          const mNode = renderFormulaToNode(seg.content, displayMode, doc, { engine: fallbackEng });
          if (mNode) {
            host.appendChild(mNode);
            renderedAny = true;
          }
        } catch { }
      }
    }
    return renderedAny ? host : null;
  }

  function makeBusyTexNoticeNode(className, text, doc = document) {
    const el = doc.createElement('span');
    el.className = className;
    el.textContent = String(text ?? '').trim();
    return el;
  }

  function ensureBusyTexFallbackStylesheet(doc = document, fbEngine = busytexFallbackEngine) {
    const fb = normalizeBusyTexFallbackEngine(fbEngine);
    if (fb === BUSYTEX_FALLBACK_NONE) return;
    if (fb === ENGINE_KATEX) ensureKatexStylesheet(doc);
    else ensureMathJaxStylesheet(doc, fb);
  }

  function renderBusyTexFallbackNode(formula, displayMode, doc = document, fbEngine = busytexFallbackEngine) {
    const fb = normalizeBusyTexFallbackEngine(fbEngine);
    if (fb === BUSYTEX_FALLBACK_NONE) return null;
    ensureBusyTexFallbackStylesheet(doc, fb);
    try {
      if (fb === ENGINE_KATEX) {
        const kxNode = renderFormulaToNode(formula, displayMode, doc, { engine: ENGINE_KATEX, throwOnError: true });
        if (kxNode && !hasKatexErrorContent(kxNode)) {
          return kxNode;
        }
        return null;
      }
      const mjxNode = renderFormulaToNode(formula, displayMode, doc, { engine: fb });
      if (mjxNode && !hasMathJaxError(mjxNode)) {
        return mjxNode;
      }
    } catch { }
    return null;
  }

  function isHealthyBusyTexFallbackWrapper(targetEl, fbEngine = busytexFallbackEngine) {
    if (!targetEl) return false;
    const fb = normalizeBusyTexFallbackEngine(fbEngine);
    if (fb === BUSYTEX_FALLBACK_NONE) {
      return Boolean(targetEl.querySelector?.('.mg-busytex-pending-pill, .mg-busytex-fallback-note'));
    }
    if ((targetEl.getAttribute?.('data-mg-busytex-fb') || '') !== fb) return false;
    if (fb === ENGINE_KATEX) {
      return Boolean(targetEl.querySelector?.('.mg-katex-host, .katex')) && !hasKatexErrorContent(targetEl);
    }
    const existingMjx = targetEl.querySelector?.('mjx-container[jax="SVG"]');
    return Boolean(existingMjx && !hasMathJaxError(existingMjx));
  }

  function placeBusyTexFallbackOrPlaceholder(targetEl, formula, displayMode, doc, isErrorFallback = false) {
    const fb = busytexFallbackEngine;
    if (fb !== BUSYTEX_FALLBACK_NONE) {
      if (isHealthyBusyTexFallbackWrapper(targetEl, fb)) return;
      const fbNode = renderBusyTexFallbackNode(formula, displayMode, doc, fb);
      if (fbNode) {
        targetEl.textContent = '';
        targetEl.appendChild(fbNode);
        targetEl.setAttribute('data-mg-busytex-fb', fb);
        return;
      }
    }
    targetEl.removeAttribute('data-mg-busytex-fb');
    const noticeCls = isErrorFallback ? 'mg-busytex-fallback-note' : 'mg-busytex-pending-pill';
    const noticeTxt = isErrorFallback ? String(formula ?? '').trim() : 'BusyTeX…';
    const existingNotice = targetEl.querySelector?.(`.${noticeCls}`);
    if (existingNotice && existingNotice.textContent === noticeTxt && targetEl.childNodes?.length === 1) {
      return;
    }
    targetEl.textContent = '';
    targetEl.appendChild(makeBusyTexNoticeNode(noticeCls, noticeTxt, doc));
  }

  function setBusyTexCacheEntry(key, value) {
    if (busytexCache.size >= BUSYTEX_CACHE_MAX) {
      busytexCache.delete(busytexCache.keys().next().value);
    }
    busytexCache.set(key, value);
  }

  function applyBusyTexSuccessToTarget(targetEl, res, formula, displayMode) {
    if (!targetEl || !targetEl.isConnected) return;
    if (activeEngine !== ENGINE_BUSYTEX) return;
    if (targetEl.getAttribute('data-mg-engine') !== ENGINE_BUSYTEX) return;
    const curFormula = targetEl.getAttribute('data-mg-formula') || targetEl.getAttribute('data-formula') || '';
    if (curFormula !== formula) return;

    targetEl.removeAttribute('data-mg-busytex-pending');
    targetEl.removeAttribute('data-mg-busytex-fallback');
    targetEl.removeAttribute('data-mg-busytex-fb');
    if (res?.empty) {
      targetEl.setAttribute('data-mg-busytex-empty', '1');
      targetEl.textContent = '';
      targetEl.classList?.remove?.('mg-math-scroll-x');
      return;
    }
    targetEl.removeAttribute('data-mg-busytex-empty');
    if (!res?.dataUrl) return;
    const doc = targetEl.ownerDocument || document;
    const node = buildBusyTexForumNode(res, displayMode, formula, doc);
    targetEl.textContent = '';
    targetEl.appendChild(node);
    syncOverflowForElement(targetEl);
    const imgEl = node.querySelector?.('.mg-busytex-forum-img');
    if (imgEl && typeof imgEl.addEventListener === 'function') {
      imgEl.addEventListener('load', () => syncOverflowForElement(targetEl), { once: true });
    }
  }

  function applyBusyTexFallbackToTarget(targetEl, formula) {
    if (!targetEl || !targetEl.isConnected) return;
    if (activeEngine !== ENGINE_BUSYTEX) return;
    if (targetEl.getAttribute('data-mg-engine') !== ENGINE_BUSYTEX) return;
    const curFormula = targetEl.getAttribute('data-mg-formula') || targetEl.getAttribute('data-formula') || '';
    if (curFormula !== formula) return;
    targetEl.removeAttribute('data-mg-busytex-pending');
    targetEl.removeAttribute('data-mg-busytex-empty');
    targetEl.setAttribute('data-mg-busytex-fallback', '1');
    const doc = targetEl.ownerDocument || document;
    const displayMode = targetEl.getAttribute('data-display') === 'true';
    placeBusyTexFallbackOrPlaceholder(targetEl, formula, displayMode, doc, true);
    syncOverflowForElement(targetEl);
  }

  function resolveBusyTexForumColor(el) {
    const hex = resolveElementHexColor(el);
    const clean = hex.replace(/^#/, '');
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16) / 255;
      const g = parseInt(clean.slice(2, 4), 16) / 255;
      const b = parseInt(clean.slice(4, 6), 16) / 255;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      // Match MathGlass live preview crisp pure #000000 ink for standard dark/neutral forum text (e.g. #333333)
      if (lum < 0.45 && chroma < 0.18) {
        return null;
      }
    }
    return hex;
  }

  function resolveForumBusyTexPdfScale(targetEl, displayMode) {
    const dpr = (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio))
      ? Math.max(1, Math.min(3, window.devicePixelRatio))
      : 1;
    let baseFontPx = 13;
    try {
      if (targetEl && typeof window.getComputedStyle === 'function') {
        const parsed = parseFloat(window.getComputedStyle(targetEl)?.fontSize);
        if (Number.isFinite(parsed) && parsed > 6) baseFontPx = parsed;
      }
    } catch { }
    const emMultiplier = displayMode ? 1.22 : 1.15;
    const rawScale = (baseFontPx * emMultiplier * dpr * 2) / 10;
    return Math.max(3, Math.min(8, Math.round(rawScale * 4) / 4));
  }

  function applyBusyTexToWrapper(targetEl, formula, displayMode, doc = document, gen = engineGeneration) {
    if (!targetEl) return false;
    const cleanFormula = String(formula ?? '').trim();
    if (!cleanFormula) {
      targetEl.setAttribute('data-mg-busytex-empty', '1');
      return false;
    }

    targetEl.classList?.add?.(OVERRIDE_CLASS);
    targetEl.setAttribute('data-mg-rendered', '1');
    targetEl.setAttribute('data-mg-formula', formula);
    targetEl.setAttribute('data-mg-engine', ENGINE_BUSYTEX);
    targetEl.removeAttribute('data-mg-busytex-empty');

    if (hasTikzPicture(cleanFormula)) {
      const tikzHost = buildTikzHostNode(cleanFormula, displayMode, doc, ENGINE_BUSYTEX);
      if (tikzHost) {
        targetEl.removeAttribute('data-mg-busytex-pending');
        targetEl.removeAttribute('data-mg-busytex-fallback');
        targetEl.removeAttribute('data-mg-busytex-fb');
        targetEl.setAttribute('data-mg-tikz', '1');
        targetEl.textContent = '';
        targetEl.appendChild(tikzHost);
        syncOverflowForElement(targetEl);
        return true;
      }
    }
    targetEl.removeAttribute('data-mg-tikz');

    const textColor = resolveBusyTexForumColor(targetEl);
    const pdfScale = resolveForumBusyTexPdfScale(targetEl, Boolean(displayMode));
    const cacheKey = `${displayMode ? '1' : '0'}:${pdfScale}:${textColor || 'black'}:${cleanFormula}`;

    const cached = busytexCache.get(cacheKey);
    if (cached) {
      if (cached.ok && (cached.dataUrl || cached.empty)) {
        applyBusyTexSuccessToTarget(targetEl, cached, formula, displayMode);
        return true;
      }
      if (!cached.empty) {
        // Failed before; keep/render chosen fallback or formula notice without error boxes
        targetEl.removeAttribute('data-mg-busytex-pending');
        targetEl.setAttribute('data-mg-busytex-fallback', '1');
        placeBusyTexFallbackOrPlaceholder(targetEl, formula, displayMode, doc, true);
        syncOverflowForElement(targetEl);
        return true;
      }
    }

    // Immediate user-configured temporary placeholder while BusyTeX compiles asynchronously (never flash merror box)
    placeBusyTexFallbackOrPlaceholder(targetEl, formula, displayMode, doc, false);
    targetEl.setAttribute('data-mg-busytex-pending', '1');
    targetEl.removeAttribute('data-mg-busytex-fallback');
    syncOverflowForElement(targetEl);

    if (!batchKeys.has(cacheKey)) {
      batchKeys.add(cacheKey);
      batchTotal++;
    }
    updateBusyTexProgressUi();

    let job = busytexInFlight.get(cacheKey);
    if (job && job.gen === gen) {
      job.targets.add(targetEl);
      return true;
    }

    const targets = new Set([targetEl]);
    const promise = callBusyTexRunner({
      type: 'mg-busytex-compile',
      tex: cleanFormula,
      displayMode: Boolean(displayMode),
      scale: 1,
      fleqn: false,
      textColor,
      pdfScale,
      padPx: 1,
    }, null, gen)
      .then(res => {
        const entry = { ok: true, ...res };
        setBusyTexCacheEntry(cacheKey, entry);
        if (overrideEnabled && gen === engineGeneration && activeEngine === ENGINE_BUSYTEX) {
          for (const el of targets) {
            applyBusyTexSuccessToTarget(el, entry, formula, displayMode);
          }
        }
        return entry;
      })
      .catch(err => {
        const errMsg = err?.message || String(err || '');
        if (!err?.mgTransient && !/BusyTeX engine switched|Αλλαγή μηχανής απόδοσης BusyTeX/i.test(errMsg)) {
          console.warn('[MathGlass BusyTeX]', errMsg);
        }
        const isTransient = Boolean(err?.mgTransient) || /BusyTeX (?:runner timeout|runner unavailable|engine switched)|Χρονικό όριο εκτέλεσης BusyTeX|Αλλαγή μηχανής απόδοσης BusyTeX|δεν είναι διαθέσιμος/i.test(errMsg);
        const entry = { ok: false };
        if (!isTransient) {
          setBusyTexCacheEntry(cacheKey, entry);
        }
        if (overrideEnabled && gen === engineGeneration && activeEngine === ENGINE_BUSYTEX) {
          for (const el of targets) {
            applyBusyTexFallbackToTarget(el, formula);
          }
        }
        return entry;
      })
      .finally(() => {
        if (busytexInFlight.get(cacheKey) === job) {
          busytexInFlight.delete(cacheKey);
        }
        if (overrideEnabled && gen === engineGeneration && activeEngine === ENGINE_BUSYTEX && batchKeys.has(cacheKey)) {
          batchDone++;
          updateBusyTexProgressUi();
        }
      });

    job = { promise, targets, gen };
    busytexInFlight.set(cacheKey, job);
    return true;
  }

  const KATEX_FORUM_MACROS = {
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

  const KATEX_SYNTAX_PAIRS = [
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

  const KATEX_DISPLAY_ONLY_RE = /\\begin\s*\{\s*CD\s*\}|\\tag\*?(?:\s|\{)/;

  function normalizeTexCompat(tex) {
    let out = String(tex ?? '');
    if (!out) return out;
    if (!out.includes('\\noalign') && !out.includes('\\vspace')) return out;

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

  function localizeKatexErrorHtml(html) {
    if (typeof html !== 'string' || !html.includes('katex-error')) return html;
    const translator = typeof globalThis !== 'undefined' && typeof globalThis.__mgTranslateLatexError === 'function'
      ? globalThis.__mgTranslateLatexError
      : null;
    if (!translator) return html;
    return html.replace(/(<span\b[^>]*class="katex-error"[^>]*\btitle=")([^"]*)(")/gi, (_m, p1, rawTitle, p3) => {
      const unescaped = rawTitle
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
      const escapedGreek = String(translator(unescaped) || '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      return `${p1}${escapedGreek}${p3}`;
    });
  }

  function normalizeFormulaForKatex(formula, displayMode = false) {
    let out = normalizeTexCompat(formula);
    for (const pair of KATEX_SYNTAX_PAIRS) {
      if (out.includes(pair.latex)) {
        out = out.split(pair.latex).join(pair.katex);
      }
    }
    if (!displayMode) {
      out = out
        .replace(/\\begin\s*\{\s*(?:align|flalign)\*?\s*\}/g, '\\begin{aligned}')
        .replace(/\\end\s*\{\s*(?:align|flalign)\*?\s*\}/g, '\\end{aligned}')
        .replace(/\\begin\s*\{\s*(?:gather|multline)\*?\s*\}/g, '\\begin{gathered}')
        .replace(/\\end\s*\{\s*(?:gather|multline)\*?\s*\}/g, '\\end{gathered}')
        .replace(/\\begin\s*\{\s*alignat\*?\s*\}/g, '\\begin{alignedat}')
        .replace(/\\end\s*\{\s*alignat\*?\s*\}/g, '\\end{alignedat}')
        .replace(/\\(?:begin|end)\s*\{\s*equation\*?\s*\}/g, '');
    }
    return out;
  }

  function hasKatexErrorContent(el) {
    if (!el) return false;
    try {
      if (typeof el.querySelector === 'function' && el.querySelector('.katex-error')) return true;
      const html = el.innerHTML || '';
      if (html && /\bkatex-error\b/.test(html)) return true;
    } catch { }
    return false;
  }

  function resolveRenderOpts(optsOrEngine) {
    if (typeof optsOrEngine === 'string') {
      return { engine: normalizeEngine(optsOrEngine), throwOnError: false };
    }
    if (optsOrEngine && typeof optsOrEngine === 'object') {
      return {
        engine: normalizeEngine(optsOrEngine.engine !== undefined ? optsOrEngine.engine : activeEngine),
        throwOnError: Boolean(optsOrEngine.throwOnError),
      };
    }
    return { engine: activeEngine, throwOnError: false };
  }

  function renderFormulaToNode(formula, displayMode, doc = document, optsOrEngine) {
    const { engine: eng, throwOnError } = resolveRenderOpts(optsOrEngine);
    if (hasTikzPicture(formula)) {
      const tikzHost = buildTikzHostNode(formula, displayMode, doc, eng);
      if (tikzHost) return tikzHost;
    }
    if (eng === ENGINE_KATEX) {
      const kx = getKaTeXApi();
      if (!kx) return null;
      ensureKatexStylesheet(doc);
      const katexInput = normalizeFormulaForKatex(formula, Boolean(displayMode));
      const effectiveDisplay = Boolean(displayMode) || KATEX_DISPLAY_ONLY_RE.test(katexInput);
      let html;
      try {
        html = kx.renderToString(katexInput, {
          displayMode: effectiveDisplay,
          throwOnError,
          errorColor: '#cc0000',
          macros: KATEX_FORUM_MACROS,
          strict: false,
          trust: false,
        });
      } catch (err) {
        const translator = typeof globalThis !== 'undefined' && typeof globalThis.__mgTranslateLatexError === 'function'
          ? globalThis.__mgTranslateLatexError
          : null;
        if (translator && err) {
          const rawMsg = err.rawMessage || err.message || String(err);
          const greekMsg = translator(rawMsg);
          const wrapped = new Error(greekMsg);
          wrapped.rawMessage = rawMsg;
          wrapped.greekMessage = greekMsg;
          if (typeof err.position === 'number') wrapped.position = err.position;
          throw wrapped;
        }
        throw err;
      }
      if (throwOnError && /\bkatex-error\b/.test(html || '')) {
        throw new Error('Σφάλμα σύνταξης KaTeX');
      }
      if (!throwOnError) {
        html = localizeKatexErrorHtml(html);
      }
      const host = doc.createElement('span');
      host.className = 'mg-katex-host';
      host.setAttribute('data-mg-engine', ENGINE_KATEX);
      host.innerHTML = html;
      return host;
    }

    const useCm = eng === ENGINE_CM;
    const mj = useCm ? (getMathJaxCmApi() || getMathJaxApi()) : getMathJaxApi();
    if (!mj) return null;
    ensureMathJaxStylesheet(doc, eng === ENGINE_BUSYTEX ? ENGINE_CLASSIC : eng);
    const mjxNode = mj.tex2svg(normalizeTexCompat(formula), { display: Boolean(displayMode) });
    if (mjxNode && typeof mjxNode.setAttribute === 'function') {
      if (eng === ENGINE_CLASSIC || eng === ENGINE_CM || eng === ENGINE_BUSYTEX) {
        mjxNode.setAttribute('data-mg-engine', eng === ENGINE_BUSYTEX ? ENGINE_CLASSIC : eng);
      } else if (typeof mjxNode.removeAttribute === 'function') {
        mjxNode.removeAttribute('data-mg-engine');
      }
    }
    return mjxNode;
  }

  function renderFormulaWithEngineFallback(formula, display, doc, eng, { rejectMathJaxError = false } = {}) {
    if (hasTikzPicture(formula)) {
      const tikzHost = buildTikzHostNode(formula, display, doc, eng);
      if (tikzHost) {
        return { node: tikzHost, engine: eng, fallback: false, tikz: true };
      }
    }
    if (eng === ENGINE_KATEX) {
      try {
        const kxNode = renderFormulaToNode(formula, display, doc, { engine: ENGINE_KATEX, throwOnError: true });
        if (kxNode && !hasKatexErrorContent(kxNode)) {
          return { node: kxNode, engine: ENGINE_KATEX, fallback: false };
        }
      } catch { }

      // Fallback cleanly to MathJax SVG if a forum formula uses commands/environments KaTeX lacks
      try {
        const mjxFallback = renderFormulaToNode(formula, display, doc, { engine: ENGINE_LATEX });
        if (mjxFallback) {
          if (rejectMathJaxError && hasMathJaxError(mjxFallback)) return null;
          return { node: mjxFallback, engine: ENGINE_KATEX, fallback: true };
        }
      } catch { }

      if (rejectMathJaxError) return null;
      const mjPending = typeof window !== 'undefined' && !getMathJaxApi() && window.MathJax?.startup?.promise;
      if (mjPending) return null;
      try {
        const kxSoft = renderFormulaToNode(formula, display, doc, { engine: ENGINE_KATEX, throwOnError: false });
        if (kxSoft) return { node: kxSoft, engine: ENGINE_KATEX, fallback: false };
      } catch { }
      return null;
    }

    const mjxNode = renderFormulaToNode(formula, display, doc, { engine: eng });
    if (!mjxNode || (rejectMathJaxError && hasMathJaxError(mjxNode))) return null;
    return { node: mjxNode, engine: eng, fallback: false };
  }

  function isRenderedNodeHealthyForEngine(el, eng) {
    if (!el) return false;
    if (el.getAttribute?.('data-mg-tikz') === '1' || Boolean(el.querySelector?.('.mg-tikz-host, .mg-tikz-svg'))) {
      return true;
    }
    if (eng === ENGINE_KATEX) {
      if (el.getAttribute?.('data-mg-katex-fallback') === '1') {
        return Boolean(el.querySelector?.('mjx-container[jax="SVG"]'));
      }
      return Boolean(el.querySelector?.('.mg-katex-host, .katex')) && !hasKatexErrorContent(el);
    }
    if (eng === ENGINE_BUSYTEX) {
      if (el.getAttribute?.('data-mg-busytex-empty') === '1') return true;
      if (el.getAttribute?.('data-mg-busytex-pending') === '1' || el.getAttribute?.('data-mg-busytex-fallback') === '1') {
        return isHealthyBusyTexFallbackWrapper(el, busytexFallbackEngine);
      }
      return Boolean(el.querySelector?.('.mg-busytex-forum-host .mg-busytex-forum-img'));
    }
    return Boolean(el.querySelector?.('mjx-container[jax="SVG"]'));
  }

  function switchMathJaxProfileInPlace(el, eng) {
    if (!el || (eng !== ENGINE_LATEX && eng !== ENGINE_CLASSIC)) return false;
    const mjx = el.querySelector?.('mjx-container[jax="SVG"]');
    if (!mjx) return false;
    if (eng === ENGINE_CLASSIC) {
      mjx.setAttribute?.('data-mg-engine', ENGINE_CLASSIC);
    } else if (typeof mjx.removeAttribute === 'function') {
      mjx.removeAttribute('data-mg-engine');
    } else {
      mjx.setAttribute?.('data-mg-engine', ENGINE_LATEX);
    }
    el.setAttribute('data-mg-engine', eng);
    return true;
  }

  function renderTexintegrElement(el, doc = document, engineOverride) {
    if (!el) return false;
    const formula = el.getAttribute('data-formula');
    if (formula === null) return false;
    const eng = normalizeEngine(engineOverride !== undefined ? engineOverride : activeEngine);

    const prevEngine = el.getAttribute('data-mg-engine');
    const alreadyRendered =
      el.getAttribute('data-mg-rendered') === '1' &&
      el.getAttribute('data-mg-formula') === formula &&
      prevEngine === eng &&
      isRenderedNodeHealthyForEngine(el, eng);
    if (alreadyRendered) return false;

    if (
      el.getAttribute('data-mg-rendered') === '1' &&
      el.getAttribute('data-mg-formula') === formula &&
      (prevEngine === ENGINE_LATEX || prevEngine === ENGINE_CLASSIC) &&
      (eng === ENGINE_LATEX || eng === ENGINE_CLASSIC) &&
      switchMathJaxProfileInPlace(el, eng)
    ) {
      return true;
    }

    const display = el.getAttribute('data-display') === 'true';
    const captureTexintegrSnapshot = () => {
      if (texintegrSnapshots.has(el)) return;
      texintegrSnapshots.set(el, {
        origChildren: Array.from(el.childNodes || el.children || []),
        rawFormula: formula,
        display,
        hadRedColor: Boolean(el.style && el.style.color === 'red'),
      });
    };
    if (el.style) {
      try {
        if (el.style.color === 'red') {
          captureTexintegrSnapshot();
          el.style.removeProperty?.('color');
        }
      } catch { }
    }

    if (eng === ENGINE_BUSYTEX) {
      captureTexintegrSnapshot();
      el.removeAttribute('data-mg-katex-fallback');
      return applyBusyTexToWrapper(el, formula, display, doc, engineGeneration);
    }

    try {
      const rendered = renderFormulaWithEngineFallback(formula, display, doc, eng);
      if (!rendered?.node) return false;
      captureTexintegrSnapshot();
      el.removeAttribute('data-mg-busytex-pending');
      el.removeAttribute('data-mg-busytex-fallback');
      el.removeAttribute('data-mg-busytex-fb');
      el.removeAttribute('data-mg-busytex-empty');
      if (rendered.tikz) el.setAttribute('data-mg-tikz', '1');
      else el.removeAttribute('data-mg-tikz');
      if (rendered.fallback) el.setAttribute('data-mg-katex-fallback', '1');
      else el.removeAttribute('data-mg-katex-fallback');
      el.textContent = '';
      el.appendChild(rendered.node);
      el.classList?.add?.(OVERRIDE_CLASS);
      el.setAttribute('data-mg-rendered', '1');
      el.setAttribute('data-mg-formula', formula);
      el.setAttribute('data-mg-engine', rendered.engine);
      syncOverflowForElement(el);
      return true;
    } catch {
      return false;
    }
  }

  function hasMathJaxError(mjxNode) {
    if (!mjxNode) return true;
    try {
      if (typeof mjxNode.querySelector === 'function') {
        if (mjxNode.querySelector('mjx-merror, [data-mml-node="merror"]')) return true;
      }
      const html = mjxNode.outerHTML || '';
      if (html) {
        if ((/data-mml-node=["']merror["']|<mjx-merror/i).test(html)) return true;
      } else {
        const stack = [mjxNode];
        while (stack.length > 0) {
          const cur = stack.pop();
          if (!cur || cur.nodeType !== 1) continue;
          if (cur.tagName === 'MJX-MERROR' || cur.getAttribute?.('data-mml-node') === 'merror') {
            return true;
          }
          const ch = cur.childNodes || cur.children || [];
          for (let i = 0; i < ch.length; i++) stack.push(ch[i]);
        }
      }
    } catch { }
    return false;
  }

  function isLatexrenderImage(el) {
    if (!el || el.nodeType !== 1 || el.tagName !== 'IMG') return false;
    const src = String(el.getAttribute?.('data-mg-bridge-src') || el.getAttribute?.('src') || el.src || '').trim();
    if (!src) return false;
    let candidate = src;
    try {
      const u = new URL(src, 'https://www.mathematica.gr');
      if (u.pathname === '/api/web-proxy' && u.searchParams.has('url')) {
        candidate = u.searchParams.get('url') || src;
      }
    } catch { }
    return /latexrender\/pictures\//i.test(candidate);
  }

  function extractLatexrenderFormula(imgEl) {
    if (!imgEl) return '';
    const title = imgEl.getAttribute?.('title');
    if (title !== null && title !== undefined && String(title).trim().length > 0) {
      return String(title).trim();
    }
    const alt = imgEl.getAttribute?.('alt');
    if (alt !== null && alt !== undefined && String(alt).trim().length > 0) {
      return String(alt).trim();
    }
    return '';
  }

  function renderLatexrenderFormulaNode(formula, display, doc, eng) {
    return renderFormulaWithEngineFallback(formula, display, doc, eng, { rejectMathJaxError: true });
  }

  function renderLatexrenderImageElement(imgEl, doc = document, engineOverride) {
    if (!isLatexrenderImage(imgEl)) return false;
    if (imgEl.getAttribute?.('data-mg-rendered') === '1') return false;
    const parent = imgEl.parentNode;
    if (!parent) return false;

    const formula = extractLatexrenderFormula(imgEl);
    if (!formula) return false;
    const eng = normalizeEngine(engineOverride !== undefined ? engineOverride : activeEngine);

    try {
      if (eng === ENGINE_BUSYTEX) {
        const wrap = doc.createElement('span');
        wrap.className = `${OVERRIDE_CLASS} mg-tex-inline`;
        wrap.setAttribute('data-mg-rendered', '1');
        wrap.setAttribute('data-formula', formula);
        wrap.setAttribute('data-mg-formula', formula);
        wrap.setAttribute('data-mg-source', 'latexrender-img');
        wrap.setAttribute('data-display', 'false');
        wrap.setAttribute('data-mg-engine', ENGINE_BUSYTEX);
        latexrenderSnapshots.set(wrap, { imgEl });
        parent.insertBefore(wrap, imgEl);
        parent.removeChild(imgEl);
        applyBusyTexToWrapper(wrap, formula, false, doc, engineGeneration);
        return true;
      }

      const rendered = renderLatexrenderFormulaNode(formula, false, doc, eng);
      if (!rendered?.node) return false;

      const wrap = doc.createElement('span');
      wrap.className = `${OVERRIDE_CLASS} mg-tex-inline`;
      wrap.setAttribute('data-mg-rendered', '1');
      wrap.setAttribute('data-formula', formula);
      wrap.setAttribute('data-mg-formula', formula);
      wrap.setAttribute('data-mg-source', 'latexrender-img');
      wrap.setAttribute('data-display', 'false');
      wrap.setAttribute('data-mg-engine', rendered.engine);
      if (rendered.fallback) wrap.setAttribute('data-mg-katex-fallback', '1');
      wrap.appendChild(rendered.node);
      latexrenderSnapshots.set(wrap, { imgEl });

      parent.insertBefore(wrap, imgEl);
      parent.removeChild(imgEl);
      syncOverflowForElement(wrap);
      return true;
    } catch {
      return false;
    }
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (
      el.id === 'mathglass-inline-panel' ||
      el.id === 'mg-source-popup' ||
      el.id === BUSYTEX_RUNNER_FRAME_ID ||
      el.id === BUSYTEX_PROGRESS_ID ||
      el.id === 'search-box' ||
      el.id === 'MJX-SVG-styles' ||
      el.id === 'MJX-CM-SVG-styles' ||
      /^message_\d+$/.test(el.id || '')
    ) {
      return true;
    }
    if (el.classList?.contains?.('texintegr-katex')) return true;
    if (el.classList?.contains?.(OVERRIDE_CLASS)) return true;
    if (el.classList?.contains?.('mgi-header')) return true;
    if (el.classList?.contains?.('codebox')) return true;
    if (el.getAttribute?.('contenteditable') === 'true') return true;
    return false;
  }

  function hasSkippedAncestor(node, boundaryRoot) {
    let cur = node?.parentNode;
    while (cur && cur !== boundaryRoot) {
      if (cur.nodeType === 1 && shouldSkipElement(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function collectLatexrenderImages(root) {
    const out = [];
    if (!root) return out;
    if (isLatexrenderImage(root)) {
      if (!hasSkippedAncestor(root, null)) out.push(root);
      return out;
    }
    if (root.nodeType === 1 && shouldSkipElement(root)) return out;
    const walk = node => {
      const children = node.childNodes || node.children || [];
      for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        if (!ch || ch.nodeType !== 1) continue;
        if (shouldSkipElement(ch)) continue;
        if (isLatexrenderImage(ch)) {
          out.push(ch);
          continue;
        }
        walk(ch);
      }
    };
    walk(root);
    return out;
  }

  function collectMathTextNodes(root) {
    const out = [];
    if (!root) return out;
    const walk = node => {
      if (!node) return;
      if (node.nodeType === 3) {
        const val = node.nodeValue ?? node.textContent ?? '';
        if (val && (val.includes('$') || /\[tex\]/i.test(val) || val.includes('\\[') || val.includes('\\('))) {
          if (!hasSkippedAncestor(node, root.parentNode)) {
            out.push(node);
          }
        }
        return;
      }
      if (node.nodeType === 1 && shouldSkipElement(node)) return;
      const children = node.childNodes || node.children || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i]);
      }
    };
    walk(root);
    return out;
  }

  function renderTextNode(textNode, doc = document, engineOverride) {
    const parent = textNode?.parentNode;
    if (!parent) return false;
    const raw = textNode.nodeValue ?? textNode.textContent ?? '';
    const tokens = tokenizeMathText(raw);
    if (!tokens.some(t => t.type === 'math')) return false;
    const eng = normalizeEngine(engineOverride !== undefined ? engineOverride : activeEngine);

    const nodes = [];
    const busytexPendingWraps = [];
    for (const token of tokens) {
      if (token.type === 'text') {
        nodes.push(doc.createTextNode(token.value));
        continue;
      }
      if (eng === ENGINE_BUSYTEX) {
        const wrap = doc.createElement('span');
        wrap.className = `${OVERRIDE_CLASS} ${token.display ? 'mg-tex-display' : 'mg-tex-inline'}`;
        wrap.setAttribute('data-mg-rendered', '1');
        wrap.setAttribute('data-formula', token.value);
        wrap.setAttribute('data-mg-formula', token.value);
        wrap.setAttribute('data-mg-delimiter', token.delimiter || '$');
        wrap.setAttribute('data-display', token.display ? 'true' : 'false');
        wrap.setAttribute('data-mg-engine', ENGINE_BUSYTEX);
        nodes.push(wrap);
        busytexPendingWraps.push({ wrap, formula: token.value, display: token.display });
        continue;
      }
      const rendered = renderFormulaWithEngineFallback(token.value, token.display, doc, eng);
      if (!rendered?.node) {
        const d = token.delimiter || '$';
        const prefix = d === 'tex' ? '[tex]' : d;
        const suffix = d === 'tex' ? '[/tex]' : (d === '\\[' ? '\\]' : (d === '\\(' ? '\\)' : d));
        nodes.push(doc.createTextNode(prefix + token.value + suffix));
        continue;
      }
      const wrap = doc.createElement('span');
      wrap.className = `${OVERRIDE_CLASS} ${token.display ? 'mg-tex-display' : 'mg-tex-inline'}`;
      wrap.setAttribute('data-mg-rendered', '1');
      wrap.setAttribute('data-formula', token.value);
      wrap.setAttribute('data-mg-formula', token.value);
      wrap.setAttribute('data-mg-delimiter', token.delimiter || '$');
      wrap.setAttribute('data-display', token.display ? 'true' : 'false');
      wrap.setAttribute('data-mg-engine', rendered.engine);
      if (rendered.tikz) wrap.setAttribute('data-mg-tikz', '1');
      if (rendered.fallback) wrap.setAttribute('data-mg-katex-fallback', '1');
      wrap.appendChild(rendered.node);
      nodes.push(wrap);
    }

    textNodeSnapshots.add({
      textNode,
      insertedNodes: nodes.slice(),
    });

    for (const n of nodes) {
      parent.insertBefore(n, textNode);
    }
    parent.removeChild(textNode);

    for (const n of nodes) {
      if (n.nodeType === 1 && n.classList?.contains?.(OVERRIDE_CLASS)) {
        syncOverflowForElement(n);
      }
    }

    for (const item of busytexPendingWraps) {
      applyBusyTexToWrapper(item.wrap, item.formula, item.display, doc, engineGeneration);
    }
    return true;
  }

  function rerenderExistingOverrideElement(el, doc = document, engineOverride) {
    if (!el || el.classList?.contains?.('texintegr-katex')) return false;
    if (el.getAttribute?.('data-mg-rendered') !== '1') return false;
    const formula = el.getAttribute('data-mg-formula') || el.getAttribute('data-formula') || '';
    if (!formula) return false;

    const eng = normalizeEngine(engineOverride !== undefined ? engineOverride : activeEngine);
    const prevEngine = el.getAttribute('data-mg-engine');
    if (prevEngine === eng && isRenderedNodeHealthyForEngine(el, eng)) return false;

    if (
      (prevEngine === ENGINE_LATEX || prevEngine === ENGINE_CLASSIC) &&
      (eng === ENGINE_LATEX || eng === ENGINE_CLASSIC) &&
      switchMathJaxProfileInPlace(el, eng)
    ) {
      syncOverflowForElement(el);
      return true;
    }

    const display = el.getAttribute('data-display') === 'true';
    if (eng === ENGINE_BUSYTEX) {
      el.removeAttribute('data-mg-katex-fallback');
      return applyBusyTexToWrapper(el, formula, display, doc, engineGeneration);
    }

    const isLatexrenderImg = el.getAttribute('data-mg-source') === 'latexrender-img';
    try {
      const res = renderFormulaWithEngineFallback(formula, display, doc, eng, {
        rejectMathJaxError: isLatexrenderImg,
      });
      if (!res?.node) return false;
      el.removeAttribute('data-mg-busytex-pending');
      el.removeAttribute('data-mg-busytex-fallback');
      el.removeAttribute('data-mg-busytex-fb');
      el.removeAttribute('data-mg-busytex-empty');
      if (res.tikz) el.setAttribute('data-mg-tikz', '1');
      else el.removeAttribute('data-mg-tikz');
      if (res.fallback) el.setAttribute('data-mg-katex-fallback', '1');
      else el.removeAttribute('data-mg-katex-fallback');
      el.textContent = '';
      el.appendChild(res.node);
      el.setAttribute('data-mg-engine', res.engine);
      syncOverflowForElement(el);
      return true;
    } catch {
      return false;
    }
  }

  function scanAndRender(rootNode, doc = document, engineOverride) {
    const scope = rootNode || doc.body || doc.documentElement;
    if (!scope) return { texintegrCount: 0, latexrenderImgCount: 0, textCount: 0, rerenderCount: 0 };

    const eng = normalizeEngine(engineOverride !== undefined ? engineOverride : activeEngine);
    removeResidualKatexAssets(doc);
    if (eng === ENGINE_KATEX) ensureKatexStylesheet(doc);
    else if (eng === ENGINE_BUSYTEX) ensureBusyTexFallbackStylesheet(doc, busytexFallbackEngine);
    else ensureMathJaxStylesheet(doc, eng);

    let texintegrCount = 0;
    if (scope.classList?.contains?.('texintegr-katex')) {
      if (renderTexintegrElement(scope, doc, eng)) texintegrCount++;
    }
    if (typeof scope.querySelectorAll === 'function') {
      scope.querySelectorAll('.texintegr-katex').forEach(el => {
        if (renderTexintegrElement(el, doc, eng)) texintegrCount++;
      });
    }

    let rerenderCount = 0;
    if (scope.classList?.contains?.(OVERRIDE_CLASS) && !scope.classList?.contains?.('texintegr-katex')) {
      if (rerenderExistingOverrideElement(scope, doc, eng)) rerenderCount++;
    }
    if (typeof scope.querySelectorAll === 'function') {
      scope.querySelectorAll(`.${OVERRIDE_CLASS}[data-mg-rendered="1"]`).forEach(el => {
        if (rerenderExistingOverrideElement(el, doc, eng)) rerenderCount++;
      });
    }

    let latexrenderImgCount = 0;
    const latexrenderImages = collectLatexrenderImages(scope);
    for (const imgEl of latexrenderImages) {
      if (renderLatexrenderImageElement(imgEl, doc, eng)) latexrenderImgCount++;
    }

    let textCount = 0;
    if (!shouldSkipElement(scope)) {
      const textNodes = collectMathTextNodes(scope);
      for (const tn of textNodes) {
        if (renderTextNode(tn, doc, eng)) textCount++;
      }
    }

    return { texintegrCount, latexrenderImgCount, textCount, rerenderCount };
  }

  function buildSourcePayloads(formula) {
    const raw = String(formula ?? '').trim();
    return {
      raw,
      bbcode: raw ? `[tex]${raw}[/tex]` : '',
    };
  }

  function stripClassesFromElement(el, classesToRemove) {
    if (!el) return;
    if (typeof el.classList?.remove === 'function') {
      try { el.classList.remove(...classesToRemove); } catch { }
    }
    if (typeof el.className === 'string') {
      const rem = new Set(classesToRemove);
      el.className = el.className.split(/\s+/).filter(c => c && !rem.has(c)).join(' ');
    }
  }

  function hasMeaningfulOrigNodes(nodes) {
    if (!Array.isArray(nodes) || nodes.length === 0) return false;
    return nodes.some(ch => {
      if (!ch) return false;
      if (ch.nodeType === 1) return true;
      if (ch.nodeType === 3) return String(ch.nodeValue ?? ch.textContent ?? '').trim().length > 0;
      return false;
    });
  }

  function formatRawUnrenderedFormula(formula, displayMode) {
    const trimmed = String(formula ?? '').trim();
    if (!trimmed) return '';
    if (
      (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) ||
      (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) ||
      (trimmed.startsWith('\\[') && trimmed.endsWith('\\]')) ||
      (trimmed.startsWith('\\(') && trimmed.endsWith('\\)')) ||
      /^\[tex\][\s\S]*\[\/tex\]$/i.test(trimmed)
    ) {
      return trimmed;
    }
    return displayMode ? `$$${trimmed}$$` : `$${trimmed}$`;
  }

  function restoreOriginalForumDom() {
    for (const [el, snap] of texintegrSnapshots.entries()) {
      try {
        const doc = el.ownerDocument || document;
        let restoredViaNativeKatex = false;
        let nativeHadKatexError = false;
        el.textContent = '';
        if (hasMeaningfulOrigNodes(snap.origChildren)) {
          for (const ch of snap.origChildren) {
            el.appendChild?.(ch);
          }
        } else {
          const rawFormula = String(snap.rawFormula ?? el.getAttribute?.('data-formula') ?? '').trim();
          const isDisplay = typeof snap.display === 'boolean'
            ? snap.display
            : (el.getAttribute?.('data-display') === 'true');
          const kx = rawFormula ? getKaTeXApi() : null;
          if (kx && typeof kx.renderToString === 'function') {
            try {
              ensureKatexStylesheet(doc);
              const html = kx.renderToString(rawFormula, {
                displayMode: isDisplay,
                throwOnError: false,
                errorColor: '#cc0000',
                strict: false,
                trust: false,
              });
              if (html) {
                el.innerHTML = html;
                restoredViaNativeKatex = true;
                nativeHadKatexError = /\bkatex-error\b/.test(html);
              }
            } catch {
              restoredViaNativeKatex = false;
            }
          }
          if (!restoredViaNativeKatex) {
            const unrendered = formatRawUnrenderedFormula(rawFormula, isDisplay);
            if (unrendered && typeof doc?.createTextNode === 'function') {
              el.appendChild?.(doc.createTextNode(unrendered));
            }
          }
        }
        stripClassesFromElement(el, [OVERRIDE_CLASS, 'mg-math-scroll-x', 'mg-source-active']);
        for (const attr of [
          'data-mg-rendered',
          'data-mg-formula',
          'data-mg-engine',
          'data-mg-tikz',
          'data-mg-katex-fallback',
          'data-mg-busytex-pending',
          'data-mg-busytex-fallback',
          'data-mg-busytex-fb',
          'data-mg-busytex-empty',
        ]) {
          el.removeAttribute?.(attr);
        }
        if (el.style) {
          if (snap.hadRedColor && (!restoredViaNativeKatex || nativeHadKatexError)) {
            el.style.color = 'red';
          } else {
            el.style.removeProperty?.('color');
          }
        }
      } catch { }
    }
    texintegrSnapshots.clear();

    for (const [wrap, snap] of latexrenderSnapshots.entries()) {
      try {
        const parent = wrap?.parentNode;
        const imgEl = snap?.imgEl;
        if (parent && imgEl) {
          imgEl.removeAttribute?.('data-mg-rendered');
          parent.insertBefore(imgEl, wrap);
          parent.removeChild(wrap);
        }
      } catch { }
    }
    latexrenderSnapshots.clear();

    for (const snap of textNodeSnapshots) {
      try {
        const anchor = snap.insertedNodes.find(n => n && n.parentNode);
        const parent = anchor?.parentNode;
        if (!parent) continue;
        parent.insertBefore(snap.textNode, anchor);
        for (const n of snap.insertedNodes) {
          if (n && n.parentNode === parent) {
            parent.removeChild(n);
          }
        }
      } catch { }
    }
    textNodeSnapshots.clear();
  }

  function getMathVisualRect(el) {
    const fallback = el?.getBoundingClientRect?.() || { left: 8, top: 8, bottom: 24, right: 80, width: 72, height: 16 };
    if (!el || typeof el.querySelectorAll !== 'function') return fallback;
    const hasFallback = Boolean(fallback && (fallback.width > 0 || fallback.height > 0));
    let left = hasFallback ? fallback.left : Infinity;
    let top = hasFallback ? fallback.top : Infinity;
    let right = hasFallback ? fallback.right : -Infinity;
    let bottom = hasFallback ? fallback.bottom : -Infinity;
    let found = hasFallback;
    const isScrollClipped = Boolean(
      el.classList?.contains?.('mg-math-scroll-x') ||
      el.getAttribute?.('data-display') === 'true' ||
      el.classList?.contains?.('mg-tex-display')
    );
    const nodes = el.querySelectorAll('mjx-container[jax="SVG"], mjx-container, mjx-container > svg, .mg-katex-host, .katex, .katex-html, .mg-busytex-forum-img, .mg-tikz-svg');
    for (const node of nodes) {
      const r = node?.getBoundingClientRect?.();
      if (!r || (r.width <= 0 && r.height <= 0)) continue;
      const clampedLeft = (isScrollClipped && hasFallback) ? Math.max(fallback.left, r.left) : r.left;
      const clampedRight = (isScrollClipped && hasFallback) ? Math.min(fallback.right, r.right) : r.right;
      if (!found) {
        left = clampedLeft;
        top = r.top;
        right = clampedRight;
        bottom = r.bottom;
        found = true;
      } else {
        left = Math.min(left, clampedLeft);
        top = Math.min(top, r.top);
        right = Math.max(right, clampedRight);
        bottom = Math.max(bottom, r.bottom);
      }
    }
    if (!found) return fallback;
    return {
      left,
      top,
      right,
      bottom,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }

  if (typeof window !== 'undefined') {
    window.__mathglassOverrideHelpers = {
      ENGINE_LATEX,
      ENGINE_CLASSIC,
      ENGINE_KATEX,
      ENGINE_CM,
      ENGINE_BUSYTEX,
      BUSYTEX_FALLBACK_NONE,
      normalizeEngine,
      normalizeBusyTexFallbackEngine,
      getEngine,
      setEngine,
      getBusyTexFallbackEngine,
      setBusyTexFallbackEngine,
      getForumOverrideEnabled: () => overrideEnabled,
      isTargetOverrideUrl,
      tokenizeMathText,
      renderFormulaToNode,
      renderTexintegrElement,
      isLatexrenderImage,
      renderLatexrenderImageElement,
      rerenderExistingOverrideElement,
      scanAndRender,
      restoreOriginalForumDom,
      removeResidualKatexAssets,
      ensureMathJaxStylesheet,
      ensureKatexStylesheet,
      buildSourcePayloads,
      getMathVisualRect,
    };
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const effectiveUrl = (typeof window.__mathglassVirtualUrl === 'string' && window.__mathglassVirtualUrl)
    ? window.__mathglassVirtualUrl
    : window.location.href;
  if (!isTargetOverrideUrl(effectiveUrl)) return;
  if (window.__mathglassOverrideMounted) return;
  window.__mathglassOverrideMounted = true;

  let isRendering = false;
  let scheduledTimer = null;
  const pendingRoots = new Set();

  function flushRenderQueue() {
    scheduledTimer = null;
    if (!overrideEnabled || isRendering) return;
    if (!isEngineApiReady(activeEngine)) return;

    isRendering = true;
    try {
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      if (roots.length === 0) {
        scanAndRender(document.body || document.documentElement, document, activeEngine);
      } else {
        for (const root of roots) {
          if (root && document.contains?.(root)) {
            scanAndRender(root, document, activeEngine);
          }
        }
      }
    } finally {
      isRendering = false;
    }
  }

  function scheduleScan(targetNode) {
    if (!overrideEnabled) return;
    if (targetNode) pendingRoots.add(targetNode);
    if (scheduledTimer !== null) return;
    scheduledTimer = setTimeout(flushRenderQueue, 32);
  }

  let sourcePopupEl = null;
  let sourceActiveEl = null;
  let sourcePinned = false;
  let sourceShowTimer = null;
  let sourceHideTimer = null;
  let sourceCopiedTimer = null;
  let pointerInsidePopup = false;
  let pointerDownInPopup = false;
  let suppressOutsideClickUntil = 0;
  let lastPointer = { x: -1, y: -1, hasCoords: false };

  function clearSourceTimers() {
    if (sourceShowTimer) { clearTimeout(sourceShowTimer); sourceShowTimer = null; }
    if (sourceHideTimer) { clearTimeout(sourceHideTimer); sourceHideTimer = null; }
  }

  function clearSourceCopiedState() {
    if (sourceCopiedTimer) { clearTimeout(sourceCopiedTimer); sourceCopiedTimer = null; }
    sourceActiveEl?.classList?.remove?.('mg-source-copied');
    sourcePopupEl?.classList?.remove?.('is-copied');
  }

  function isPopupActive() {
    return Boolean(sourcePopupEl?.classList?.contains?.('active'));
  }

  function isPointInsideRect(rect, x, y, pad = 0) {
    if (!rect || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    return (
      x >= rect.left - pad &&
      x <= rect.right + pad &&
      y >= rect.top - pad &&
      y <= rect.bottom + pad
    );
  }

  function hasSelectionInsidePopup() {
    if (!sourcePopupEl || typeof window.getSelection !== 'function') return false;
    try {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !String(sel).trim()) return false;
      return Boolean(
        (sel.anchorNode && sourcePopupEl.contains(sel.anchorNode)) ||
        (sel.focusNode && sourcePopupEl.contains(sel.focusNode))
      );
    } catch {
      return false;
    }
  }

  function isPointerInsidePopup(x = lastPointer.x, y = lastPointer.y, pad = 0) {
    if (!isPopupActive() || !sourcePopupEl) return false;
    if (pointerInsidePopup || pointerDownInPopup) return true;
    try {
      if (sourcePopupEl.matches?.(':hover')) return true;
    } catch { }
    if (lastPointer.hasCoords || (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && y >= 0)) {
      const pr = sourcePopupEl.getBoundingClientRect?.();
      if (pr && pr.width > 0 && pr.height > 0 && isPointInsideRect(pr, x, y, pad)) {
        return true;
      }
    }
    return false;
  }

  function isPointInBridgeCorridor(x, y) {
    if (!isPopupActive() || !sourceActiveEl || !sourcePopupEl) return false;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const r = getMathVisualRect(sourceActiveEl);
    const pr = sourcePopupEl.getBoundingClientRect?.();
    if (!r || !pr || r.width <= 0 || pr.width <= 0) return false;
    const minX = Math.min(r.left, pr.left) - 4;
    const maxX = Math.max(r.right, pr.right) + 4;
    if (x < minX || x > maxX) return false;
    if (pr.top >= r.bottom && pr.top - r.bottom <= 20) {
      return y >= r.bottom - 2 && y <= pr.top + 2;
    }
    if (r.top >= pr.bottom && r.top - pr.bottom <= 20) {
      return y >= pr.bottom - 2 && y <= r.top + 2;
    }
    return false;
  }

  function scheduleHideSourcePopup(delay = 360) {
    clearTimeout(sourceHideTimer);
    sourceHideTimer = setTimeout(() => {
      sourceHideTimer = null;
      if (sourcePinned) return;
      if (pointerDownInPopup || isPointerInsidePopup() || hasSelectionInsidePopup()) return;
      if (sourceActiveEl?.matches?.(':hover')) return;
      hideSourcePopup();
    }, delay);
  }

  function copyFormulaText(text, formulaEl) {
    const str = String(text ?? '');
    if (!str) return;
    const markCopied = () => {
      clearSourceCopiedState();
      if (formulaEl?.classList) formulaEl.classList.add('mg-source-copied');
      if (sourcePopupEl?.classList) sourcePopupEl.classList.add('is-copied');
      sourceCopiedTimer = setTimeout(() => {
        sourceCopiedTimer = null;
        formulaEl?.classList?.remove?.('mg-source-copied');
        sourcePopupEl?.classList?.remove?.('is-copied');
      }, 1300);
    };
    const fallbackCopy = () => {
      try {
        const prevActive = document.activeElement;
        const sel = window.getSelection?.();
        const savedRanges = [];
        if (sel && sel.rangeCount > 0) {
          for (let i = 0; i < sel.rangeCount; i++) {
            savedRanges.push(sel.getRangeAt(i).cloneRange());
          }
        }
        const ta = document.createElement('textarea');
        ta.value = str;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;pointer-events:none';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        if (sel) {
          try {
            sel.removeAllRanges();
            for (const r of savedRanges) sel.addRange(r);
          } catch { }
        }
        if (prevActive && prevActive !== document.body && document.contains(prevActive) && typeof prevActive.focus === 'function') {
          try { prevActive.focus({ preventScroll: true }); } catch { }
        }
        markCopied();
      } catch { }
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(str).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  }

  function hideSourcePopup() {
    clearSourceTimers();
    clearSourceCopiedState();
    sourcePinned = false;
    pointerInsidePopup = false;
    pointerDownInPopup = false;
    if (sourceActiveEl) {
      sourceActiveEl.classList?.remove?.('mg-source-active', 'mg-source-copied');
      sourceActiveEl = null;
    }
    if (sourcePopupEl) {
      sourcePopupEl.classList.remove('active', 'is-copied');
    }
  }

  function ensureSourcePopup() {
    if (sourcePopupEl && document.body?.contains(sourcePopupEl)) return sourcePopupEl;
    const pop = document.createElement('div');
    pop.id = 'mg-source-popup';
    pop.setAttribute('role', 'tooltip');
    pop.setAttribute('aria-label', 'Πηγαίος κώδικας μαθηματικής έκφρασης');
    pop.innerHTML = `
      <div class="mg-src-block">
        <code class="mg-src-code" id="mg-src-raw"></code>
      </div>
      <div class="mg-src-copied-toast" aria-live="polite">Αντιγράφηκε ✓</div>
    `;
    pop.addEventListener('pointerenter', e => {
      if (e.pointerType === 'touch') return;
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointerdown', () => {
      pointerDownInPopup = true;
      pointerInsidePopup = true;
      clearSourceTimers();
    });
    pop.addEventListener('pointerleave', e => {
      if (sourcePinned || e.pointerType === 'touch' || pointerDownInPopup) return;
      const pr = pop.getBoundingClientRect?.();
      if (pr && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        if (e.clientX > pr.left + 1 && e.clientX < pr.right - 1 && e.clientY > pr.top + 1 && e.clientY < pr.bottom - 1) {
          pointerInsidePopup = true;
          return;
        }
      }
      pointerInsidePopup = false;
      const related = e.relatedTarget;
      if (related && sourceActiveEl?.contains?.(related)) return;
      if (hasSelectionInsidePopup()) return;
      scheduleHideSourcePopup(320);
    });
    (document.body || document.documentElement).appendChild(pop);
    sourcePopupEl = pop;
    return pop;
  }

  function showSourcePopupFor(el, pinned = false) {
    if (!el) return;
    const formula = el.getAttribute('data-mg-formula') || el.getAttribute('data-formula') || '';
    const { raw } = buildSourcePayloads(formula);
    if (!raw) return;

    clearSourceTimers();
    const pop = ensureSourcePopup();
    if (sourceActiveEl && sourceActiveEl !== el) {
      sourceActiveEl.classList.remove('mg-source-active', 'mg-source-copied');
      clearSourceCopiedState();
    }
    sourceActiveEl = el;
    sourceActiveEl.classList.add('mg-source-active');
    sourcePinned = Boolean(pinned);

    const rawEl = pop.querySelector('#mg-src-raw');
    if (rawEl) rawEl.textContent = raw;

    pop.classList.add('active');
    pop.style.left = '0px';
    pop.style.top = '0px';
    const GAP = 8;
    const r = getMathVisualRect(el);
    const pr = pop.getBoundingClientRect?.() || { width: 220, height: 48 };
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    let left = Math.max(8, Math.min(r.left, vw - pr.width - 8));
    let top = r.bottom + GAP;
    if (top + pr.height > vh - 8 && r.top - pr.height - GAP >= 8) {
      top = r.top - pr.height - GAP;
    } else if (top + pr.height > vh - 8) {
      top = Math.max(8, vh - pr.height - 8);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    if (lastPointer.hasCoords) {
      const finalRect = pop.getBoundingClientRect?.();
      pointerInsidePopup = Boolean(finalRect && isPointInsideRect(finalRect, lastPointer.x, lastPointer.y));
    }
  }

  function installSourcePopupListeners() {
    if (window.__mathglassSourcePopupBound) return;
    if (typeof document.addEventListener !== 'function') return;
    window.__mathglassSourcePopupBound = true;

    document.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      if (!isPopupActive() || !sourcePopupEl) return;
      const pr = sourcePopupEl.getBoundingClientRect?.();
      if (pr && isPointInsideRect(pr, e.clientX, e.clientY)) {
        pointerInsidePopup = true;
        clearSourceTimers();
        return;
      }
      if (!pointerDownInPopup && pointerInsidePopup) {
        pointerInsidePopup = false;
        if (!sourcePinned && !sourceActiveEl?.matches?.(':hover') && !hasSelectionInsidePopup()) {
          scheduleHideSourcePopup(320);
        }
        return;
      }
      if (sourceHideTimer && !sourcePinned && isPointInBridgeCorridor(e.clientX, e.clientY)) {
        scheduleHideSourcePopup(400);
      }
    }, { passive: true, capture: true });

    const finishPopupPointerDown = e => {
      if (!pointerDownInPopup) return;
      pointerDownInPopup = false;
      const pr = sourcePopupEl?.getBoundingClientRect?.();
      const inside = Boolean(pr && Number.isFinite(e?.clientX) && Number.isFinite(e?.clientY) && isPointInsideRect(pr, e.clientX, e.clientY));
      pointerInsidePopup = inside;
      if (!inside) {
        suppressOutsideClickUntil = Date.now() + 160;
        if (!sourcePinned && !hasSelectionInsidePopup() && !sourceActiveEl?.matches?.(':hover')) {
          scheduleHideSourcePopup(320);
        }
      }
    };
    window.addEventListener?.('pointerup', finishPopupPointerDown, true);
    window.addEventListener?.('pointercancel', finishPopupPointerDown, true);

    document.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        lastPointer = { x: e.clientX, y: e.clientY, hasCoords: true };
      }
      if (sourcePopupEl?.contains(e.target)) {
        pointerInsidePopup = true;
        clearSourceTimers();
        return;
      }
      if (isPointerInsidePopup(e.clientX, e.clientY)) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (!target) return;
      if (sourceHideTimer) { clearTimeout(sourceHideTimer); sourceHideTimer = null; }
      if (isPopupActive() && sourceActiveEl === target) return;
      clearTimeout(sourceShowTimer);
      sourceShowTimer = setTimeout(() => {
        if (isPointerInsidePopup()) return;
        if (!sourcePinned || sourceActiveEl === target) showSourcePopupFor(target, sourcePinned);
      }, 140);
    }, false);

    document.addEventListener('pointerout', e => {
      if (e.pointerType === 'touch' || sourcePinned) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (!target) return;
      const related = e.relatedTarget;
      if (related && (target.contains(related) || sourcePopupEl?.contains(related))) return;
      if (isPointerInsidePopup(e.clientX, e.clientY)) return;
      clearTimeout(sourceShowTimer);
      if (isPopupActive() && sourceActiveEl === target) {
        scheduleHideSourcePopup(420);
      }
    }, false);

    document.addEventListener('pointerleave', () => {
      lastPointer.hasCoords = false;
      if (!sourcePinned && !pointerDownInPopup && isPopupActive() && !hasSelectionInsidePopup()) {
        pointerInsidePopup = false;
        scheduleHideSourcePopup(260);
      }
    });

    document.addEventListener('click', e => {
      if (e.defaultPrevented || (typeof e.button === 'number' && e.button !== 0) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.detail > 1) return;
      if (sourcePopupEl?.contains(e.target)) return;
      if (Date.now() < suppressOutsideClickUntil) return;
      const target = e.target?.closest?.(`.${OVERRIDE_CLASS}`);
      if (target) {
        if (target.closest?.('a[href], button, input, select, textarea, label, [role="button"]')) {
          return;
        }
        try {
          const sel = window.getSelection?.();
          if (sel && !sel.isCollapsed && String(sel).trim()) return;
        } catch { }
        const formula = target.getAttribute('data-mg-formula') || target.getAttribute('data-formula') || '';
        const { raw } = buildSourcePayloads(formula);
        if (raw) {
          if (!isPopupActive() || sourceActiveEl !== target) {
            showSourcePopupFor(target, false);
          }
          copyFormulaText(raw, target);
        }
        return;
      }
      if (isPopupActive()) hideSourcePopup();
    }, false);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isPopupActive()) hideSourcePopup();
    }, true);

    window.addEventListener?.('scroll', e => {
      if (!isPopupActive()) return;
      if (e?.target && (e.target === sourcePopupEl || sourcePopupEl?.contains?.(e.target))) return;
      if (sourcePinned || pointerDownInPopup || isPointerInsidePopup()) return;
      hideSourcePopup();
    }, { passive: true, capture: true });
  }

  let overrideStarted = false;
  let overrideObserver = null;
  let externalEngineApplied = false;
  let externalFallbackApplied = false;
  let externalOverrideApplied = false;

  function scheduleScanWhenEngineReady(targetEng) {
    const mjPending = window.MathJax?.startup?.promise;
    if (!mjPending || typeof mjPending.then !== 'function') return;
    const expectedGen = engineGeneration;
    mjPending.then(() => {
      if (!overrideEnabled || !overrideStarted || engineGeneration !== expectedGen) return;
      if (!isEngineApiReady(targetEng)) return;
      batchKeys.clear();
      batchTotal = 0;
      batchDone = 0;
      isRendering = true;
      try {
        scanAndRender(document.body || document.documentElement, document, targetEng);
      } finally {
        isRendering = false;
      }
    }).catch(() => { });
  }

  function applyForumEngine(nextEngine) {
    externalEngineApplied = true;
    const prev = activeEngine;
    const next = setEngine(nextEngine);
    if (prev !== next) {
      busytexInFlight.clear();
      drainStaleCompileQueue();
    }
    if (!overrideEnabled || !overrideStarted || prev === next) return;
    if (!isEngineApiReady(next)) {
      scheduleScanWhenEngineReady(next);
      return;
    }
    batchKeys.clear();
    batchTotal = 0;
    batchDone = 0;
    isRendering = true;
    try {
      scanAndRender(document.body || document.documentElement, document, next);
    } finally {
      isRendering = false;
    }
  }

  function applyForumBusyTexFallback(nextFallback) {
    externalFallbackApplied = true;
    const prev = busytexFallbackEngine;
    const next = setBusyTexFallbackEngine(nextFallback);
    if (!overrideEnabled || !overrideStarted || activeEngine !== ENGINE_BUSYTEX || prev === next) return;
    const doc = document;
    ensureBusyTexFallbackStylesheet(doc, next);
    const scope = doc.body || doc.documentElement;
    if (!scope?.querySelectorAll) return;
    isRendering = true;
    try {
      scope.querySelectorAll(`.${OVERRIDE_CLASS}[data-mg-rendered="1"][data-mg-engine="${ENGINE_BUSYTEX}"]`).forEach(el => {
        const isPending = el.getAttribute('data-mg-busytex-pending') === '1';
        const isFallback = el.getAttribute('data-mg-busytex-fallback') === '1';
        if (!isPending && !isFallback) return;
        const formula = el.getAttribute('data-mg-formula') || el.getAttribute('data-formula') || '';
        if (!formula) return;
        const display = el.getAttribute('data-display') === 'true';
        placeBusyTexFallbackOrPlaceholder(el, formula, display, doc, isFallback);
        syncOverflowForElement(el);
      });
    } finally {
      isRendering = false;
    }
  }

  function applyForumOverrideEnabled(nextEnabled) {
    externalOverrideApplied = true;
    const next = nextEnabled !== false;
    const prev = overrideEnabled;
    overrideEnabled = next;
    if (typeof window !== 'undefined') {
      window.__mathglassOverrideEnabled = next;
    }
    syncOverrideLocalStorageMirror(next);
    syncOverrideDomFlag(next);

    if (!next) {
      if (scheduledTimer !== null) {
        clearTimeout(scheduledTimer);
        scheduledTimer = null;
      }
      pendingRoots.clear();
      try { overrideObserver?.disconnect?.(); } catch { }
      engineGeneration++;
      busytexInFlight.clear();
      batchKeys.clear();
      batchTotal = 0;
      batchDone = 0;
      drainStaleCompileQueue();
      hideBusyTexProgressUi();
      hideSourcePopup();
      if (prev) {
        restoreOriginalForumDom();
      }
      return;
    }

    if (!overrideStarted) {
      startOverrideWhenEngineReady();
      return;
    }
    try {
      const target = document.body || document.documentElement;
      if (overrideObserver && target) {
        overrideObserver.observe(target, { childList: true, subtree: true });
      }
    } catch { }
    if (!prev) {
      if (isEngineApiReady(activeEngine)) {
        isRendering = true;
        try {
          scanAndRender(document.body || document.documentElement, document, activeEngine);
        } finally {
          isRendering = false;
        }
      } else {
        scheduleScanWhenEngineReady(activeEngine);
      }
    }
  }

  window.__mathglassSetForumEngine = applyForumEngine;
  window.__mathglassSetForumBusytexFallback = applyForumBusyTexFallback;
  window.__mathglassSetForumOverrideEnabled = applyForumOverrideEnabled;

  function installEngineStorageListener() {
    if (window.__mathglassOverrideStorageBound) return;
    window.__mathglassOverrideStorageBound = true;
    const storageRoot = (typeof browser !== 'undefined' && browser.storage)
      ? browser.storage
      : (typeof chrome !== 'undefined' ? chrome.storage : null);
    if (storageRoot?.onChanged) {
      try {
        storageRoot.onChanged.addListener((changes, area) => {
          if (area !== 'local' || !changes) return;
          if (changes[ENGINE_STORAGE_KEY]) {
            applyForumEngine(changes[ENGINE_STORAGE_KEY].newValue);
          }
          if (changes[BUSYTEX_FALLBACK_STORAGE_KEY]) {
            applyForumBusyTexFallback(changes[BUSYTEX_FALLBACK_STORAGE_KEY].newValue);
          }
          if (changes[FORUM_OVERRIDE_STORAGE_KEY]) {
            applyForumOverrideEnabled(changes[FORUM_OVERRIDE_STORAGE_KEY].newValue !== false);
          }
        });
      } catch { }
    }
    if (typeof window.addEventListener === 'function') {
      try {
        window.addEventListener('storage', e => {
          if (!e || typeof e.key !== 'string') return;
          if (e.key === ENGINE_STORAGE_KEY && e.newValue) {
            applyForumEngine(e.newValue);
          } else if (e.key === BUSYTEX_FALLBACK_STORAGE_KEY && e.newValue) {
            applyForumBusyTexFallback(e.newValue);
          } else if (e.key === FORUM_OVERRIDE_STORAGE_KEY && e.newValue !== null) {
            applyForumOverrideEnabled(e.newValue !== 'false');
          } else if (e.key === FORUM_OVERRIDE_LS_KEY && e.newValue !== null) {
            applyForumOverrideEnabled(e.newValue !== '0');
          }
        });
      } catch { }
    }
  }

  function resolveInitialStoredPrefs(done) {
    const extApi = (typeof browser !== 'undefined' && browser.storage?.local)
      ? browser.storage.local
      : (typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : null);

    if (extApi) {
      let settled = false;
      const finish = res => {
        if (settled) return;
        settled = true;
        const val = res?.[ENGINE_STORAGE_KEY];
        if (!externalEngineApplied && val !== undefined) setEngine(val);
        const fb = res?.[BUSYTEX_FALLBACK_STORAGE_KEY];
        if (!externalFallbackApplied && fb !== undefined) setBusyTexFallbackEngine(fb);
        const ov = res?.[FORUM_OVERRIDE_STORAGE_KEY];
        if (!externalOverrideApplied && ov !== undefined) overrideEnabled = ov !== false;
        syncOverrideLocalStorageMirror(overrideEnabled);
        syncOverrideDomFlag(overrideEnabled);
        done({ engine: activeEngine, busytexFallbackEngine, overrideEnabled });
      };
      try {
        const maybePromise = extApi.get([ENGINE_STORAGE_KEY, BUSYTEX_FALLBACK_STORAGE_KEY, FORUM_OVERRIDE_STORAGE_KEY], finish);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(finish, () => finish({}));
        }
      } catch {
        finish({});
      }
      return;
    }

    if (typeof window.__mathglassInlineRuntime?.storageGet === 'function') {
      Promise.resolve(window.__mathglassInlineRuntime.storageGet([ENGINE_STORAGE_KEY, BUSYTEX_FALLBACK_STORAGE_KEY, FORUM_OVERRIDE_STORAGE_KEY]))
        .then(res => {
          if (!externalEngineApplied && res && res[ENGINE_STORAGE_KEY] !== undefined) {
            setEngine(res[ENGINE_STORAGE_KEY]);
          }
          if (!externalFallbackApplied && res && res[BUSYTEX_FALLBACK_STORAGE_KEY] !== undefined) {
            setBusyTexFallbackEngine(res[BUSYTEX_FALLBACK_STORAGE_KEY]);
          }
          if (!externalOverrideApplied && res && res[FORUM_OVERRIDE_STORAGE_KEY] !== undefined) {
            overrideEnabled = res[FORUM_OVERRIDE_STORAGE_KEY] !== false;
          }
          syncOverrideLocalStorageMirror(overrideEnabled);
          syncOverrideDomFlag(overrideEnabled);
          done({ engine: activeEngine, busytexFallbackEngine, overrideEnabled });
        })
        .catch(() => {
          syncOverrideLocalStorageMirror(overrideEnabled);
          syncOverrideDomFlag(overrideEnabled);
          done({ engine: activeEngine, busytexFallbackEngine, overrideEnabled });
        });
      return;
    }

    syncOverrideLocalStorageMirror(overrideEnabled);
    syncOverrideDomFlag(overrideEnabled);
    done({ engine: activeEngine, busytexFallbackEngine, overrideEnabled });
  }

  let overflowResizeTimer = null;

  function installOverflowResizeListener() {
    if (typeof window === 'undefined' || window.__mathglassOverflowResizeBound) return;
    window.__mathglassOverflowResizeBound = true;
    window.addEventListener?.('resize', () => {
      if (overflowResizeTimer) clearTimeout(overflowResizeTimer);
      overflowResizeTimer = setTimeout(() => {
        overflowResizeTimer = null;
        syncAllOverflowElements(document.body || document.documentElement);
      }, 80);
    }, { passive: true });
    if (typeof document !== 'undefined' && document.fonts?.ready?.then) {
      document.fonts.ready.then(() => {
        syncAllOverflowElements(document.body || document.documentElement);
      }).catch(() => { });
    }
  }

  function startOverride() {
    if (!overrideEnabled) return;
    overrideStarted = true;
    isRendering = true;
    try {
      scanAndRender(document.body || document.documentElement, document, activeEngine);
    } finally {
      isRendering = false;
    }
    installSourcePopupListeners();
    installOverflowResizeListener();

    if (typeof MutationObserver === 'function' && (document.body || document.documentElement)) {
      if (!overrideObserver) {
        overrideObserver = new MutationObserver(mutations => {
          if (!overrideEnabled || isRendering) return;
          for (const m of mutations) {
            if (!m.addedNodes || m.addedNodes.length === 0) continue;
            const targetEl = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
            if (targetEl?.closest?.('#mathglass-inline-panel, #mg-source-popup, #mg-busytex-runner-frame, #mg-busytex-forum-progress, mjx-container, .mg-math-override, .mg-katex-host, .mg-busytex-forum-host, #MJX-SVG-styles, #MJX-CM-SVG-styles, #mg-katex-css')) {
              continue;
            }
            for (const node of m.addedNodes) {
              if (!node) continue;
              if (node.nodeType === 1) {
                if (
                  node.id === 'mathglass-inline-panel' ||
                  node.id === 'mg-source-popup' ||
                  node.id === BUSYTEX_RUNNER_FRAME_ID ||
                  node.id === BUSYTEX_PROGRESS_ID ||
                  node.id === 'MJX-SVG-styles' ||
                  node.id === 'MJX-CM-SVG-styles' ||
                  node.id === 'mg-katex-css' ||
                  node.tagName === 'MJX-CONTAINER' ||
                  node.classList?.contains?.(OVERRIDE_CLASS) ||
                  node.classList?.contains?.('mg-katex-host') ||
                  node.classList?.contains?.('mg-busytex-forum-host') ||
                  /^message_\d+$/.test(node.id || '')
                ) {
                  continue;
                }
                scheduleScan(node);
              } else if (node.nodeType === 3) {
                const val = node.nodeValue || '';
                if (val.includes('$') || /\[tex\]/i.test(val) || val.includes('\\[') || val.includes('\\(')) {
                  scheduleScan(targetEl || document.body);
                }
              }
            }
          }
        });
      }
      overrideObserver.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      });
      window.__mathglassOverrideObserver = overrideObserver;
    }
  }

  function startOverrideWhenEngineReady() {
    if (!overrideEnabled) return;
    if (activeEngine === ENGINE_KATEX && getKaTeXApi()) {
      startOverride();
      const mjPending = window.MathJax?.startup?.promise;
      if (!getMathJaxApi() && mjPending && typeof mjPending.then === 'function') {
        mjPending.then(() => {
          if (overrideEnabled && activeEngine === ENGINE_KATEX) scheduleScan();
        }).catch(() => { });
      }
      return;
    }
    if (activeEngine === ENGINE_CM && getMathJaxCmApi()) {
      startOverride();
      return;
    }
    const mj = window.MathJax;
    if (mj && typeof mj.tex2svg === 'function') {
      startOverride();
      return;
    }
    if (mj?.startup?.promise && typeof mj.startup.promise.then === 'function') {
      mj.startup.promise.then(() => {
        if (overrideEnabled) startOverride();
      }).catch(() => { });
      return;
    }
    startOverride();
  }

  function bootWhenEngineReady() {
    installEngineStorageListener();
    resolveInitialStoredPrefs(({ overrideEnabled: isOn }) => {
      if (!isOn) return;
      startOverrideWhenEngineReady();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootWhenEngineReady, { once: true });
  } else {
    bootWhenEngineReady();
  }
})();
