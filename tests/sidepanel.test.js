import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadBackgroundHarness(opts = {}) {
  const listeners = {
    actionClicked: [],
    commands: [],
    connect: [],
    onInstalled: [],
    onStartup: [],
    windowsRemoved: [],
    onMessage: [],
  };

  const events = [];
  let storageSessionCalledBeforeOpen = false;
  let openCalled = false;

  const chromeMock = {
    action: {
      onClicked: {
        addListener(fn) { listeners.actionClicked.push(fn); },
      },
    },
    sidePanel: {
      open(target) {
        openCalled = true;
        events.push({ type: 'sidePanel.open', target });
        if (opts.rejectWindowOpen && target.windowId !== undefined) {
          return Promise.reject(new Error('reject window open'));
        }
        return Promise.resolve();
      },
      setOptions(options) {
        events.push({ type: 'sidePanel.setOptions', options });
        return Promise.resolve();
      },
    },
    scripting: {
      executeScript(details) {
        events.push({ type: 'scripting.executeScript', details });
        if (opts.rejectExecuteScript) {
          return Promise.reject(new Error('cannot script page'));
        }
        return Promise.resolve([{ result: { success: true } }]);
      },
    },
    extension: {
      isAllowedFileSchemeAccess(cb) {
        cb(Boolean(opts.allowFileAccess));
      },
    },
    storage: {
      session: {
        get() {
          if (!openCalled) storageSessionCalledBeforeOpen = true;
          return Promise.resolve({});
        },
        set() {
          return Promise.resolve();
        },
      },
    },
    commands: {
      onCommand: {
        addListener(fn) { listeners.commands.push(fn); },
      },
    },
    windows: {
      onRemoved: {
        addListener(fn) { listeners.windowsRemoved.push(fn); },
      },
    },
    tabs: {
      query(q, cb) {
        const res = [{ id: 99, windowId: 7, url: 'chrome://extensions/' }];
        if (typeof cb === 'function') cb(res);
        return Promise.resolve(res);
      },
    },
    runtime: {
      onInstalled: { addListener(fn) { listeners.onInstalled.push(fn); } },
      onStartup: { addListener(fn) { listeners.onStartup.push(fn); } },
      onConnect: { addListener(fn) { listeners.connect.push(fn); } },
      onMessage: { addListener(fn) { listeners.onMessage.push(fn); } },
    },
  };

  const sandbox = {
    chrome: chromeMock,
    console: { warn() {}, error() {}, log() {} },
    Date: { now: (() => { let t = 10000; return () => (t += 1000); })() },
    setTimeout,
    clearTimeout,
  };

  const code = fs.readFileSync(path.join(ROOT, 'js', 'background.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'js/background.js' });

  function connectSidePanelPort(windowId) {
    const portListeners = { message: [], disconnect: [] };
    const posted = [];
    const port = {
      name: 'mathglass-sidepanel',
      onMessage: { addListener(fn) { portListeners.message.push(fn); } },
      onDisconnect: { addListener(fn) { portListeners.disconnect.push(fn); } },
      postMessage(msg) { posted.push(msg); },
      disconnect() {
        portListeners.disconnect.forEach(fn => fn());
      },
      _emitMessage(msg) {
        portListeners.message.forEach(fn => fn(msg));
      },
      _posted: posted,
    };
    listeners.connect.forEach(fn => fn(port));
    port._emitMessage({ type: 'sidepanel-ready', windowId });
    return port;
  }

  return {
    listeners,
    events,
    connectSidePanelPort,
    wasStorageSessionCalledBeforeOpen: () => storageSessionCalledBeforeOpen,
  };
}

test('Clicking action on chrome://extensions/ opens Chrome Side Panel synchronously without prior await', async () => {
  const h = loadBackgroundHarness();
  assert.equal(h.listeners.actionClicked.length, 1);

  h.listeners.actionClicked[0]({ id: 1, windowId: 12, url: 'chrome://extensions/' });

  // Synchronously recorded before any microtasks resolve (preserves user gesture)
  assert.equal(h.events.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.events[0])), { type: 'sidePanel.open', target: { windowId: 12 } });
  assert.equal(h.wasStorageSessionCalledBeforeOpen(), false);
});

test('Live Side Panel port tracks open/close state including Chrome native X close button', () => {
  const h = loadBackgroundHarness();
  const click = () => h.listeners.actionClicked[0]({ id: 2, windowId: 5, url: 'chrome://extensions/' });

  // First click opens side panel
  click();
  assert.equal(h.events.filter(e => e.type === 'sidePanel.open').length, 1);

  // Side panel boots and connects runtime port
  const port = h.connectSidePanelPort(5);

  // Second click closes via port instead of disabling sidePanel options globally
  click();
  assert.deepEqual(JSON.parse(JSON.stringify(port._posted)), [{ type: 'close-sidepanel' }]);
  assert.equal(h.events.some(e => e.type === 'sidePanel.setOptions' && e.options?.enabled === false), false);

  // Simulate opening again, then user closing via Chrome X button (disconnect)
  click();
  assert.equal(h.events.filter(e => e.type === 'sidePanel.open').length, 2);
  const port2 = h.connectSidePanelPort(5);
  port2.disconnect();

  // Next click re-opens immediately instead of assuming panel is still open
  click();
  assert.equal(h.events.filter(e => e.type === 'sidePanel.open').length, 3);
});

test('Protected URLs open Side Panel directly while regular URLs inject floating panel', () => {
  const h = loadBackgroundHarness();
  const clickUrl = url => h.listeners.actionClicked[0]({ id: 3, windowId: 8, url });

  for (const url of [
    'chrome://extensions/',
    'chrome://settings/',
    'chrome-untrusted://crosh/',
    'devtools://devtools/bundled/inspector.html',
    'view-source:https://example.com',
    'https://chromewebstore.google.com/detail/test',
    'file:///C:/Users/demo/math.html',
  ]) {
    const before = h.events.length;
    clickUrl(url);
    assert.equal(h.events[before]?.type, 'sidePanel.open', `Expected sidePanel.open for ${url}`);
    // Clear opening lock via port connect/disconnect cycle
    const p = h.connectSidePanelPort(8);
    p.disconnect();
  }

  const beforeHttp = h.events.length;
  clickUrl('https://www.mathematica.gr/forum/');
  assert.equal(h.events[beforeHttp]?.type, 'scripting.executeScript');
});

test('Ctrl+Shift+Y command invokes handleToggle synchronously on chrome://extensions/', () => {
  const h = loadBackgroundHarness();
  h.listeners.commands[0]('toggle-editor', { id: 4, windowId: 22, url: 'chrome://extensions/' });
  assert.equal(h.events.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.events[0])), { type: 'sidePanel.open', target: { windowId: 22 } });
});

test('Desktop and mobile bundles stay synced with updated bridge.js and shortcuts/dispatch.js', () => {
  for (const rel of [
    'js/popup/bridge.js',
    'js/popup/shortcuts/dispatch.js',
    'js/content/floating-panel.js',
    'js/content/shortcut-listener.js',
  ]) {
    const rootSrc = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const desktopSrc = fs.readFileSync(path.join(ROOT, 'desktop', '.bundle', 'web', rel), 'utf8');
    const mobileSrc = fs.readFileSync(path.join(ROOT, 'mobile', 'www', rel), 'utf8');
    assert.equal(desktopSrc, rootSrc, `desktop bundle out of sync for ${rel}`);
    assert.equal(mobileSrc, rootSrc, `mobile bundle out of sync for ${rel}`);
  }
});

test('manifest.json binds Ctrl+Shift+Y to _execute_action and registers fallback shortcut-listener', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.commands?._execute_action?.suggested_key?.default, 'Ctrl+Shift+Y');
  assert.equal(manifest.commands?._execute_action?.suggested_key?.mac, 'Command+Shift+Y');
  const listenerEntry = (manifest.content_scripts || []).find(cs =>
    Array.isArray(cs.js) && cs.js.includes('js/content/shortcut-listener.js')
  );
  assert.ok(listenerEntry, 'manifest.json must register js/content/shortcut-listener.js');
  assert.ok(listenerEntry.matches.includes('<all_urls>'));
  assert.equal(listenerEntry.all_frames, true);
});

test('shortcut-listener.js sends latex-toggle-editor on Ctrl+Shift+Y unless panel already mounted or repeat', () => {
  const code = fs.readFileSync(path.join(ROOT, 'js', 'content', 'shortcut-listener.js'), 'utf8');
  const sent = [];
  const listeners = [];
  const win = {
    addEventListener(type, fn, capture) {
      if (type === 'keydown') listeners.push({ fn, capture });
    },
    __latexPanelMounted: false,
  };
  const doc = {
    getElementById: () => null,
  };
  vm.runInNewContext(code, {
    window: win,
    document: doc,
    chrome: {
      runtime: {
        sendMessage(msg) {
          sent.push(msg);
          return Promise.resolve({ ok: true });
        },
      },
    },
  });

  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].capture, true);
  const dispatchKey = overrides => {
    let prevented = false;
    let stopped = false;
    listeners[0].fn({
      defaultPrevented: false,
      repeat: false,
      ctrlKey: true,
      metaKey: false,
      shiftKey: true,
      altKey: false,
      code: 'KeyY',
      key: 'Y',
      getModifierState: () => false,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; },
      stopImmediatePropagation() {},
      ...overrides,
    });
    return { prevented, stopped };
  };

  // Opens on normal Ctrl+Shift+Y
  const res1 = dispatchKey();
  assert.equal(res1.prevented, true);
  assert.equal(res1.stopped, true);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ action: 'latex-toggle-editor' }]);

  // Works with Greek keyboard layout character 'Υ'
  dispatchKey({ code: 'KeyY', key: 'Υ' });
  assert.equal(sent.length, 2);

  // Ignores key repeat
  dispatchKey({ repeat: true });
  assert.equal(sent.length, 2);

  // Ignores when floating panel is already mounted
  win.__latexPanelMounted = true;
  const resMounted = dispatchKey();
  assert.equal(resMounted.prevented, false);
  assert.equal(sent.length, 2);
});

test('MSG.TOGGLE_EDITOR from webpage content script opens floating panel on sender tab', async () => {
  const h = loadBackgroundHarness();
  let response = null;
  const keepOpen = h.listeners.onMessage[0](
    { action: 'latex-toggle-editor' },
    { tab: { id: 15, windowId: 3 }, url: 'https://example.com/' },
    res => { response = res; }
  );
  assert.equal(keepOpen, true);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(JSON.parse(JSON.stringify(response)), { ok: true });
  assert.equal(h.events[0]?.type, 'scripting.executeScript');
  assert.equal(h.events[0]?.details?.target?.tabId, 15);
});

