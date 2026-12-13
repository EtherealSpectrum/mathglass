import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const SCRIPT_PATH = path.join(ROOT, 'js', 'content', 'mathematica-inline.js');
const CSS_PATH = path.join(ROOT, 'css', 'inline-mathematica.css');
const MANIFEST_PATH = path.join(ROOT, 'manifest.json');

function createClassList(el) {
  const tokens = () => new Set((el.className || '').split(/\s+/).filter(Boolean));
  const commit = set => { el.className = Array.from(set).join(' '); };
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
}

function createFakeDom(initialUrl, initialMessageValue = 'Αρχικό κείμενο  τέλος', caretStart = 15, caretEnd = 15) {
  const listeners = { window: {}, document: {} };

  function makeElement(tagName, attrs = {}) {
    const el = {
      tagName: tagName.toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      name: attrs.name || '',
      value: attrs.value ?? '',
      textContent: attrs.textContent ?? '',
      selectionStart: attrs.selectionStart ?? 0,
      selectionEnd: attrs.selectionEnd ?? 0,
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      attributes: new Map(),
      style: {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        getPropertyValue(k) { return this._props.get(k) || ''; },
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
      hasAttribute(k) { return this.attributes.has(k); },
      addEventListener(ev, fn) {
        this._listeners[ev] = this._listeners[ev] || [];
        this._listeners[ev].push(fn);
      },
      removeEventListener(ev, fn) {
        this._listeners[ev] = (this._listeners[ev] || []).filter(f => f !== fn);
      },
      dispatchEvent(event) {
        const list = this._listeners[event.type] || [];
        for (const fn of list) fn({ ...event, target: this });
        return true;
      },
      focus() { doc.activeElement = this; },
      setRangeText(replacement, start, end, selectMode) {
        const cur = String(this.value || '');
        this.value = cur.slice(0, start) + replacement + cur.slice(end);
        const endPos = start + replacement.length;
        if (selectMode === 'end') {
          this.selectionStart = endPos;
          this.selectionEnd = endPos;
        }
      },
      setSelectionRange(s, e) {
        this.selectionStart = s;
        this.selectionEnd = e;
      },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) this.appendChild(n);
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx !== -1) this.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!refNode) return this.appendChild(newNode);
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = this.children.indexOf(refNode);
        if (idx === -1) return this.appendChild(newNode);
        newNode.parentNode = this;
        this.children.splice(idx, 0, newNode);
        return newNode;
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some(c => c.contains(target));
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, right: 640, bottom: 420, width: 640, height: 420 };
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (matchesSimpleSelector(cur, sel)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = node => {
          for (const ch of node.children) {
            if (matchesSimpleSelector(ch, sel)) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    el.classList = createClassList(el);
    return el;
  }

  function matchesSimpleSelector(el, selector) {
    return selector.split(',').some(part => {
      const s = part.trim();
      if (!s) return false;
      if (s === '#message-box') return el.id === 'message-box';
      if (s === '.message-box') return el.classList.contains('message-box');
      if (s === 'textarea#message') return el.tagName === 'TEXTAREA' && el.id === 'message';
      if (s === 'textarea[name="message"]') return el.tagName === 'TEXTAREA' && el.name === 'message';
      if (s === 'form#postform textarea[name="message"]') return el.tagName === 'TEXTAREA' && el.name === 'message';
      return false;
    });
  }

  const root = makeElement('html');
  const body = makeElement('body');
  const postform = makeElement('form', { id: 'postform' });
  const postingbox = makeElement('div', { id: 'postingbox', className: 'panel' });
  const inner = makeElement('div', { className: 'inner' });
  const formatButtons = makeElement('div', { id: 'format-buttons', className: 'format-buttons' });
  const smileyBox = makeElement('div', { id: 'smiley-box', className: 'smiley-box' });
  const messageBox = makeElement('div', { id: 'message-box', className: 'message-box' });
  const textarea = makeElement('textarea', {
    id: 'message',
    name: 'message',
    value: initialMessageValue,
    selectionStart: caretStart,
    selectionEnd: caretEnd,
  });
  const ggbToolbar = makeElement('div', { id: 'ggbintegr-toolbar' });

  messageBox.appendChild(textarea);
  inner.append(formatButtons, smileyBox, messageBox, ggbToolbar);
  postingbox.appendChild(inner);
  postform.appendChild(postingbox);
  body.appendChild(postform);
  root.appendChild(body);

  const iframePostedMessages = [];
  const doc = {
    readyState: 'complete',
    documentElement: root,
    body,
    activeElement: textarea,
    createElement(tag) {
      const node = makeElement(tag);
      if (tag.toLowerCase() === 'iframe') {
        node.contentWindow = {
          postMessage(msg) {
            iframePostedMessages.push(msg);
          },
        };
      }
      return node;
    },
    getElementById(id) {
      const find = node => {
        if (node.id === id) return node;
        for (const c of node.children) {
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(root);
    },
    querySelector(sel) { return root.querySelector(sel); },
    querySelectorAll(sel) { return root.querySelectorAll(sel); },
    contains(target) { return root.contains(target); },
    addEventListener(ev, fn) {
      listeners.document[ev] = listeners.document[ev] || [];
      listeners.document[ev].push(fn);
    },
  };

  const win = {
    location: new URL(initialUrl),
    innerWidth: 1280,
    innerHeight: 900,
    addEventListener(ev, fn) {
      listeners.window[ev] = listeners.window[ev] || [];
      listeners.window[ev].push(fn);
    },
    scrollBy() {},
    emitMessage(data, source) {
      for (const fn of (listeners.window.message || [])) {
        fn({ data, source });
      }
    },
  };

  const storageData = {};
  const chromeMock = {
    runtime: {
      getURL: p => `chrome-extension://test-ext/${p}`,
    },
    storage: {
      local: {
        get(_keys, cb) { cb?.(storageData); },
        set(patch) { Object.assign(storageData, patch); },
      },
      onChanged: {
        addListener() {},
      },
    },
  };

  const sandbox = {
    window: win,
    document: doc,
    chrome: chromeMock,
    URL,
    Event: class Event { constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); } },
    requestAnimationFrame: fn => { fn(); return 1; },
    getComputedStyle: el => ({ float: el === smileyBox ? 'right' : 'none' }),
    setTimeout,
    clearTimeout,
    console,
  };
  win.window = win;
  win.document = doc;

  return { sandbox, win, doc, inner, messageBox, textarea, iframePostedMessages };
}

test('manifest.json registers content_scripts for mathematica.gr reply URLs and exposes popup.html', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  assert.ok(Array.isArray(manifest.content_scripts), 'content_scripts must be an array');

  const inlineRule = manifest.content_scripts.find(cs =>
    Array.isArray(cs.js) && cs.js.includes('js/content/mathematica-inline.js')
  );
  assert.ok(inlineRule, 'inline script entry must exist in manifest content_scripts');
  assert.ok(inlineRule.matches.includes('https://www.mathematica.gr/forum/posting.php*'));
  assert.ok(inlineRule.include_globs.some(g => g.includes('posting.php?mode=*')));
  assert.ok(inlineRule.css.includes('css/inline-mathematica.css'));
  assert.ok(fs.existsSync(CSS_PATH), 'css/inline-mathematica.css must exist');
  assert.ok(fs.existsSync(SCRIPT_PATH), 'js/content/mathematica-inline.js must exist');

  const war = manifest.web_accessible_resources || [];
  assert.ok(
    war.some(entry => Array.isArray(entry.resources) && entry.resources.includes('popup.html')),
    'popup.html must be in web_accessible_resources'
  );
});

test('isTargetReplyUrl matches mathematica.gr posting.php?mode= URLs', () => {
  const code = fs.readFileSync(SCRIPT_PATH, 'utf8');
  const { sandbox, win, doc } = createFakeDom('https://www.mathematica.gr/forum/posting.php?t=77599');
  vm.runInNewContext(code, sandbox);

  assert.equal(doc.getElementById('mathglass-inline-panel'), null, 'must not inject without mode param');
  const h = win.__mathglassInlineHelpers;
  assert.ok(h, 'helpers should be exposed');
  assert.equal(
    h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode=reply&t=77599&sid=7470e78b0acb150809363d54644dfc9d'),
    true
  );
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?t=42&mode=reply'), true);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode=post&f=5'), true);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode=edit&p=999'), true);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode=quote&p=999'), true);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode=reply'), true);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php?mode='), false);
  assert.equal(h.isTargetReplyUrl('https://www.mathematica.gr/forum/posting.php'), false);
  assert.equal(h.isTargetReplyUrl('https://example.com/forum/posting.php?mode=reply&t=77599'), false);
});

test('injects inline MathGlass panel directly above #message-box and inserts LaTeX into textarea#message', () => {
  const code = fs.readFileSync(SCRIPT_PATH, 'utf8');
  const url = 'https://www.mathematica.gr/forum/posting.php?mode=reply&t=77599&sid=7470e78b0acb150809363d54644dfc9d';
  const { sandbox, win, doc, inner, messageBox, textarea, iframePostedMessages } = createFakeDom(
    url,
    'Αρχή  τέλος',
    5,
    5
  );

  let inputCount = 0;
  let changeCount = 0;
  textarea.addEventListener('input', () => { inputCount++; });
  textarea.addEventListener('change', () => { changeCount++; });

  vm.runInNewContext(code, sandbox);
  // Second run must remain idempotent and never inject a duplicate panel.
  vm.runInNewContext(code, sandbox);

  const panels = inner.children.filter(c => c.id === 'mathglass-inline-panel');
  assert.equal(panels.length, 1, 'exactly one #mathglass-inline-panel should be mounted');
  assert.equal(panels[0].getAttribute('data-theme'), 'dark', 'default inline theme must be dark');

  const panelIdx = inner.children.indexOf(panels[0]);
  const msgBoxIdx = inner.children.indexOf(messageBox);
  const smileyIdx = inner.children.indexOf(doc.getElementById('smiley-box'));
  const ggbIdx = inner.children.indexOf(doc.getElementById('ggbintegr-toolbar'));
  assert.equal(panelIdx, msgBoxIdx - 1, 'panel must be placed directly above #message-box');
  assert.ok(panelIdx > smileyIdx, 'panel must stay after #smiley-box in phpBB DOM');
  assert.ok(ggbIdx > msgBoxIdx, '#ggbintegr-toolbar must remain below #message-box');

  const iframe = panels[0].children.find(c => c.tagName === 'IFRAME');
  assert.ok(iframe, 'inline panel must contain iframe');
  assert.equal(iframe.src, 'chrome-extension://test-ext/popup.html?mode=inline');

  win.emitMessage({ type: 'latex-inline-insert', requestId: 'req-1', code: '$x^2$' }, iframe.contentWindow);

  assert.equal(textarea.value, 'Αρχή $x^2$ τέλος');
  assert.equal(textarea.selectionStart, 10);
  assert.equal(textarea.selectionEnd, 10);
  assert.equal(inputCount, 1);
  assert.equal(changeCount, 1);

  const reply = iframePostedMessages.find(m => m.type === 'latex-inline-insert-result' && m.requestId === 'req-1');
  assert.deepEqual({ ...reply }, { type: 'latex-inline-insert-result', requestId: 'req-1', success: true });
});
