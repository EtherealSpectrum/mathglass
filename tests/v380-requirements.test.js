import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeFakeInlineEnv(innerHeight = 900) {
  const listeners = { window: {}, document: {} };
  const makeClassList = el => {
    const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
    const commit = s => { el.className = Array.from(s).join(' '); };
    return {
      add(...cls) { const s = tokens(); cls.forEach(c => s.add(c)); commit(s); },
      remove(...cls) { const s = tokens(); cls.forEach(c => s.delete(c)); commit(s); },
      toggle(c, force) {
        const s = tokens();
        const next = force === undefined ? !s.has(c) : Boolean(force);
        if (next) s.add(c); else s.delete(c);
        commit(s);
        return next;
      },
      contains(c) { return tokens().has(c); },
    };
  };
  const makeNode = (tag, attrs = {}) => {
    const el = {
      tagName: tag.toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      name: attrs.name || '',
      value: attrs.value ?? '',
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      attributes: new Map(),
      style: {
        _p: new Map(),
        height: '',
        width: '',
        setProperty(k, v) { this._p.set(k, String(v)); },
        getPropertyValue(k) { return this._p.get(k) || ''; },
      },
      _listeners: {},
      setAttribute(k, v) {
        const val = String(v);
        this.attributes.set(k, val);
        if (k === 'id') this.id = val;
        if (k === 'class') this.className = val;
        if (k === 'name') this.name = val;
      },
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); },
      removeEventListener(ev, fn) { this._listeners[ev] = (this._listeners[ev] || []).filter(f => f !== fn); },
      dispatchEvent(ev) { for (const fn of (this._listeners[ev.type] || [])) fn({ ...ev, target: this }); return true; },
      focus() {},
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      append(...n) { n.forEach(x => this.appendChild(x)); },
      insertBefore(n, ref) {
        const idx = this.children.indexOf(ref);
        if (idx === -1) return this.appendChild(n);
        n.parentNode = this;
        this.children.splice(idx, 0, n);
        return n;
      },
      contains(t) { return t === this || this.children.some(c => c.contains(t)); },
      getBoundingClientRect() { return { left: 0, top: 0, right: 640, bottom: 560, width: 640, height: 560 }; },
      closest() { return null; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = node => {
          for (const ch of node.children) {
            if (sel.includes('#message') && ch.id === 'message') out.push(ch);
            else if (sel.includes('#message-box') && ch.id === 'message-box') out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    el.classList = makeClassList(el);
    return el;
  };

  const root = makeNode('html');
  const body = makeNode('body');
  const form = makeNode('form', { id: 'postform' });
  const inner = makeNode('div', { className: 'inner' });
  const messageBox = makeNode('div', { id: 'message-box', className: 'message-box' });
  const ta = makeNode('textarea', { id: 'message', name: 'message', value: '' });
  messageBox.appendChild(ta);
  inner.appendChild(messageBox);
  form.appendChild(inner);
  body.appendChild(form);
  root.appendChild(body);

  let iframeContentWin = null;
  const doc = {
    readyState: 'complete',
    documentElement: root,
    body,
    activeElement: ta,
    createElement(tag) {
      const node = makeNode(tag);
      if (tag.toLowerCase() === 'iframe') {
        iframeContentWin = { postMessage() {} };
        node.contentWindow = iframeContentWin;
      }
      return node;
    },
    getElementById(id) {
      const find = n => {
        if (n.id === id) return n;
        for (const c of n.children) { const h = find(c); if (h) return h; }
        return null;
      };
      return find(root);
    },
    querySelector: s => root.querySelector(s),
    querySelectorAll: s => root.querySelectorAll(s),
    contains: t => root.contains(t),
    addEventListener(ev, fn) { (listeners.document[ev] ||= []).push(fn); },
  };
  const win = {
    location: new URL('https://www.mathematica.gr/forum/posting.php?mode=reply&t=77599'),
    innerWidth: 1280,
    innerHeight,
    addEventListener(ev, fn) { (listeners.window[ev] ||= []).push(fn); },
    scrollBy() {},
    emitMessage(data) {
      for (const fn of (listeners.window.message || [])) fn({ data, source: iframeContentWin });
    },
    emitResize(nextH) {
      win.innerHeight = nextH;
      for (const fn of (listeners.window.resize || [])) fn();
    },
  };
  win.window = win;
  win.document = doc;
  const storageData = {};
  const chrome = {
    runtime: { getURL: p => `chrome-extension://ext/${p}` },
    storage: {
      local: {
        get(_k, cb) { cb?.(storageData); },
        set(p) { Object.assign(storageData, p); },
        remove(k) { delete storageData[k]; },
      },
      onChanged: { addListener() {} },
    },
  };
  const sandbox = {
    window: win,
    document: doc,
    chrome,
    URL,
    Event: class Event { constructor(type) { this.type = type; } },
    requestAnimationFrame: fn => { fn(); return 1; },
    getComputedStyle: () => ({ float: 'none' }),
    setTimeout,
    clearTimeout,
    console,
  };
  return { sandbox, win, doc, storageData };
}

test('P2-FUNC-01: Desktop Web Mode wires Ctrl+R reload with non-blocking loading indicator', () => {
  const forumWindowSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'forum-window.js'), 'utf8');
  assert.ok(forumWindowSrc.includes('function reloadActiveTab()'));
  assert.ok(forumWindowSrc.includes("input.code === 'KeyR'"));
  assert.ok(forumWindowSrc.includes('wc.reload()'));
  assert.ok(forumWindowSrc.includes('did-start-loading'));
  assert.ok(forumWindowSrc.includes('did-stop-loading'));
  assert.ok(forumWindowSrc.includes('Ανανέωση καρτέλας (Ctrl+R)'));

  const forumChromeSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'forum-chrome.html'), 'utf8');
  assert.ok(forumChromeSrc.includes('chrome-load-bar'));
  assert.ok(forumChromeSrc.includes('state.isLoading'));
  assert.ok(forumChromeSrc.includes('btn-reload'));
});

test('P2-FUNC-02: Web Mode removed from Extension while supported for Desktop, Android & Web App', async () => {
  const floatingSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  assert.equal(floatingSrc.includes('btnForum'), false);
  assert.equal(floatingSrc.includes('#forum-open-btn'), false);

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('isWebApp && !isInline && !isExtensionContext'));
  assert.ok(mainSrc.includes('(isDesktop || isMobile) && !isInline && !isExtensionContext'));
  assert.ok(mainSrc.includes('window.mathglassDesktop?.isDesktop || isMobileAppContext() || isWebAppMode()'));

  const dispatchSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'dispatch.js'), 'utf8');
  assert.ok(dispatchSrc.includes('if (!isDesktopWin && !isMobileApp && !isWebApp)'));

  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');
  const extSteps = getAllStepDefinitions({ isDesktop: false, isMobile: false, isExtension: true });
  assert.equal(extSteps.some(s => s.id === 'header-web-globe'), false);
  assert.equal(extSteps.find(s => s.id === 'welcome')?.body.includes('Λειτουργία Web'), false);

  const inlineSteps = getAllStepDefinitions({ isDesktop: false, isMobile: false, isExtension: false, isInline: true });
  assert.equal(inlineSteps.some(s => s.id === 'header-web-globe'), false);

  const webSteps = getAllStepDefinitions({ isDesktop: false, isMobile: false, isExtension: false });
  const webAppStep = webSteps.find(s => s.id === 'header-web-globe');
  assert.ok(webAppStep, 'Web App tutorial must include header-web-globe');
  assert.ok(webAppStep.shortcuts.some(s => s.includes('Alt+W')));

  const desktopSteps = getAllStepDefinitions({ isDesktop: true, isMobile: false, isExtension: false });
  const webStep = desktopSteps.find(s => s.id === 'header-web-globe');
  assert.ok(webStep, 'Desktop tutorial must include header-web-globe');
  assert.ok(webStep.shortcuts.some(s => s.includes('Ctrl+R')));

  const mobileSteps = getAllStepDefinitions({ isDesktop: false, isMobile: true, isExtension: false });
  assert.ok(mobileSteps.some(s => s.id === 'header-web-globe'), 'Android tutorial must include header-web-globe');
});

test('P3-UX-01: Formatting switches start hidden, toggle via Alt+V, persist, and reset to hidden', async () => {
  const { DEFAULTS } = await import('../js/core/constants.js');
  assert.equal(DEFAULTS.settingsCollapsed, true);

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.match(popupHtml, /<div class="toggle-group hidden" id="toggle-group">/);
  assert.match(popupHtml, /class="action ghost btn-settings active" id="settings-btn"/);

  const uiInitCode = fs.readFileSync(path.join(ROOT, 'js', 'ui-init.js'), 'utf8');
  const runUiInit = storage => {
    const cls = initSet => {
      const s = new Set(initSet);
      return {
        add: c => s.add(c),
        remove: c => s.delete(c),
        toggle: (c, f) => (f === undefined ? !s.has(c) : f) ? s.add(c) : s.delete(c),
        contains: c => s.has(c),
      };
    };
    const tg = { classList: cls([]) };
    const sb = { classList: cls([]), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const doc = {
      getElementById: id => (id === 'toggle-group' ? tg : (id === 'settings-btn' ? sb : null)),
      querySelector: () => null,
    };
    vm.runInNewContext(uiInitCode, { document: doc, localStorage: storage });
    return { tg, sb };
  };

  const fresh = runUiInit(makeStorage());
  assert.equal(fresh.tg.classList.contains('hidden'), true);
  assert.equal(fresh.sb.classList.contains('active'), true);
  assert.equal(fresh.sb.attrs['aria-expanded'], 'false');

  const opened = runUiInit(makeStorage({ latex_settings_collapsed: 'false' }));
  assert.equal(opened.tg.classList.contains('hidden'), false);
  assert.equal(opened.sb.classList.contains('active'), false);
  assert.equal(opened.sb.attrs['aria-expanded'], 'true');

  const defaultsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'defaults.js'), 'utf8');
  assert.ok(defaultsSrc.includes('applySettingsCollapsed(DEFAULTS.settingsCollapsed, true)'));
});

test('P3-UX-02: Inline panel defaults to 560px, adapts to small viewports, resets cleanly, and layout avoids clipping', () => {
  const inlineCode = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-inline.js'), 'utf8');

  const desktopEnv = makeFakeInlineEnv(900);
  vm.runInNewContext(inlineCode, desktopEnv.sandbox);
  const panelDesktop = desktopEnv.doc.getElementById('mathglass-inline-panel');
  assert.equal(panelDesktop.style.height, '560px');

  // Adapts when viewport shrinks dynamically
  desktopEnv.win.emitResize(460);
  assert.equal(panelDesktop.style.height, '368px');

  // Fresh load on a compact viewport never exceeds viewport height - 48
  const smallEnv = makeFakeInlineEnv(460);
  vm.runInNewContext(inlineCode, smallEnv.sandbox);
  const panelSmall = smallEnv.doc.getElementById('mathglass-inline-panel');
  assert.equal(panelSmall.style.height, '368px');

  // Stored custom height can be reset via reset-inline-height
  const resetEnv = makeFakeInlineEnv(900);
  resetEnv.storageData.latex_inline_height = 700;
  vm.runInNewContext(inlineCode, resetEnv.sandbox);
  const panelReset = resetEnv.doc.getElementById('mathglass-inline-panel');
  assert.equal(panelReset.style.height, '700px');
  resetEnv.win.emitMessage({ type: 'latex-panel-action', action: 'reset-inline-height' });
  assert.equal(panelReset.style.height, '560px');
  assert.equal(resetEnv.storageData.latex_inline_height, undefined);

  const layoutCss = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'layout', 'layout-styles.css'), 'utf8');
  assert.ok(layoutCss.includes('min(var(--preview-height, clamp(225px, 52%, 330px)), calc(100% - 84px))'));
});

test('P4-DOC-01: README.md documents current release artifacts, startup methods, platform availability columns, and shortcuts', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes('v4.0.4'));
  assert.ok(readme.includes('MathGlass-Web-Extension-4.0.4.zip'));
  assert.ok(readme.includes('MathGlass-Desktop-4.0.4-win-x64.exe'));
  assert.ok(readme.includes('MathGlass-Desktop-4.0.4-win-x64.zip'));
  assert.ok(readme.includes('MathGlass-Android-4.0.4-universal.apk'));
  assert.ok(readme.includes('$env:GEMINI_API_KEY="my_api_key"; npm start'));
  assert.ok(readme.includes('node --env-file=.env server.js'));
  assert.ok(readme.includes('| Συντόμευση | Ενέργεια | Πλατφόρμα |'));
  assert.ok(readme.includes('Ctrl + R'));
  assert.ok(/Desktop\s*\*?\(Λειτουργία Web\)\*?/.test(readme));
  assert.ok(readme.includes('Alt + W'));
  assert.ok(readme.includes('Desktop & Android'));
  assert.ok(readme.includes('Alt + V'));
  assert.equal(readme.includes('Ctrl+F11'), false);
});
