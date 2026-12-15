// Background v3.4.0 — αξιόπιστο toggle + proxy για insert/tracker
(() => {
  'use strict';
  const KEYS = { draft: 'latex_editor_text', geometry: 'latex_panel_geometry' };
  const MSG = {
    INSERT: 'latex-insert-into-page',
    TRACKER: 'latex-inject-tracker',
    CAPTURE_TAB: 'latex-capture-visible-tab',
    TOGGLE_EDITOR: 'latex-toggle-editor',
  };
  const CONTENT_PANEL = 'js/content/floating-panel.js';
  const CONTENT_TRACKER = 'js/content/tracker.js';
  const actionApi = (typeof chrome !== 'undefined' && chrome.action) ? chrome.action
    : (typeof browser !== 'undefined' && browser.action ? browser.action : null);
  const sidePanelApi = (typeof chrome !== 'undefined' && chrome.sidePanel) || null;
  const sidebarApi = (typeof browser !== 'undefined' && browser.sidebarAction) || null;
  const extStorageLocal = (typeof browser !== 'undefined' && browser.storage?.local) ? browser.storage.local
    : ((typeof chrome !== 'undefined' && chrome.storage?.local) ? chrome.storage.local : null);

  function extStorageGet(keys) {
    if (!extStorageLocal) return Promise.resolve({});
    return new Promise(resolve => {
      let settled = false;
      const finish = r => {
        if (settled) return;
        settled = true;
        resolve(r && typeof r === 'object' ? r : {});
      };
      try {
        const p = extStorageLocal.get(keys, r => {
          const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
          finish(err ? {} : r);
        });
        if (p && typeof p.then === 'function') p.then(finish, () => finish({}));
      } catch {
        finish({});
      }
    });
  }

  function extStorageSet(obj) {
    if (!extStorageLocal || !obj || typeof obj !== 'object') return Promise.resolve(false);
    return new Promise(resolve => {
      let settled = false;
      const finish = ok => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const p = extStorageLocal.set(obj, () => {
          const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
          finish(!err);
        });
        if (p && typeof p.then === 'function') p.then(() => finish(true), () => finish(false));
      } catch {
        finish(false);
      }
    });
  }
  const PROTECTED_PREFIXES = [
    'chrome://',
    'chrome-untrusted://',
    'chrome-search://',
    'devtools://',
    'edge://',
    'brave://',
    'opera://',
    'vivaldi://',
    'about:',
    'view-source:',
    'chrome-extension://',
    'moz-extension://',
    'extension://',
    'resource://',
    'https://chrome.google.com/webstore',
    'https://chromewebstore.google.com',
    'https://addons.mozilla.org',
    'https://microsoftedge.microsoft.com/addons',
  ];

  let fileSchemeAllowed = false;
  try {
    const extApi = (typeof chrome !== 'undefined' && chrome.extension?.isAllowedFileSchemeAccess)
      ? chrome.extension
      : ((typeof browser !== 'undefined' && browser.extension?.isAllowedFileSchemeAccess) ? browser.extension : null);
    if (extApi) {
      const res = extApi.isAllowedFileSchemeAccess(allowed => {
        fileSchemeAllowed = Boolean(allowed);
      });
      if (res && typeof res.then === 'function') {
        res.then(allowed => { fileSchemeAllowed = Boolean(allowed); }, () => { });
      }
    }
  } catch { }

  const isProtectedPage = url => {
    const normalized = String(url || '').trim().toLowerCase();
    if (!normalized) return true;
    if (normalized.startsWith('file://') && !fileSchemeAllowed) return true;
    return PROTECTED_PREFIXES.some(p => normalized.startsWith(p));
  };

  /** @type {Map<number, Set<chrome.runtime.Port>>} */
  const sidePanelPorts = new Map();
  /** @type {Set<number>} */
  const openingWindows = new Set();

  function ensureSidePanelEnabled() {
    if (!sidePanelApi?.setOptions) return;
    try {
      const res = sidePanelApi.setOptions({ enabled: true, path: 'popup.html' });
      if (res && typeof res.catch === 'function') res.catch(() => { });
    } catch { }
  }

  function closeSidePanelPorts(wid) {
    const hasWid = Number.isInteger(wid);
    const ports = hasWid ? sidePanelPorts.get(wid) : null;
    if (!ports || ports.size === 0) return false;
    let sent = 0;
    for (const port of Array.from(ports)) {
      try {
        port.postMessage({ type: 'close-sidepanel' });
        sent++;
      } catch { }
    }
    sidePanelPorts.delete(wid);
    if (hasWid) openingWindows.delete(wid);
    return sent > 0;
  }

  function toggleSidePanel(tab) {
    if (!sidePanelApi?.open) return Promise.resolve(false);
    const wid = tab.windowId;
    const hasWid = Number.isInteger(wid);

    if (hasWid && closeSidePanelPorts(wid)) {
      return Promise.resolve(true);
    }
    if (hasWid && openingWindows.has(wid)) {
      return Promise.resolve(true);
    }

    if (hasWid) {
      openingWindows.add(wid);
      setTimeout(() => openingWindows.delete(wid), 1500);
    }

    const openTarget = hasWid ? { windowId: wid } : { tabId: tab.id };
    try {
      const p = sidePanelApi.open(openTarget);
      return Promise.resolve(p)
        .then(() => true)
        .catch(e => {
          if (hasWid) openingWindows.delete(wid);
          console.warn('[LaTeX] side panel open failed:', e);
          return false;
        });
    } catch (e) {
      if (hasWid && tab.id) {
        try {
          const p2 = sidePanelApi.open({ tabId: tab.id });
          return Promise.resolve(p2)
            .then(() => true)
            .catch(e2 => {
              openingWindows.delete(wid);
              console.warn('[LaTeX] side panel fallback open failed:', e2);
              return false;
            });
        } catch (e2) {
          openingWindows.delete(wid);
          console.warn('[LaTeX] side panel fallback open failed:', e2);
          return Promise.resolve(false);
        }
      }
      if (hasWid) openingWindows.delete(wid);
      console.warn('[LaTeX] side panel open failed:', e);
      return Promise.resolve(false);
    }
  }

  function toggleSidebar() {
    if (!sidebarApi) return;
    if (typeof sidebarApi.toggle === 'function') { try { sidebarApi.toggle(); } catch { } return; }
    if (typeof sidebarApi.isOpen === 'function') {
      sidebarApi.isOpen({}, isOpen => { try { isOpen ? sidebarApi.close() : sidebarApi.open(); } catch { } });
      return;
    }
    try { sidebarApi.open(); } catch { }
  }

  function injectPanel(tabId) {
    return (typeof chrome !== 'undefined' ? chrome : browser).scripting.executeScript({
      target: { tabId }, files: [CONTENT_PANEL],
    });
  }

  const lastToggleByTab = new Map();
  function handleToggle(tab) {
    if (!tab?.id) return;
    const now = Date.now();
    const prev = lastToggleByTab.get(tab.id) || 0;
    if (now - prev < 220) return;
    lastToggleByTab.set(tab.id, now);

    if (offscreenApi && !musicHostPort) {
      if (lastMusicStateSnapshot?.state?.enabled) {
        void ensureOffscreenMusicDoc();
      } else {
        void extStorageGet(['latex_ambient_music_enabled']).then(r => {
          if (r?.latex_ambient_music_enabled === true && !musicHostPort) void ensureOffscreenMusicDoc();
        });
      }
    }

    const targetUrl = tab.url || tab.pendingUrl || '';
    if (!isProtectedPage(targetUrl)) {
      return injectPanel(tab.id).catch(e => {
        console.warn('[LaTeX] inject failed:', e);
        if (sidePanelApi?.open) return toggleSidePanel(tab);
        if (sidebarApi) { toggleSidebar(); }
      });
    }
    if (sidePanelApi?.open) { return toggleSidePanel(tab); }
    if (sidebarApi) { toggleSidebar(); return; }
  }

  function __insertIntoPageFn(code) {
    const isEditable = e => {
      if (!e) return false;
      const tag = (e.tagName || '').toLowerCase();
      if (tag === 'textarea') return true;
      if (tag === 'input') return ['text', 'search', 'email', 'url'].includes((e.type || 'text').toLowerCase());
      if (e.isContentEditable) return true;
      return false;
    };
    let el = (typeof window.__latexGetLastFocused === 'function') ? window.__latexGetLastFocused() : null;
    if (!isEditable(el)) el = document.activeElement;
    if (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!isEditable(el)) {
      const f = document.forms?.postform;
      if (f?.elements?.message) el = f.elements.message;
    }
    if (!isEditable(el)) el = document.getElementById('message');
    if (!isEditable(el)) {
      el = Array.prototype.slice.call(document.querySelectorAll('textarea'))
        .find(t => t.offsetParent !== null && !t.disabled && !t.readOnly) || null;
    }
    if (!isEditable(el)) return { success: false };
    el.focus();
    if (el.isContentEditable) {
      try {
        const sel = getSelection();
        if (sel?.rangeCount) {
          const r = sel.getRangeAt(0); r.deleteContents();
          const tn = document.createTextNode(code); r.insertNode(tn);
          r.setStartAfter(tn); r.collapse(true);
          sel.removeAllRanges(); sel.addRange(r);
        } else el.textContent += code;
      } catch { el.textContent += code; }
    } else {
      const s = el.selectionStart ?? el.value.length, e = el.selectionEnd ?? el.value.length;
      el.value = el.value.slice(0, s) + code + el.value.slice(e);
      el.selectionStart = el.selectionEnd = s + code.length;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return { success: true };
  }

  let lastCaptureAt = 0;
  let lastCaptureUrl = null;
  let lastCaptureKey = null;
  async function handleCaptureTab(sender, msg) {
    const now = Date.now();
    const wid = sender?.tab?.windowId;
    const tabKey = `${wid ?? 'w'}:${sender?.tab?.id ?? 't'}`;
    if (!msg?.force && lastCaptureUrl && tabKey === lastCaptureKey && now - lastCaptureAt < 60) {
      return { ok: true, dataUrl: lastCaptureUrl, cached: true };
    }
    const tabsApi = (typeof browser !== 'undefined' && browser.tabs?.captureVisibleTab)
      ? browser.tabs
      : ((typeof chrome !== 'undefined' && chrome.tabs?.captureVisibleTab) ? chrome.tabs : null);
    if (!tabsApi) return { ok: false, reason: 'capture-unsupported' };
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        try {
          const maybePromise = tabsApi.captureVisibleTab(wid, { format: 'png' }, res => {
            const err = typeof chrome !== 'undefined' && chrome.runtime?.lastError;
            if (err) reject(new Error(err.message));
            else resolve(res || null);
          });
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(resolve, reject);
          }
        } catch (err) {
          reject(err);
        }
      });
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        lastCaptureAt = Date.now();
        lastCaptureUrl = dataUrl;
        lastCaptureKey = tabKey;
        return { ok: true, dataUrl, cached: false };
      }
      return { ok: false, reason: 'empty-capture' };
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  }

  const ffRuntime = (typeof browser !== 'undefined' && browser.runtime) ? browser.runtime : null;
  const tabsApi = (typeof browser !== 'undefined' && browser.tabs)
    ? browser.tabs
    : ((typeof chrome !== 'undefined' && chrome.tabs) ? chrome.tabs : null);
  const commandsApi = (typeof browser !== 'undefined' && browser.commands)
    ? browser.commands
    : ((typeof chrome !== 'undefined' && chrome.commands) ? chrome.commands : null);
  const windowsApi = (typeof browser !== 'undefined' && browser.windows)
    ? browser.windows
    : ((typeof chrome !== 'undefined' && chrome.windows) ? chrome.windows : null);

  async function queryActiveTab() {
    if (!tabsApi?.query) return null;
    try {
      const lastFocused = await new Promise(resolve => {
        try {
          const p = tabsApi.query({ active: true, lastFocusedWindow: true }, tabs => resolve(tabs?.[0] || null));
          if (p && typeof p.then === 'function') p.then(tabs => resolve(tabs?.[0] || null), () => resolve(null));
        } catch { resolve(null); }
      });
      if (lastFocused?.id) return lastFocused;
      const currentWin = await new Promise(resolve => {
        try {
          const p = tabsApi.query({ active: true, currentWindow: true }, tabs => resolve(tabs?.[0] || null));
          if (p && typeof p.then === 'function') p.then(tabs => resolve(tabs?.[0] || null), () => resolve(null));
        } catch { resolve(null); }
      });
      return currentWin?.id ? currentWin : null;
    } catch {
      return null;
    }
  }

  const BRIDGE_ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST']);
  const cookiesApi = (typeof browser !== 'undefined' && browser.cookies)
    ? browser.cookies
    : ((typeof chrome !== 'undefined' && chrome.cookies) ? chrome.cookies : null);

  function isBridgeBlockedHost(hostname) {
    const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!h) return true;
    if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
    if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
      const parts = h.split('.').map(Number);
      if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    }
    return false;
  }

  function getCookieValueExt(urlStr, name) {
    if (!cookiesApi?.get) return Promise.resolve('');
    return new Promise(resolve => {
      try {
        const res = cookiesApi.get({ url: urlStr, name }, cookie => {
          resolve(cookie?.value || '');
        });
        if (res && typeof res.then === 'function') {
          res.then(c => resolve(c?.value || ''), () => resolve(''));
        }
      } catch {
        resolve('');
      }
    });
  }

  function hasLeadingZeroBitsUint8(bytes, diff) {
    let bits = 0;
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if (b === 0) {
        bits += 8;
      } else {
        let mask = 0x80;
        while (mask && !(b & mask)) {
          bits++;
          mask >>= 1;
        }
        break;
      }
      if (bits >= diff) return true;
    }
    return bits >= diff;
  }

  async function solveCfmPowWebCrypto(powTok, cfmChal, ua, difficulty = 16) {
    try {
      let b64 = String(powTok || '').replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      if (bin.length !== 58) return null;
      const nonce = new Uint8Array(16);
      for (let i = 0; i < 16; i++) nonce[i] = bin.charCodeAt(10 + i);
      const enc = new TextEncoder();
      const bindBytes = enc.encode(`${(ua || '').trim()}|${(cfmChal || '').trim()}`);
      const prefix = new Uint8Array(nonce.length + 1 + bindBytes.length + 1);
      prefix.set(nonce, 0);
      prefix[nonce.length] = 0;
      prefix.set(bindBytes, nonce.length + 1);
      prefix[prefix.length - 1] = 0;

      for (let i = 0; i < 600000; i++) {
        const sBytes = enc.encode(String(i));
        const msg = new Uint8Array(prefix.length + sBytes.length);
        msg.set(prefix, 0);
        msg.set(sBytes, prefix.length);
        const digest = await crypto.subtle.digest('SHA-256', msg);
        if (hasLeadingZeroBitsUint8(new Uint8Array(digest), difficulty)) {
          return String(i);
        }
      }
    } catch { }
    return null;
  }

  function decodeBufferWithHeader(buf, contentType) {
    const rawCt = String(contentType || '').toLowerCase();
    const ctMatch = rawCt.match(/charset\s*=\s*["']?([a-z0-9._-]+)/i);
    let charset = ctMatch ? ctMatch[1] : '';
    if (!charset) {
      try {
        const head = new TextDecoder('latin1').decode(buf.slice(0, 2048));
        const metaMatch = head.match(/<meta[^>]+charset\s*=\s*["']?([a-z0-9._-]+)/i);
        if (metaMatch) charset = metaMatch[1];
      } catch { }
    }
    const candidates = [charset, 'utf-8', 'windows-1253', 'iso-8859-7'].filter(Boolean);
    for (const c of candidates) {
      try {
        return new TextDecoder(c).decode(buf);
      } catch { }
    }
    return new TextDecoder().decode(buf);
  }

  function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  async function handleBridgeFetch(msg) {
    try {
      const rawUrl = String(msg?.url || '').trim();
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, status: 400, error: 'Unsupported URL protocol' };
      }
      if (isBridgeBlockedHost(parsed.hostname)) {
        return { ok: false, status: 403, error: 'Blocked private host' };
      }
      const method = BRIDGE_ALLOWED_METHODS.has(String(msg?.method || 'GET').toUpperCase())
        ? String(msg.method || 'GET').toUpperCase()
        : 'GET';

      const fetchOpts = {
        method,
        credentials: 'include',
        redirect: 'follow',
      };
      if (method === 'POST' && typeof msg?.body === 'string') {
        fetchOpts.body = msg.body;
        if (msg.contentType) {
          fetchOpts.headers = { 'Content-Type': String(msg.contentType) };
        }
      }

      let res = await fetch(parsed.href, fetchOpts);
      let finalUrl = res.url || parsed.href;
      let ct = String(res.headers.get('content-type') || '');
      let mime = ct.split(';')[0].trim().toLowerCase();
      let buf = await res.arrayBuffer();

      const isHtmlLike = mime === 'text/html' || mime === 'application/xhtml+xml' || !mime;
      if (isHtmlLike && finalUrl.includes('mathematica.gr')) {
        const previewText = decodeBufferWithHeader(buf, ct);
        if (previewText.includes('Just a moment…') && previewText.includes('var powTok =')) {
          const tokenMatch = previewText.match(/var token\s*=\s*"([^"]+)"/);
          const powTokMatch = previewText.match(/var powTok\s*=\s*"([^"]+)"/);
          const nextMatch = previewText.match(/var next\s*=\s*"([^"]+)"/);
          const diffMatch = previewText.match(/var difficulty\s*=\s*(\d+)/);
          if (tokenMatch && powTokMatch) {
            const cfmChal = await getCookieValueExt(finalUrl, 'cfm_chal');
            const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '') : '';
            const diff = diffMatch ? parseInt(diffMatch[1], 10) : 16;
            const sol = await solveCfmPowWebCrypto(powTokMatch[1], cfmChal, ua, diff);
            if (sol) {
              const targetObj = new URL(finalUrl);
              const nextPath = nextMatch ? nextMatch[1] : (targetObj.pathname + targetObj.search);
              const verifyUrl = new URL('/__cfm_verify?next=' + encodeURIComponent(nextPath), targetObj.origin);
              const verifyRes = await fetch(verifyUrl.href, {
                method: 'POST',
                credentials: 'include',
                headers: {
                  'X-CFM-Token': tokenMatch[1],
                  'X-CFM-Pow': powTokMatch[1],
                  'X-CFM-Sol': sol,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ v: 1, mv: 10, ptr: 5, tch: 0, key: 2 }),
                redirect: 'follow',
              });
              if (verifyRes.headers.get('X-CFM-Confirm')) {
                return { ok: true, status: 200, finalUrl, contentType: ct, challengeConfirmRequired: true };
              }
              res = await fetch(new URL(nextPath, targetObj.origin).href, fetchOpts);
              finalUrl = res.url || finalUrl;
              ct = String(res.headers.get('content-type') || '');
              mime = ct.split(';')[0].trim().toLowerCase();
              buf = await res.arrayBuffer();
            }
          }
        }
      }

      const isText = /^(?:text\/|application\/(?:xhtml\+xml|json|javascript|xml|x-javascript)|image\/svg\+xml)/i.test(mime);
      if (isText) {
        const bodyText = decodeBufferWithHeader(buf, ct);
        if (finalUrl.includes('mathematica.gr') && bodyText.includes('Just a moment…') && bodyText.includes('var powTok =')) {
          return { ok: true, status: res.status, finalUrl, contentType: ct, challengeConfirmRequired: true };
        }
        return {
          ok: true,
          status: res.status,
          finalUrl,
          contentType: ct || 'text/html; charset=utf-8',
          isBinary: false,
          bodyText,
        };
      }

      return {
        ok: true,
        status: res.status,
        finalUrl,
        contentType: ct || 'application/octet-stream',
        isBinary: true,
        dataUrl: `data:${mime || 'application/octet-stream'};base64,${arrayBufferToBase64(buf)}`,
      };
    } catch (err) {
      return { ok: false, status: 502, error: String(err?.message || err || 'Bridge fetch error') };
    }
  }

  if (ffRuntime) {
    ffRuntime.onMessage.addListener((msg, sender) => {
      if (msg?.type === 'mg-bridge-fetch') {
        return handleBridgeFetch(msg);
      }
      if (msg?.type === 'mathglass-music-storage-get') {
        return extStorageGet(msg.keys).then(data => ({ ok: true, data }));
      }
      if (msg?.type === 'mathglass-music-storage-set') {
        return extStorageSet(msg.data).then(ok => ({ ok }));
      }
      if (msg?.action === MSG.INSERT) return ffInsertIntoPage(msg.code);
      if (msg?.action === MSG.TRACKER) return ffInjectTracker();
      if (msg?.action === MSG.CAPTURE_TAB) return handleCaptureTab(sender, msg);
      if (msg?.action === MSG.TOGGLE_EDITOR) {
        const senderTab = sender?.tab?.id
          ? Promise.resolve((!sender.tab.url && !sender.tab.pendingUrl && sender.url) ? { ...sender.tab, url: sender.url } : sender.tab)
          : queryActiveTab();
        return senderTab.then(tab => {
          if (!sender?.tab?.id && sidebarApi) {
            toggleSidebar();
            return true;
          }
          if (tab) return handleToggle(tab);
        });
      }
    });
  }

  async function ffInsertIntoPage(code) {
    try {
      const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id || !/^https?:/.test(tab.url || '')) return { success: false, reason: 'no-eligible-tab' };
      const results = await browser.scripting.executeScript({
        target: { tabId: tab.id }, func: __insertIntoPageFn, args: [code],
      });
      return { success: !!(results?.[0]?.result?.success) };
    } catch (err) {
      return { success: false, reason: String(err?.message || err) };
    }
  }

  async function ffInjectTracker() {
    try {
      const tabs = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id || isProtectedPage(tab.url)) return { ok: false, reason: 'no-eligible-tab' };
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: [CONTENT_TRACKER] });
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e?.message || e) }; }
  }

  const runtimeApi = ffRuntime || ((typeof chrome !== 'undefined' && chrome.runtime) ? chrome.runtime : null);
  const offscreenApi = (typeof chrome !== 'undefined' && chrome.offscreen) ? chrome.offscreen : null;

  /** @type {Set<chrome.runtime.Port>} */
  const musicClientPorts = new Set();
  /** @type {chrome.runtime.Port | null} */
  let musicHostPort = null;
  let lastMusicStateSnapshot = null;
  let lastMusicProgressSnapshot = null;
  /** @type {Array<object>} */
  const pendingMusicHostCmds = [];
  let creatingOffscreenPromise = null;
  let closingOffscreenPromise = null;
  let musicAllClosedTimer = null;
  let offscreenCloseTimer = null;

  function broadcastToMusicClients(payload) {
    if (!payload) return;
    if (payload.type === 'music-state') {
      lastMusicStateSnapshot = payload;
      if (payload.state) {
        lastMusicProgressSnapshot = {
          type: 'music-progress',
          currentTime: Number(payload.state.currentTime) || 0,
          duration: Number(payload.state.duration) || 0,
        };
      }
    } else if (payload.type === 'music-progress') {
      lastMusicProgressSnapshot = payload;
    }
    for (const port of Array.from(musicClientPorts)) {
      try {
        port.postMessage(payload);
      } catch {
        musicClientPorts.delete(port);
      }
    }
  }

  function flushPendingMusicHostCmds() {
    if (!musicHostPort || pendingMusicHostCmds.length === 0) return;
    const cmds = pendingMusicHostCmds.splice(0, pendingMusicHostCmds.length);
    for (const cmd of cmds) {
      try { musicHostPort.postMessage(cmd); } catch { }
    }
  }

  async function ensureOffscreenMusicDoc() {
    if (!offscreenApi || !runtimeApi) return false;
    if (closingOffscreenPromise) {
      try { await closingOffscreenPromise; } catch { }
    }
    if (musicHostPort) return true;
    if (creatingOffscreenPromise) return creatingOffscreenPromise;
    creatingOffscreenPromise = (async () => {
      try {
        if (closingOffscreenPromise) {
          try { await closingOffscreenPromise; } catch { }
        }
        if (typeof runtimeApi.getContexts === 'function') {
          const contexts = await runtimeApi.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
          if (Array.isArray(contexts) && contexts.length > 0) {
            try { runtimeApi.sendMessage?.({ target: 'offscreen-music', action: 'reconnect-host' })?.catch?.(() => { }); } catch { }
            return true;
          }
        }
      } catch { }
      try {
        await offscreenApi.createDocument({
          url: 'offscreen.html',
          reasons: ['AUDIO_PLAYBACK'],
          justification: 'Single synchronized ambient music playback across MathGlass panels.',
        });
        return true;
      } catch (err) {
        const msg = String(err?.message || err || '');
        if (/single offscreen|already exists/i.test(msg)) {
          try { runtimeApi.sendMessage?.({ target: 'offscreen-music', action: 'reconnect-host' })?.catch?.(() => { }); } catch { }
          return true;
        }
        return false;
      } finally {
        creatingOffscreenPromise = null;
      }
    })();
    return creatingOffscreenPromise;
  }

  // Firefox background page fallback (chrome.offscreen unavailable, Audio DOM available in background page)
  const localBgMusicHost = (() => {
    if (offscreenApi || typeof Audio === 'undefined') return null;

    const MUSIC_KEYS = {
      enabled: 'latex_ambient_music_enabled',
      position: 'latex_ambient_music_position',
      duration: 'latex_ambient_music_duration',
      durationTrack: 'latex_ambient_music_duration_track',
      track: 'latex_ambient_music_track',
      volume: 'latex_ambient_music_volume',
      muted: 'latex_ambient_music_muted',
      shuffle: 'latex_ambient_music_shuffle',
      loopOne: 'latex_ambient_music_loop_one',
      customOnly: 'latex_ambient_music_custom_only',
    };
    const BUILTIN_TRACKS = [
      { id: 'ambient-ambient-music', title: 'Ambient - Ambient Music', artist: 'leberch', src: 'assets/music/leberch-ambient-music.mp3', isCustom: false },
      { id: 'ambient-space-background', title: 'Ambient Space Background', artist: 'Universfield', src: 'assets/music/universfield-ambient-space-background.mp3', isCustom: false },
      { id: 'space-ambient', title: 'Space Ambient', artist: 'leberch', src: 'assets/music/leberch-space-ambient.mp3', isCustom: false },
    ];
    const storageLocal = (typeof browser !== 'undefined' && browser.storage?.local) ? browser.storage.local
      : ((typeof chrome !== 'undefined' && chrome.storage?.local) ? chrome.storage.local : null);

    const state = {
      enabled: false,
      trackIndex: 0,
      activeTrackId: BUILTIN_TRACKS[0].id,
      volume: 0.3,
      muted: false,
      shuffle: false,
      loopOne: false,
      customOnly: false,
      isPlaying: false,
      awaitingGesture: false,
      currentTime: 0,
      duration: 0,
      errorCount: 0,
    };
    let customTracks = [];
    const customUrls = new Map();
    const trackDurationCache = new Map();
    let lastSavedDurSig = '';
    let seekRetryCount = 0;
    let audioEl = null;
    let loadedTrackId = null;
    let pendingSeekTime = 0;
    let lastPosSavedAt = 0;
    let persistPlayback = false;
    let lastProgressAt = 0;
    let initialized = false;
    let initPromise = null;
    let pendingPlayPromise = null;
    let abortRetryTimer = null;
    let abortRetryCount = 0;
    const clearAbortRetry = () => {
      if (abortRetryTimer) {
        clearTimeout(abortRetryTimer);
        abortRetryTimer = null;
      }
    };

    const clampNum = (v, min, max) => Math.max(min, Math.min(max, v));
    const normVol = v => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(clampNum(n, 0, 1) * 100) / 100 : 0.3;
    };
    const getVisible = () => (state.customOnly && customTracks.length > 0) ? customTracks : [...BUILTIN_TRACKS, ...customTracks];
    const normIdx = (idx, len) => {
      const n = Math.floor(Number(idx));
      return (!Number.isFinite(n) || n < 0 || n >= len) ? 0 : n;
    };
    const resolveSavedIdx = val => {
      const tracks = getVisible();
      if (typeof val === 'string' && val.trim()) {
        const byId = tracks.findIndex(t => t.id === val.trim());
        if (byId >= 0) return byId;
      }
      const n = Number(val);
      return Number.isFinite(n) ? normIdx(n, tracks.length) : 0;
    };
    const stGet = keys => {
      if (!storageLocal) return Promise.resolve({});
      return new Promise(resolve => {
        try {
          const p = storageLocal.get(keys, r => resolve(r && typeof r === 'object' ? r : {}));
          if (p && typeof p.then === 'function') p.then(r => resolve(r && typeof r === 'object' ? r : {}), () => resolve({}));
        } catch { resolve({}); }
      });
    };
    const stSet = obj => {
      if (!storageLocal) return;
      try {
        const p = storageLocal.set(obj);
        if (p && typeof p.catch === 'function') p.catch(() => { });
      } catch { }
    };
    const idbTx = (mode, worker) => {
      if (typeof indexedDB === 'undefined') return Promise.resolve(null);
      return new Promise(resolve => {
        try {
          const req = indexedDB.open('mathglass_media_v1', 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('custom_tracks')) db.createObjectStore('custom_tracks', { keyPath: 'id' });
            if (!db.objectStoreNames.contains('wallpapers')) db.createObjectStore('wallpapers', { keyPath: 'id' });
          };
          req.onsuccess = () => {
            try {
              const tx = req.result.transaction('custom_tracks', mode);
              const store = tx.objectStore('custom_tracks');
              let out;
              const r2 = worker(store);
              if (r2 && typeof r2 === 'object' && 'onsuccess' in r2) {
                r2.onsuccess = () => { out = r2.result; };
                r2.onerror = () => resolve(null);
              }
              tx.oncomplete = () => resolve(out === undefined ? true : out);
              tx.onerror = () => resolve(null);
            } catch { resolve(null); }
          };
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
    };
    const emitState = () => {
      const tracks = getVisible();
      state.trackIndex = normIdx(state.trackIndex, tracks.length);
      const active = tracks[state.trackIndex] || BUILTIN_TRACKS[0];
      state.activeTrackId = active.id;
      if (typeof navigator !== 'undefined' && navigator.mediaSession) {
        try {
          if (typeof MediaMetadata !== 'undefined') {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: active.title,
              artist: active.artist,
              album: active.isCustom ? 'MathGlass Custom Playlist' : 'MathGlass Ambient Playlist',
            });
          }
          navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
        } catch { }
      }
      broadcastToMusicClients({
        type: 'music-state',
        state: { ...state },
        customTracks: customTracks.map(t => ({
          id: t.id, title: t.title, artist: t.artist, mimeType: t.mimeType || 'audio/mpeg', createdAt: t.createdAt || 0, isCustom: true, storedOnServer: false,
        })),
      });
    };
    const emitProgress = (force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < 250) return;
      lastProgressAt = now;
      broadcastToMusicClients({ type: 'music-progress', currentTime: state.currentTime || 0, duration: state.duration || 0 });
    };
    const resolveSeekTarget = (a, rawTarget) => {
      const raw = Number(rawTarget);
      if (!Number.isFinite(raw) || raw <= 0) return 0;
      const dur = (a && Number.isFinite(a.duration)) ? a.duration : 0;
      return dur > 0 ? clampNum(raw, 0, Math.max(0, dur - 0.25)) : raw;
    };
    const persistDur = (trackId, dur) => {
      const id = typeof trackId === 'string' ? trackId.trim() : '';
      const d = Number(dur);
      if (!id || !Number.isFinite(d) || d <= 0) return;
      trackDurationCache.set(id, d);
      const rounded = Math.round(d * 100) / 100;
      const sig = `${id}:${rounded}`;
      if (sig === lastSavedDurSig) return;
      lastSavedDurSig = sig;
      stSet({ [MUSIC_KEYS.durationTrack]: id, [MUSIC_KEYS.duration]: rounded });
    };
    const isTimeSeekable = (a, target) => {
      if (!a) return false;
      const seekable = a.seekable;
      if (!seekable || typeof seekable.length !== 'number') return true;
      if (seekable.length === 0) return false;
      for (let i = 0; i < seekable.length; i++) {
        try {
          if (target >= seekable.start(i) - 0.5 && target <= seekable.end(i) + 0.5) return true;
        } catch { }
      }
      return false;
    };
    const applyPendingSeek = (a, { allowClear = false, forceSet = false } = {}) => {
      if (!a || !(pendingSeekTime > 0)) return false;
      const dur = Number.isFinite(a.duration) ? a.duration : 0;
      const target = resolveSeekTarget(a, pendingSeekTime);
      if (dur > 0) pendingSeekTime = target;
      if (target <= 0) {
        pendingSeekTime = 0;
        seekRetryCount = 0;
        state.currentTime = 0;
        try { a.currentTime = 0; } catch { }
        return true;
      }
      const cur = Number.isFinite(a.currentTime) ? a.currentTime : 0;
      const activelyPlaying = Boolean(state.isPlaying && !a.paused);
      if (allowClear && activelyPlaying && a.readyState >= 2 && !a.seeking && Math.abs(cur - target) <= 1.0) {
        pendingSeekTime = 0;
        seekRetryCount = 0;
        state.currentTime = cur;
        return true;
      }
      state.currentTime = target;
      if ((forceSet || a.readyState >= 1) && !a.seeking && Math.abs(cur - target) > 0.6 && isTimeSeekable(a, target)) {
        try { a.currentTime = target; } catch { }
      }
      return false;
    };
    const readCurPos = () => {
      if (pendingSeekTime > 0) return pendingSeekTime;
      const audioPos = (audioEl && Number.isFinite(audioEl.currentTime)) ? audioEl.currentTime : 0;
      const statePos = Number.isFinite(state.currentTime) ? state.currentTime : 0;
      const best = audioPos > 0 ? audioPos : statePos;
      return Number.isFinite(best) && best > 0 ? best : 0;
    };
    const ensureAudio = () => {
      if (audioEl) return audioEl;
      const a = new Audio();
      a.preload = 'metadata';
      a.volume = state.volume;
      a.muted = state.muted;
      a.addEventListener('playing', () => {
        state.isPlaying = true;
        state.awaitingGesture = false;
        state.errorCount = 0;
        if (pendingSeekTime > 0) applyPendingSeek(a, { allowClear: true, forceSet: true });
        if (persistPlayback) {
          const pos = readCurPos();
          const tracks = getVisible();
          const safeIdx = normIdx(state.trackIndex, tracks.length);
          const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
          stSet({
            [MUSIC_KEYS.enabled]: true,
            [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
            [MUSIC_KEYS.position]: Number.isFinite(pos) ? pos : 0,
          });
        }
        emitState();
      });
      a.addEventListener('pause', () => {
        state.isPlaying = false;
        const pos = readCurPos();
        if (persistPlayback && pos > 0) {
          pendingSeekTime = pos;
          state.currentTime = pos;
          const tracks = getVisible();
          const safeIdx = normIdx(state.trackIndex, tracks.length);
          const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
          stSet({
            [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
            [MUSIC_KEYS.position]: pos,
          });
        }
        emitState();
      });
      const handleSeekEvent = allowClear => {
        const dur = Number.isFinite(a.duration) ? a.duration : 0;
        if (dur > 0) {
          state.duration = dur;
          persistDur(state.activeTrackId, dur);
        } else if (!state.duration) {
          state.duration = trackDurationCache.get(state.activeTrackId) || 0;
        }
        if (pendingSeekTime > 0) {
          const activePlaying = Boolean(state.isPlaying && !a.paused);
          applyPendingSeek(a, { allowClear: Boolean(allowClear && activePlaying), forceSet: true });
        }
        emitProgress(true);
      };
      a.addEventListener('loadedmetadata', () => handleSeekEvent(false));
      a.addEventListener('durationchange', () => handleSeekEvent(false));
      a.addEventListener('progress', () => handleSeekEvent(false));
      a.addEventListener('loadeddata', () => handleSeekEvent(true));
      a.addEventListener('canplay', () => handleSeekEvent(true));
      a.addEventListener('canplaythrough', () => handleSeekEvent(true));
      a.addEventListener('seeked', () => {
        if (pendingSeekTime > 0) {
          const target = resolveSeekTarget(a, pendingSeekTime);
          const cur = Number.isFinite(a.currentTime) ? a.currentTime : 0;
          const activePlaying = Boolean(state.isPlaying && !a.paused);
          if (Math.abs(cur - target) <= 1.0) {
            if (activePlaying && a.readyState >= 2) {
              pendingSeekTime = 0;
              seekRetryCount = 0;
              state.currentTime = cur;
            } else {
              pendingSeekTime = target;
              state.currentTime = target;
            }
          } else if (a.readyState >= 2 && isTimeSeekable(a, target) && seekRetryCount < 3) {
            seekRetryCount += 1;
            state.currentTime = target;
            try { a.currentTime = target; } catch { }
          } else {
            state.currentTime = target;
          }
          emitProgress(true);
        }
      });
      a.addEventListener('timeupdate', () => {
        if (pendingSeekTime > 0) {
          const activePlaying = Boolean(state.isPlaying && !a.paused);
          applyPendingSeek(a, { allowClear: activePlaying, forceSet: true });
          if (pendingSeekTime > 0) {
            emitProgress(false);
            return;
          }
        }
        if (!state.isPlaying || a.paused) return;
        const cur = Number.isFinite(a.currentTime) ? a.currentTime : 0;
        state.currentTime = cur;
        if (persistPlayback) {
          const now = Date.now();
          if (now - lastPosSavedAt >= 500) {
            lastPosSavedAt = now;
            const tracks = getVisible();
            const safeIdx = normIdx(state.trackIndex, tracks.length);
            const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
            stSet({
              [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
              [MUSIC_KEYS.position]: cur,
            });
            if (state.duration > 0) persistDur(curTrack.id, state.duration);
          }
        }
        emitProgress(false);
      });
      a.addEventListener('ended', () => {
        pendingSeekTime = 0;
        seekRetryCount = 0;
        state.currentTime = 0;
        stSet({ [MUSIC_KEYS.position]: 0 });
        if (!state.enabled) return;
        if (state.loopOne) { a.currentTime = 0; void attemptPlay(); return; }
        const tracks = getVisible();
        const nextIdx = (tracks.length <= 1) ? 0 : (!state.shuffle ? (state.trackIndex + 1) % tracks.length : Math.floor(Math.random() * tracks.length));
        selectTrack(nextIdx, { autoplay: true, persistChoice: true });
      });
      a.addEventListener('error', () => {
        state.isPlaying = false;
        state.errorCount += 1;
        const tracks = getVisible();
        if (state.enabled && tracks.length > 1 && state.errorCount < tracks.length) {
          selectTrack((state.trackIndex + 1) % tracks.length, { autoplay: true, persistChoice: true });
        } else emitState();
      });
      audioEl = a;
      return a;
    };
    const resolveSrc = track => {
      if (track.isCustom) {
        if (customUrls.has(track.id)) return customUrls.get(track.id);
        if (track.blob && typeof URL !== 'undefined') {
          const u = URL.createObjectURL(track.blob);
          customUrls.set(track.id, u);
          return u;
        }
        return '';
      }
      return runtimeApi?.getURL ? runtimeApi.getURL(track.src) : track.src;
    };
    const loadIdx = (idx, resumeSec = 0) => {
      const tracks = getVisible();
      const safeIdx = normIdx(idx, tracks.length);
      state.trackIndex = safeIdx;
      const track = tracks[safeIdx] || BUILTIN_TRACKS[0];
      state.activeTrackId = track.id;
      const cachedDur = trackDurationCache.get(track.id) || 0;
      const a = ensureAudio();
      const seekTarget = (Number.isFinite(resumeSec) && resumeSec > 0) ? resumeSec : 0;
      if (a && loadedTrackId !== track.id) {
        loadedTrackId = track.id;
        seekRetryCount = 0;
        pendingSeekTime = seekTarget;
        state.currentTime = seekTarget;
        state.duration = cachedDur;
        a.preload = seekTarget > 0 ? 'auto' : 'metadata';
        a.src = resolveSrc(track);
        a.load();
      } else if (a && seekTarget > 0) {
        a.preload = 'auto';
        seekRetryCount = 0;
        pendingSeekTime = seekTarget;
        state.currentTime = seekTarget;
        if (a.readyState >= 1) applyPendingSeek(a, { allowClear: Boolean(state.isPlaying && !a.paused) });
      } else if (cachedDur > 0 && !state.duration) {
        state.duration = cachedDur;
      }
    };
    const attemptPlay = () => {
      if (pendingPlayPromise) return pendingPlayPromise;
      clearAbortRetry();
      const resumePos = pendingSeekTime > 0
        ? pendingSeekTime
        : ((state.currentTime > 0.6 && (!audioEl || Math.abs((Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0) - state.currentTime) > 1.0)) ? state.currentTime : 0);
      loadIdx(state.trackIndex, resumePos);
      const a = ensureAudio();
      if (!a) return Promise.resolve(false);
      if (pendingSeekTime > 0) {
        a.preload = 'auto';
        if (a.readyState >= 1) applyPendingSeek(a, { allowClear: false });
      }
      a.volume = state.volume;
      a.muted = state.muted;
      try {
        const p = a.play();
        if (p && typeof p.then === 'function') {
          pendingPlayPromise = p.then(() => {
            pendingPlayPromise = null;
            abortRetryCount = 0;
            if (!state.enabled || musicClientPorts.size <= 0) {
              try { a.pause(); } catch { }
              state.isPlaying = false;
              emitState();
              return false;
            }
            if (pendingSeekTime > 0) applyPendingSeek(a, { allowClear: true });
            state.awaitingGesture = false;
            state.isPlaying = true;
            emitState();
            return true;
          }).catch(err => {
            pendingPlayPromise = null;
            state.isPlaying = false;
            if (err && err.name === 'AbortError' && state.enabled && musicClientPorts.size > 0 && abortRetryCount < 4) {
              abortRetryCount += 1;
              clearAbortRetry();
              abortRetryTimer = setTimeout(() => {
                abortRetryTimer = null;
                if (state.enabled && !state.isPlaying && musicClientPorts.size > 0) void attemptPlay();
              }, 80);
              emitState();
              return false;
            }
            if (state.enabled) state.awaitingGesture = true;
            emitState();
            return false;
          });
          return pendingPlayPromise;
        }
        abortRetryCount = 0;
        state.isPlaying = !a.paused;
        emitState();
        return Promise.resolve(state.isPlaying);
      } catch {
        pendingPlayPromise = null;
        state.isPlaying = false;
        if (state.enabled) state.awaitingGesture = true;
        emitState();
        return Promise.resolve(false);
      }
    };
    const pauseNow = () => {
      clearAbortRetry();
      abortRetryCount = 0;
      state.enabled = false;
      persistPlayback = false;
      state.awaitingGesture = false;
      state.isPlaying = false;
      try { audioEl?.pause(); } catch { }
      emitState();
    };
    const pauseForNoClients = () => {
      clearAbortRetry();
      abortRetryCount = 0;
      const wasPlaying = Boolean(state.enabled && (state.isPlaying || (audioEl && !audioEl.paused) || state.awaitingGesture || pendingPlayPromise));
      const savedPos = readCurPos();
      const shouldResume = wasPlaying && persistPlayback;
      const tracks = getVisible();
      const safeIdx = normIdx(state.trackIndex, tracks.length);
      const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
      state.enabled = shouldResume;
      state.awaitingGesture = false;
      state.isPlaying = false;
      seekRetryCount = 0;
      if (savedPos > 0) { pendingSeekTime = savedPos; state.currentTime = savedPos; }
      stSet({
        [MUSIC_KEYS.enabled]: shouldResume,
        [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
        ...(savedPos > 0 ? { [MUSIC_KEYS.position]: savedPos } : {}),
      });
      if (state.duration > 0) persistDur(curTrack.id, state.duration);
      try { audioEl?.pause(); } catch { }
      emitState();
    };
    const selectTrack = (idx, { autoplay = state.enabled, persistChoice = true, forceReload = false } = {}) => {
      const tracks = getVisible();
      const safeIdx = normIdx(idx, tracks.length);
      const track = tracks[safeIdx] || BUILTIN_TRACKS[0];
      pendingSeekTime = 0;
      seekRetryCount = 0;
      if (forceReload) loadedTrackId = null;
      loadIdx(safeIdx, 0);
      if (persistChoice) stSet({ [MUSIC_KEYS.track]: track.isCustom ? track.id : safeIdx, [MUSIC_KEYS.position]: 0 });
      if (autoplay && musicClientPorts.size > 0) {
        state.enabled = true;
        if (persistChoice) { persistPlayback = true; stSet({ [MUSIC_KEYS.enabled]: true }); }
        void attemptPlay();
      } else emitState();
    };
    const ensureInit = async () => {
      if (initialized) return;
      if (initPromise) return initPromise;
      initPromise = (async () => {
        const [r, savedCustom] = await Promise.all([
          stGet(Object.values(MUSIC_KEYS)),
          idbTx('readonly', s => s.getAll()).then(res => Array.isArray(res) ? res.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)) : []),
        ]);
        customTracks = savedCustom.filter(i => i?.id).map(i => ({ ...i, isCustom: true, storedOnServer: false }));
        const shouldResume = r[MUSIC_KEYS.enabled] === true;
        state.enabled = shouldResume;
        persistPlayback = shouldResume;
        const rawPos = Number(r[MUSIC_KEYS.position]);
        const savedPos = (Number.isFinite(rawPos) && rawPos > 0) ? rawPos : 0;
        const savedDur = Number(r[MUSIC_KEYS.duration]);
        const savedDurTrack = typeof r[MUSIC_KEYS.durationTrack] === 'string' ? r[MUSIC_KEYS.durationTrack].trim() : '';
        if (savedDurTrack && Number.isFinite(savedDur) && savedDur > 0) trackDurationCache.set(savedDurTrack, savedDur);
        if (r[MUSIC_KEYS.volume] !== undefined) state.volume = normVol(r[MUSIC_KEYS.volume]);
        if (r[MUSIC_KEYS.muted] !== undefined) state.muted = Boolean(r[MUSIC_KEYS.muted]);
        if (r[MUSIC_KEYS.shuffle] !== undefined) state.shuffle = Boolean(r[MUSIC_KEYS.shuffle]);
        if (r[MUSIC_KEYS.loopOne] !== undefined) state.loopOne = Boolean(r[MUSIC_KEYS.loopOne]);
        state.customOnly = Boolean(r[MUSIC_KEYS.customOnly]) && customTracks.length > 0;
        state.trackIndex = resolveSavedIdx(r[MUSIC_KEYS.track] ?? 0);
        loadIdx(state.trackIndex, savedPos);
        initialized = true;
        emitState();
        emitProgress(true);
      })();
      return initPromise;
    };
    return {
      async handleCmd(msg) {
        await ensureInit();
        switch (msg.cmd) {
          case 'client-hello':
            if (state.enabled && !state.isPlaying) void attemptPlay();
            else { emitState(); emitProgress(true); }
            break;
          case 'client-count':
            if ((msg.clientCount || 0) <= 0) pauseForNoClients();
            break;
          case 'persist-enabled':
            if (state.enabled) {
              persistPlayback = true;
              const pos = readCurPos();
              stSet({ [MUSIC_KEYS.enabled]: true, [MUSIC_KEYS.position]: Number.isFinite(pos) ? pos : 0 });
              if (!state.isPlaying && musicClientPorts.size > 0) void attemptPlay();
            }
            break;
          case 'play-pause':
            if (state.enabled && (state.isPlaying || state.awaitingGesture)) {
              if (state.awaitingGesture) { persistPlayback = true; stSet({ [MUSIC_KEYS.enabled]: true }); void attemptPlay(); }
              else {
                const pos = readCurPos();
                const tracks = getVisible();
                const safeIdx = normIdx(state.trackIndex, tracks.length);
                const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
                pendingSeekTime = pos; state.currentTime = pos;
                state.enabled = false; persistPlayback = false;
                stSet({
                  [MUSIC_KEYS.enabled]: false,
                  [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
                  [MUSIC_KEYS.position]: pos,
                });
                pauseNow();
              }
            } else {
              state.enabled = true; persistPlayback = true; stSet({ [MUSIC_KEYS.enabled]: true });
              if (musicClientPorts.size > 0) void attemptPlay();
            }
            break;
          case 'set-enabled':
            state.enabled = Boolean(msg.enabled);
            if (msg.persist !== false) {
              persistPlayback = state.enabled;
              const pos = readCurPos();
              const tracks = getVisible();
              const safeIdx = normIdx(state.trackIndex, tracks.length);
              const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
              if (!state.enabled) { pendingSeekTime = pos; state.currentTime = pos; }
              stSet({
                [MUSIC_KEYS.enabled]: state.enabled,
                [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx,
                [MUSIC_KEYS.position]: pos,
              });
            } else if (!state.enabled) persistPlayback = false;
            if (state.enabled && musicClientPorts.size > 0) void attemptPlay();
            else if (!state.enabled) pauseNow();
            else emitState();
            break;
          case 'select':
            selectTrack(msg.index, { autoplay: msg.autoplay !== undefined ? Boolean(msg.autoplay) : state.enabled, persistChoice: msg.persist !== false, forceReload: Boolean(msg.forceReload) });
            break;
          case 'next': {
            const tracks = getVisible();
            const nextIdx = tracks.length <= 1 ? 0 : (!state.shuffle ? (state.trackIndex + 1) % tracks.length : Math.floor(Math.random() * tracks.length));
            selectTrack(nextIdx, { autoplay: true, persistChoice: true });
            break;
          }
          case 'prev': {
            const curPos = readCurPos();
            if (audioEl && curPos > 4) {
              pendingSeekTime = 0;
              try { audioEl.currentTime = 0; } catch { }
              state.currentTime = 0;
              stSet({ [MUSIC_KEYS.position]: 0 });
              emitProgress(true);
              break;
            }
            selectTrack((state.trackIndex - 1 + getVisible().length) % Math.max(1, getVisible().length), { autoplay: true, persistChoice: true });
            break;
          }
          case 'seek':
            if (Number.isFinite(msg.time)) {
              const t = clampNum(Number(msg.time), 0, state.duration || Number(msg.time));
              state.currentTime = t;
              seekRetryCount = 0;
              pendingSeekTime = t <= 0 ? 0 : t;
              if (audioEl) {
                if (t <= 0) {
                  try { audioEl.currentTime = 0; } catch { }
                } else {
                  audioEl.preload = 'auto';
                  if (audioEl.readyState >= 1) applyPendingSeek(audioEl, { allowClear: Boolean(state.isPlaying && !audioEl.paused), forceSet: true });
                }
              }
              const tracks = getVisible();
              const safeIdx = normIdx(state.trackIndex, tracks.length);
              const curTrack = tracks[safeIdx] || BUILTIN_TRACKS[0];
              stSet({ [MUSIC_KEYS.track]: curTrack.isCustom ? curTrack.id : safeIdx, [MUSIC_KEYS.position]: t });
              if (state.duration > 0) persistDur(curTrack.id, state.duration);
              emitProgress(true);
            }
            break;
          case 'set-volume':
            state.volume = normVol(msg.volume);
            if (state.volume > 0 && state.muted) state.muted = false;
            if (audioEl) { audioEl.volume = state.volume; audioEl.muted = state.muted; }
            if (msg.persist !== false) stSet({ [MUSIC_KEYS.volume]: state.volume, [MUSIC_KEYS.muted]: state.muted });
            emitState();
            break;
          case 'toggle-mute':
            state.muted = !state.muted;
            if (!state.muted && state.volume === 0) state.volume = 0.3;
            if (audioEl) { audioEl.volume = state.volume; audioEl.muted = state.muted; }
            stSet({ [MUSIC_KEYS.muted]: state.muted, [MUSIC_KEYS.volume]: state.volume });
            emitState();
            break;
          case 'toggle-shuffle':
            state.shuffle = !state.shuffle;
            stSet({ [MUSIC_KEYS.shuffle]: state.shuffle });
            emitState();
            break;
          case 'toggle-loop-one':
            state.loopOne = !state.loopOne;
            stSet({ [MUSIC_KEYS.loopOne]: state.loopOne });
            emitState();
            break;
          case 'set-custom-only': {
            state.customOnly = Boolean(msg.customOnly) && customTracks.length > 0;
            if (msg.persist !== false) stSet({ [MUSIC_KEYS.customOnly]: state.customOnly });
            const keptIdx = getVisible().findIndex(t => t.id === state.activeTrackId);
            if (keptIdx >= 0) { state.trackIndex = keptIdx; emitState(); }
            else selectTrack(0, { autoplay: state.enabled && state.isPlaying, persistChoice: true });
            break;
          }
          case 'import-custom': {
            const items = Array.isArray(msg.files) ? msg.files : [];
            const added = [];
            for (const item of items) {
              if (!item?.dataBase64) continue;
              try {
                let b64 = String(item.dataBase64);
                const ci = b64.indexOf(',');
                if (b64.startsWith('data:') && ci >= 0) b64 = b64.slice(ci + 1);
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                const blob = new Blob([bytes], { type: item.mimeType || 'audio/mpeg' });
                const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                const rec = { id, title: String(item.title || 'Ήχος χρήστη'), artist: String(item.artist || 'Τοπικό αρχείο'), mimeType: item.mimeType || 'audio/mpeg', blob, createdAt: Date.now() + added.length };
                const ok = await idbTx('readwrite', s => s.put(rec));
                if (ok) { const t = { ...rec, isCustom: true, storedOnServer: false }; customTracks.push(t); added.push(t); }
              } catch { }
            }
            if (added.length > 0) {
              const firstIdx = getVisible().findIndex(t => t.id === added[0].id);
              if (firstIdx >= 0) selectTrack(firstIdx, { autoplay: true, persistChoice: true, forceReload: true });
              else emitState();
              broadcastToMusicClients({ type: 'music-import-result', ok: true, count: added.length, firstTitle: added[0].title, requestId: msg.requestId || null });
            } else {
              broadcastToMusicClients({ type: 'music-import-result', ok: false, error: 'Αποτυχία αποθήκευσης στον τοπικό χώρο.', requestId: msg.requestId || null });
            }
            break;
          }
          case 'delete-custom': {
            const idx = customTracks.findIndex(t => t.id === msg.id);
            if (idx >= 0) {
              const wasActive = state.activeTrackId === msg.id;
              await idbTx('readwrite', s => s.delete(msg.id));
              const u = customUrls.get(msg.id);
              if (u) { try { URL.revokeObjectURL(u); } catch { } customUrls.delete(msg.id); }
              customTracks.splice(idx, 1);
              if (customTracks.length === 0 && state.customOnly) { state.customOnly = false; stSet({ [MUSIC_KEYS.customOnly]: false }); }
              if (wasActive) selectTrack(0, { autoplay: state.enabled && state.isPlaying, persistChoice: true, forceReload: true });
              else emitState();
            }
            break;
          }
          case 'reset-defaults':
            persistPlayback = false; pendingSeekTime = 0; seekRetryCount = 0; state.currentTime = 0; state.duration = 0;
            trackDurationCache.clear(); lastSavedDurSig = '';
            state.enabled = false; state.volume = 0.3; state.muted = false; state.shuffle = false; state.loopOne = false; state.customOnly = false;
            stSet({ [MUSIC_KEYS.enabled]: false, [MUSIC_KEYS.position]: 0, [MUSIC_KEYS.duration]: 0, [MUSIC_KEYS.durationTrack]: '', [MUSIC_KEYS.volume]: 0.3, [MUSIC_KEYS.muted]: false, [MUSIC_KEYS.shuffle]: false, [MUSIC_KEYS.loopOne]: false, [MUSIC_KEYS.customOnly]: false });
            if (audioEl) { try { audioEl.currentTime = 0; } catch { } }
            pauseNow();
            selectTrack(0, { autoplay: false, persistChoice: true });
            break;
          case 'apply-snapshot': {
            const p = msg.prefs || {};
            state.volume = normVol(p.volume); state.muted = Boolean(p.muted); state.shuffle = Boolean(p.shuffle);
            state.loopOne = Boolean(p.loopOne); state.customOnly = Boolean(p.customOnly) && customTracks.length > 0;
            if (p.enabled === false) { state.enabled = false; persistPlayback = false; }
            const nextIdx = resolveSavedIdx(p.track);
            loadedTrackId = null; pendingSeekTime = 0; seekRetryCount = 0; loadIdx(nextIdx, 0);
            if (msg.shouldPersist !== false) stSet({ [MUSIC_KEYS.volume]: state.volume, [MUSIC_KEYS.muted]: state.muted, [MUSIC_KEYS.shuffle]: state.shuffle, [MUSIC_KEYS.loopOne]: state.loopOne, [MUSIC_KEYS.customOnly]: state.customOnly, [MUSIC_KEYS.track]: nextIdx, [MUSIC_KEYS.enabled]: false, [MUSIC_KEYS.position]: 0 });
            if (state.isPlaying && state.enabled && musicClientPorts.size > 0) void attemptPlay();
            else pauseNow();
            break;
          }
          case 'gesture':
            if (state.enabled && !state.isPlaying && musicClientPorts.size > 0) void attemptPlay();
            break;
        }
      },
    };
  })();

  function sendToMusicHost(cmdMsg) {
    if (!cmdMsg) return;
    if (localBgMusicHost) {
      void localBgMusicHost.handleCmd(cmdMsg);
      return;
    }
    if (!offscreenApi) return;
    if (musicHostPort && !closingOffscreenPromise) {
      try {
        musicHostPort.postMessage(cmdMsg);
        return;
      } catch {
        musicHostPort = null;
      }
    }
    if (cmdMsg.cmd === 'client-hello') {
      const existingIdx = pendingMusicHostCmds.findIndex(c => c?.cmd === 'client-hello');
      if (existingIdx >= 0) {
        pendingMusicHostCmds[existingIdx] = cmdMsg;
      } else {
        pendingMusicHostCmds.push(cmdMsg);
      }
    } else {
      pendingMusicHostCmds.push(cmdMsg);
    }
    void ensureOffscreenMusicDoc().then(ok => {
      if (ok) flushPendingMusicHostCmds();
    });
  }

  if (runtimeApi?.onInstalled) runtimeApi.onInstalled.addListener(ensureSidePanelEnabled);
  if (runtimeApi?.onStartup) runtimeApi.onStartup.addListener(ensureSidePanelEnabled);
  if (runtimeApi?.onConnect) {
    runtimeApi.onConnect.addListener(port => {
      if (port?.name === 'mathglass-music-host') {
        musicHostPort = port;
        if (offscreenCloseTimer) { clearTimeout(offscreenCloseTimer); offscreenCloseTimer = null; }
        port.onMessage.addListener(msg => {
          if (!msg) return;
          if (msg.type === 'music-storage-set' && msg.data && typeof msg.data === 'object') {
            void extStorageSet(msg.data);
            return;
          }
          if (msg.type === 'music-state' || msg.type === 'music-progress' || msg.type === 'music-import-result') {
            broadcastToMusicClients(msg);
          }
        });
        port.onDisconnect.addListener(() => {
          if (musicHostPort === port) musicHostPort = null;
        });
        const hadPendingHello = pendingMusicHostCmds.some(c => c?.cmd === 'client-hello');
        flushPendingMusicHostCmds();
        if (musicClientPorts.size > 0 && !hadPendingHello) {
          sendToMusicHost({ type: 'music-cmd', cmd: 'client-hello', clientCount: musicClientPorts.size });
        }
        return;
      }

      if (port?.name === 'mathglass-music-client') {
        if (musicAllClosedTimer) { clearTimeout(musicAllClosedTimer); musicAllClosedTimer = null; }
        if (offscreenCloseTimer) { clearTimeout(offscreenCloseTimer); offscreenCloseTimer = null; }
        musicClientPorts.add(port);
        if (lastMusicStateSnapshot) {
          try { port.postMessage(lastMusicStateSnapshot); } catch { }
        }
        if (lastMusicProgressSnapshot) {
          try { port.postMessage(lastMusicProgressSnapshot); } catch { }
        }
        let clientGreetedAt = Date.now();
        port.onMessage.addListener(msg => {
          if (msg?.type === 'music-client-hello') {
            if (Date.now() - clientGreetedAt < 150) return;
            clientGreetedAt = Date.now();
            sendToMusicHost({ type: 'music-cmd', cmd: 'client-hello', clientCount: musicClientPorts.size });
          } else if (msg?.type === 'music-cmd') {
            sendToMusicHost(msg);
          }
        });
        port.onDisconnect.addListener(() => {
          musicClientPorts.delete(port);
          if (musicClientPorts.size === 0) {
            if (musicAllClosedTimer) clearTimeout(musicAllClosedTimer);
            musicAllClosedTimer = setTimeout(() => {
              musicAllClosedTimer = null;
              if (musicClientPorts.size > 0) return;
              const shouldKeepWarm = Boolean(lastMusicStateSnapshot?.state?.enabled);
              sendToMusicHost({ type: 'music-cmd', cmd: 'client-count', clientCount: 0 });
              if (offscreenApi?.closeDocument && !shouldKeepWarm) {
                if (offscreenCloseTimer) clearTimeout(offscreenCloseTimer);
                offscreenCloseTimer = setTimeout(() => {
                  offscreenCloseTimer = null;
                  if (musicClientPorts.size > 0) return;
                  if (lastMusicStateSnapshot?.state?.enabled) return;
                  lastMusicStateSnapshot = null;
                  lastMusicProgressSnapshot = null;
                  try {
                    closingOffscreenPromise = Promise.resolve(offscreenApi.closeDocument())
                      .catch(() => { })
                      .finally(() => { closingOffscreenPromise = null; });
                  } catch {
                    closingOffscreenPromise = null;
                  }
                }, 1500);
              }
            }, 600);
          }
        });
        sendToMusicHost({ type: 'music-cmd', cmd: 'client-hello', clientCount: musicClientPorts.size });
        return;
      }

      if (port?.name !== 'mathglass-sidepanel') return;
      let boundWindowId = null;
      const attachWindow = wid => {
        if (!Number.isInteger(wid)) return;
        if (boundWindowId !== null && boundWindowId !== wid) {
          const prevSet = sidePanelPorts.get(boundWindowId);
          prevSet?.delete(port);
          if (prevSet && prevSet.size === 0) sidePanelPorts.delete(boundWindowId);
        }
        boundWindowId = wid;
        let set = sidePanelPorts.get(wid);
        if (!set) {
          set = new Set();
          sidePanelPorts.set(wid, set);
        }
        set.add(port);
        openingWindows.delete(wid);
      };
      port.onMessage.addListener(msg => {
        if (msg?.type === 'sidepanel-ready' && Number.isInteger(msg.windowId)) {
          attachWindow(msg.windowId);
        }
      });
      port.onDisconnect.addListener(() => {
        if (boundWindowId === null) return;
        const set = sidePanelPorts.get(boundWindowId);
        if (set) {
          set.delete(port);
          if (set.size === 0) sidePanelPorts.delete(boundWindowId);
        }
        openingWindows.delete(boundWindowId);
      });
    });
  }

  if (actionApi?.onClicked) actionApi.onClicked.addListener(handleToggle);
  if (commandsApi?.onCommand) {
    commandsApi.onCommand.addListener((cmd, cmdTab) => {
      if (cmd !== 'toggle-editor' && cmd !== '_execute_action') return;
      if (cmdTab?.id) {
        handleToggle(cmdTab);
        return;
      }
      void queryActiveTab().then(tab => {
        if (tab) handleToggle(tab);
      });
    });
  }
  if (windowsApi?.onRemoved) {
    windowsApi.onRemoved.addListener(wid => {
      sidePanelPorts.delete(wid);
      openingWindows.delete(wid);
    });
  }
  if (!ffRuntime && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg?.type === 'mg-bridge-fetch') {
        handleBridgeFetch(msg)
          .then(sendResponse)
          .catch(err => sendResponse({ ok: false, status: 502, error: String(err?.message || err) }));
        return true;
      }
      if (msg?.type === 'mathglass-music-storage-get') {
        extStorageGet(msg.keys)
          .then(data => sendResponse({ ok: true, data }))
          .catch(() => sendResponse({ ok: false, data: {} }));
        return true;
      }
      if (msg?.type === 'mathglass-music-storage-set') {
        extStorageSet(msg.data)
          .then(ok => sendResponse({ ok }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (msg?.action === MSG.INSERT) {
        (sender?.tab?.id ? Promise.resolve(sender.tab) : queryActiveTab())
          .then(async tab => {
            if (!tab?.id || !/^https?:/.test(tab.url || '')) {
              sendResponse({ success: false, reason: 'no-eligible-tab' });
              return;
            }
            const results = await chrome.scripting.executeScript({
              target: { tabId: tab.id }, func: __insertIntoPageFn, args: [msg.code],
            });
            sendResponse({ success: Boolean(results?.[0]?.result?.success) });
          })
          .catch(err => sendResponse({ success: false, reason: String(err?.message || err) }));
        return true;
      }
      if (msg?.action === MSG.CAPTURE_TAB) {
        handleCaptureTab(sender, msg).then(sendResponse).catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
        return true;
      }
      if (msg?.action === MSG.TOGGLE_EDITOR) {
        const senderTab = sender?.tab?.id
          ? Promise.resolve((!sender.tab.url && !sender.tab.pendingUrl && sender.url) ? { ...sender.tab, url: sender.url } : sender.tab)
          : queryActiveTab();
        senderTab
          .then(tab => {
            if (!sender?.tab?.id && tab?.windowId && closeSidePanelPorts(tab.windowId)) {
              return true;
            }
            return tab ? handleToggle(tab) : null;
          })
          .then(() => sendResponse({ ok: true }))
          .catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
        return true;
      }
      if (msg?.action !== MSG.TRACKER) return;
      chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
        const tab = tabs?.[0];
        if (!tab?.id || isProtectedPage(tab.url)) { sendResponse({ ok: false, reason: 'no-eligible-tab' }); return; }
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [CONTENT_TRACKER] })
          .then(() => sendResponse({ ok: true }))
          .catch(err => sendResponse({ ok: false, error: String(err?.message || err) }));
      });
      return true;
    });
  }
})();
