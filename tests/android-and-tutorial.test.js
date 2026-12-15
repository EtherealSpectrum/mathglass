import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Android music notification service, manifest permissions, and JS bridge are properly configured', () => {
  const manifestXml = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf8'
  );
  assert.ok(manifestXml.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(manifestXml.includes('android.permission.FOREGROUND_SERVICE'));
  assert.ok(manifestXml.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'));
  assert.ok(manifestXml.includes('android:name=".MusicPlaybackService"'));
  assert.ok(manifestXml.includes('android:foregroundServiceType="mediaPlayback"'));
  assert.ok(manifestXml.includes('android:exported="false"'));

  const serviceJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MusicPlaybackService.java'),
    'utf8'
  );
  for (const token of [
    'Notification.MediaStyle',
    'MediaSession',
    'ACTION_PREV',
    'ACTION_PLAY',
    'ACTION_PAUSE',
    'ACTION_NEXT',
    'ACTION_STOP',
    'FLAG_IMMUTABLE',
    'setDeleteIntent',
    'setContentIntent',
    'dispatchMusicActionFromNotification',
  ]) {
    assert.ok(serviceJava.includes(token), `MusicPlaybackService.java must contain ${token}`);
  }

  const mainActivityJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );
  for (const token of [
    'Manifest.permission.POST_NOTIFICATIONS',
    'public void updateMusicNotification(',
    'public void clearMusicNotification()',
    'window.__onMathGlassAndroidMusicAction',
    'stopService(new Intent(this, MusicPlaybackService.class))',
  ]) {
    assert.ok(mainActivityJava.includes(token), `MainActivity.java must contain ${token}`);
  }

  const playerJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'music', 'player.js'), 'utf8');
  assert.ok(playerJs.includes('syncAndroidMusicNotification'));
  assert.ok(playerJs.includes('window.MathGlassAndroid.updateMusicNotification'));
});

test('Android tutorial slides 9, 10, 13, 14 focus accurately without card overlapping spotlight', async () => {
  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');
  const mobileSteps = getAllStepDefinitions({ isMobile: true, isDesktop: false, isExtension: false, isInline: false });
  assert.equal(mobileSteps[8]?.id, 'settings-engines', 'Slide 9 on mobile must be settings-engines');
  assert.equal(mobileSteps[9]?.id, 'settings-transfer', 'Slide 10 on mobile must be settings-transfer');
  assert.equal(mobileSteps[12]?.id, 'wallpaper-background', 'Slide 13 on mobile must be wallpaper-background');
  assert.equal(mobileSteps[13]?.id, 'ambient-music', 'Slide 14 on mobile must be ambient-music');

  const tutorialIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'tutorial', 'index.js'), 'utf8');
  assert.ok(tutorialIndexSrc.includes('scrollHeaderToggleIntoView'));
  assert.ok(tutorialIndexSrc.includes('constrainPopupForTutorial'));
  assert.ok(tutorialIndexSrc.includes('scrollPopupToStepTargets'));

  // Test positionCardAndSpotlight directly against compact mobile dimensions (360x760)
  const makeEl = rect => ({
    style: {},
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    closest: () => null,
    getBoundingClientRect: () => ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }),
  });

  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  const savedGetComputedStyle = globalThis.getComputedStyle;
  try {
    const popupTarget = makeEl({ left: 10, top: 48, right: 350, bottom: 418 }); // constrained 370px popup on 760px screen
    const tallCardRect = { left: 0, top: 0, right: 336, bottom: 250 };
    const tightTallCardRect = { left: 0, top: 0, right: 336, bottom: 400 };
    let activeCardRect = tallCardRect;

    const cardEl = {
      style: {},
      getBoundingClientRect: () => ({
        ...activeCardRect,
        width: activeCardRect.right - activeCardRect.left,
        height: activeCardRect.bottom - activeCardRect.top,
      }),
    };
    const els = {
      overlayEl: makeEl({ left: 0, top: 0, right: 360, bottom: 760 }),
      backdropEl: makeEl({ left: 0, top: 0, right: 360, bottom: 760 }),
      spotlightEl: makeEl({ left: 0, top: 0, right: 0, bottom: 0 }),
      cardEl,
    };

    globalThis.window = { innerWidth: 360, innerHeight: 760 };
    globalThis.document = {
      documentElement: { clientWidth: 360, clientHeight: 760 },
      querySelector: sel => (sel === '#wallpaper-popup' ? popupTarget : null),
    };
    globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });

    const { positionCardAndSpotlight } = await import('../js/popup/tutorial/overlay.js');

    // Case 1: Normal constrained popup (slide 13/14): card fits cleanly below spotlight without overlap
    activeCardRect = tallCardRect;
    positionCardAndSpotlight(els, { targets: ['#wallpaper-popup'] });
    const cardTop1 = parseFloat(cardEl.style.top);
    const spotBottom1 = parseFloat(els.spotlightEl.style.top) + parseFloat(els.spotlightEl.style.height);
    assert.ok(cardTop1 >= spotBottom1, `Expected cardTop (${cardTop1}) >= spotBottom (${spotBottom1})`);

    // Case 2: Tight vertical band where natural card height > remaining space below spotlight:
    // card must still stay below spotlight with constrained maxHeight rather than covering popup!
    activeCardRect = tightTallCardRect;
    positionCardAndSpotlight(els, { targets: ['#wallpaper-popup'] });
    const cardTop2 = parseFloat(cardEl.style.top);
    assert.ok(cardTop2 >= spotBottom1, `Expected card to sit below spotlight even on tight screens (cardTop=${cardTop2}, spotBottom=${spotBottom1})`);
    assert.ok(parseFloat(cardEl.style.maxHeight) >= 120, 'Expected constrained card maxHeight when band is tight');
  } finally {
    globalThis.window = savedWindow;
    globalThis.document = savedDocument;
    globalThis.getComputedStyle = savedGetComputedStyle;
  }
});

test('Android Web-mode BusyTeX runtime bridge, 404 fallback, MIME types, and WebView iframe guards are in place', () => {
  const mainActivityJava = fs.readFileSync(
    path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'etherealspectrum', 'mathglass', 'MainActivity.java'),
    'utf8'
  );

  // Runtime bridge must run on all override-enabled forum pages BEFORE overrideJs
  const bridgeCheckIdx = mainActivityJava.indexOf('if (overrideEnabled || isReply)');
  const bridgeEvalIdx = mainActivityJava.indexOf('view.evaluateJavascript(buildInlineRuntimeBridgeJs(), null);');
  const overrideEvalIdx = mainActivityJava.indexOf('if (!overrideJs.isEmpty())');
  assert.ok(bridgeCheckIdx !== -1 && bridgeEvalIdx !== -1 && overrideEvalIdx !== -1);
  assert.ok(bridgeCheckIdx < bridgeEvalIdx && bridgeEvalIdx < overrideEvalIdx, 'buildInlineRuntimeBridgeJs must run before overrideJs on forum pages');

  // MIME types & synthetic 404 response with CORS header for missing local chunks (allows remote GitHub fallback)
  assert.ok(mainActivityJava.includes('lower.endsWith(".wasm")'));
  assert.ok(mainActivityJava.includes('"application/wasm"'));
  assert.ok(mainActivityJava.includes('lower.endsWith(".data")'));
  assert.ok(mainActivityJava.includes('404,\n                "Not Found"'));

  const texlyreJs = fs.readFileSync(path.join(ROOT, 'lib', 'busytex', 'texlyre-busytex.js'), 'utf8');
  assert.ok(/async function ensureCacheVersion\(\) \{\s*try \{/.test(texlyreJs));
  assert.ok(/try \{\s*return await navigator\.locks\.request/.test(texlyreJs));

  const overrideJs = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-latex-override.js'), 'utf8');
  assert.ok(overrideJs.includes('if (!runnerLoadFailed) return runnerFrame;'));

  assert.ok(fs.existsSync(path.join(ROOT, 'busytex-runner.html')));
});

test('Android tutorial click-through keeps popups open and focuses targets on slides 9, 10, 13, 14 (and syncs mobile/www)', async () => {
  for (const rel of ['index.js', 'overlay.js', 'steps.js', 'dataset-chooser.js', 'presets.js']) {
    const rootSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'tutorial', rel), 'utf8');
    const mobileSrc = fs.readFileSync(path.join(ROOT, 'mobile', 'www', 'js', 'popup', 'tutorial', rel), 'utf8');
    assert.equal(mobileSrc, rootSrc, `mobile/www/js/popup/tutorial/${rel} must stay synced with root`);
  }

  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  const savedLocation = globalThis.location;
  const savedGetComputedStyle = globalThis.getComputedStyle;
  const savedRaf = globalThis.requestAnimationFrame;
  const savedCancelRaf = globalThis.cancelAnimationFrame;
  const savedInnerWidth = globalThis.innerWidth;
  const savedInnerHeight = globalThis.innerHeight;
  const savedLocalStorage = globalThis.localStorage;

  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach(c => this._set.add(c)); }
    remove(...cls) { cls.forEach(c => this._set.delete(c)); }
    contains(c) { return this._set.has(c); }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) { this._set.delete(c); return false; }
        this._set.add(c); return true;
      }
      if (force) this._set.add(c); else this._set.delete(c);
      return Boolean(force);
    }
  }

  class MockEl {
    constructor(tag = 'div', id = '', classes = []) {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.classList = new MockClassList(this);
      classes.forEach(c => this.classList.add(c));
      this.style = {
        setProperty(k, v) { this[k] = String(v); },
        removeProperty(k) { delete this[k]; },
      };
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.listeners = new Map();
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.scrollWidth = 0;
      this.clientWidth = 360;
      this.scrollHeight = 0;
      this.clientHeight = 0;
      this.offsetLeft = 0;
      this.offsetWidth = 34;
      this._rect = { left: 0, top: 0, right: 0, bottom: 0 };
      this._innerHTML = '';
    }
    get className() { return [...this.classList._set].join(' '); }
    set className(v) {
      this.classList._set = new Set(String(v || '').split(/\s+/).filter(Boolean));
    }
    querySelector(sel) { return findFirst(this, sel); }
    querySelectorAll(sel) { return findAll(this, sel); }
    get isConnected() { return this.parentNode !== null || this === doc.body || this === doc.documentElement; }
    setAttribute(k, v) {
      this.attributes.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentNode = this;
        this.children.push(n);
      }
    }
    appendChild(n) {
      this.append(n);
      return n;
    }
    scrollIntoView() {}
    focus() {}
    insertBefore(n, ref) {
      n.parentNode = this;
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, n);
      else this.children.push(n);
    }
    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter(c => c !== this);
        this.parentNode = null;
      }
    }
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchesSel(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter(f => f !== fn));
    }
    dispatchClick() {
      const path = [];
      let cur = this;
      while (cur) { path.push(cur); cur = cur.parentNode; }
      path.push(doc);
      let stopped = false;
      const evt = {
        type: 'click',
        target: this,
        stopPropagation() { stopped = true; },
        preventDefault() {},
      };
      for (const node of path) {
        if (stopped) break;
        const fns = (node.listeners?.get('click') || []).slice();
        for (const fn of fns) fn(evt);
      }
    }
    set innerHTML(html) {
      this._innerHTML = String(html);
      this.children = [];
      for (const id of ['mg-tut-close-x', 'mg-tut-skip', 'mg-tut-prev', 'mg-tut-next']) {
        if (this._innerHTML.includes(`id="${id}"`)) {
          const btn = new MockEl('button', id);
          this.append(btn);
        }
      }
    }
    get innerHTML() { return this._innerHTML; }
    getBoundingClientRect() {
      if (typeof this._rectFn === 'function') return this._rectFn();
      const r = this._rect;
      return { ...r, width: r.right - r.left, height: r.bottom - r.top };
    }
  }

  function matchesSel(el, sel) {
    if (!el || !sel) return false;
    return sel.split(',').some(part => {
      const s = part.trim();
      if (s.startsWith('#')) return el.id === s.slice(1);
      if (s.startsWith('.')) return el.classList?.contains(s.slice(1));
      return el.tagName?.toLowerCase() === s.toLowerCase();
    });
  }

  function findFirst(root, sel) {
    for (const child of root.children) {
      if (matchesSel(child, sel)) return child;
      const deep = findFirst(child, sel);
      if (deep) return deep;
    }
    return null;
  }

  function findAll(root, sel, out = []) {
    for (const child of root.children) {
      if (matchesSel(child, sel)) out.push(child);
      findAll(child, sel, out);
    }
    return out;
  }

  const doc = {
    documentElement: new MockEl('html'),
    body: new MockEl('body'),
    listeners: new Map(),
    createElement: tag => new MockEl(tag),
    querySelector: sel => findFirst(doc.body, sel),
    querySelectorAll: sel => findAll(doc.body, sel),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter(f => f !== fn));
    },
  };
  doc.documentElement.clientWidth = 360;
  doc.documentElement.clientHeight = 740;
  doc.documentElement.setAttribute('data-mobile', 'true');
  doc.documentElement.append(doc.body);

  // Build Android header & popups matching popup.html + main.js
  const header = new MockEl('div', '', ['standalone-header']);
  header.scrollWidth = 520;
  header.clientWidth = 360;
  header._rect = { left: 0, top: 0, right: 360, bottom: 40 };

  const makeHeaderBtn = (id, offsetLeft) => {
    const b = new MockEl('button', id, ['preview-toggle']);
    b.offsetLeft = offsetLeft;
    b.offsetWidth = 34;
    b._rectFn = () => ({
      left: offsetLeft - header.scrollLeft,
      top: 4,
      right: offsetLeft + 34 - header.scrollLeft,
      bottom: 36,
      width: 34,
      height: 32,
    });
    return b;
  };

  const settingsToggle = makeHeaderBtn('settings-toggle', 12);
  const recentToggle = makeHeaderBtn('recent-toggle', 92);
  const wallpaperToggle = makeHeaderBtn('wallpaper-toggle', 390);
  const musicToggle = makeHeaderBtn('music-toggle', 432);
  const tutorialToggle = makeHeaderBtn('tutorial-toggle', 474);
  header.append(settingsToggle, recentToggle, wallpaperToggle, musicToggle, tutorialToggle);

  const settingsPopup = new MockEl('div', 'settings-popup', ['panel-popup']);
  settingsPopup.scrollHeight = 960;
  const engineSwitch = new MockEl('div', 'math-engine-switch');
  const forumToggle = new MockEl('button', 'forum-override-toggle');
  const transferRow = new MockEl('div', 'settings-transfer-row');

  const computePopupBox = (popup, naturalH, naturalW = 320) => {
    const left = parseFloat(popup.style.left);
    const top = parseFloat(popup.style.top);
    const maxH = parseFloat(popup.style.maxHeight);
    const h = Number.isFinite(maxH) ? Math.min(naturalH, maxH) : naturalH;
    popup.clientHeight = h;
    return {
      left: Number.isFinite(left) ? left : 12,
      top: Number.isFinite(top) ? top : 42,
      right: (Number.isFinite(left) ? left : 12) + naturalW,
      bottom: (Number.isFinite(top) ? top : 42) + h,
      width: naturalW,
      height: h,
    };
  };

  settingsPopup._rectFn = () => computePopupBox(settingsPopup, 620, 320);
  const attachChildRect = (child, relTop, h) => {
    child._rectFn = () => {
      const pr = settingsPopup.getBoundingClientRect();
      const top = pr.top + relTop - settingsPopup.scrollTop;
      return { left: pr.left + 12, top, right: pr.right - 12, bottom: top + h, width: pr.width - 24, height: h };
    };
  };
  attachChildRect(engineSwitch, 36, 92);
  attachChildRect(forumToggle, 140, 38);
  attachChildRect(transferRow, 720, 40);
  settingsPopup.append(engineSwitch, forumToggle, transferRow);

  const wallpaperPopup = new MockEl('div', 'wallpaper-popup', ['panel-popup', 'mg-wp-popup']);
  wallpaperPopup.scrollHeight = 460;
  wallpaperPopup._rectFn = () => computePopupBox(wallpaperPopup, 460, 330);

  const musicPopup = new MockEl('div', 'music-popup', ['panel-popup', 'mg-music-popup']);
  musicPopup.scrollHeight = 440;
  musicPopup._rectFn = () => computePopupBox(musicPopup, 440, 316);

  const recentPopup = new MockEl('div', 'recent-popup', ['panel-popup']);
  const panelPopup = new MockEl('div', 'panel-popup', ['panel-popup']);

  doc.body.append(header, settingsPopup, recentPopup, panelPopup, wallpaperPopup, musicPopup);

  const win = {
    innerWidth: 360,
    innerHeight: 740,
    MathGlassAndroid: { openForumBrowser() {} },
    document: doc,
    parent: null,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      this.listeners.set(type, list.filter(f => f !== fn));
    },
    focus() {},
    __getEditorViewMode: () => 'split',
    __getNotepadViewMode: () => 'split',
    __setNotepadOpen: open => doc.body.classList.toggle('notepad-open', Boolean(open)),
    __renderPreview: () => {},
    __renderHybridPreview: () => {},
    __focusActiveEditor: () => {},
  };
  win.parent = win;

  const storeMap = new Map();
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.location = { protocol: 'capacitor:', search: '' };
  globalThis.innerWidth = 360;
  globalThis.innerHeight = 740;
  globalThis.localStorage = {
    getItem: k => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => storeMap.set(k, String(v)),
    removeItem: k => storeMap.delete(k),
  };
  globalThis.getComputedStyle = el => ({
    display: (el.classList?.contains('panel-popup') && !el.classList.contains('active')) ? 'none' : 'block',
    visibility: 'visible',
    opacity: '1',
  });
  globalThis.requestAnimationFrame = cb => { cb(); return 1; };
  globalThis.cancelAnimationFrame = () => {};

  const ac = new AbortController();
  try {
    const toolbarPopups = await import('../js/popup/toolbar/popups.js');
    const wallpaperMod = await import('../js/popup/wallpaper/index.js');
    const musicUiMod = await import('../js/popup/music/ui.js');
    const tutorialMod = await import('../js/popup/tutorial/index.js');

    // Bind real outside-click listeners & window bridges exactly as main.js does
    toolbarPopups.bind(ac);
    await wallpaperMod.init(ac);
    musicUiMod.bindPopupDomEvents(ac.signal);
    win.__toggleMusicFromPanel = musicUiMod.toggleMusicFromPanel;
    win.__isMusicPopupOpen = musicUiMod.isMusicPopupOpen;
    win.__closeMusicPopup = musicUiMod.closeMusicPopup;

    tutorialMod.init(ac);

    tutorialMod.openTutorial(true);
    assert.equal(tutorialMod.isTutorialOpen(), true);

    const card = doc.querySelector('.mg-tut-card');
    const spotlight = doc.querySelector('.mg-tut-spotlight');
    const clickNext = () => doc.querySelector('#mg-tut-next').dispatchClick();
    const clickPrev = () => doc.querySelector('#mg-tut-prev').dispatchClick();

    // Advance by clicking #mg-tut-next through slides 1 -> 9 (8 clicks)
    for (let i = 0; i < 8; i++) clickNext();

    // Slide 9: settings-engines
    assert.ok(card.innerHTML.includes('Οδηγός 9 /'), 'Must reach slide 9');
    assert.equal(settingsPopup.classList.contains('active'), true, 'Slide 9 must keep #settings-popup open on click');
    assert.equal(spotlight.style.display, 'block', 'Slide 9 must spotlight engines + forum toggle');
    assert.ok(parseFloat(spotlight.style.height) > 40, 'Slide 9 spotlight height must be visible');

    // Slide 10: settings-transfer
    clickNext();
    assert.ok(card.innerHTML.includes('Οδηγός 10 /'), 'Must reach slide 10');
    assert.equal(settingsPopup.classList.contains('active'), true, 'Slide 10 must keep #settings-popup open on click');
    assert.ok(settingsPopup.scrollTop > 0, 'Slide 10 must scroll #settings-popup down to #settings-transfer-row');
    assert.equal(spotlight.style.display, 'block', 'Slide 10 must spotlight #settings-transfer-row');

    // Slide 11 -> 12 -> 13 (wallpaper-background)
    clickNext();
    assert.equal(settingsPopup.classList.contains('active'), false, 'Leaving settings slide must close #settings-popup');
    clickNext();
    clickNext();
    assert.ok(card.innerHTML.includes('Οδηγός 13 /'), 'Must reach slide 13');
    assert.equal(wallpaperPopup.classList.contains('active'), true, 'Slide 13 must keep #wallpaper-popup open on click');
    assert.ok(header.scrollLeft > 0, 'Slide 13 must scroll #wallpaper-toggle into view on mobile header');
    assert.equal(spotlight.style.display, 'block', 'Slide 13 must spotlight #wallpaper-popup');
    assert.ok(parseFloat(card.style.top) >= parseFloat(spotlight.style.top) + parseFloat(spotlight.style.height), 'Slide 13 card must not overlap spotlight');

    // Slide 14: ambient-music
    clickNext();
    assert.ok(card.innerHTML.includes('Οδηγός 14 /'), 'Must reach slide 14');
    assert.equal(musicPopup.classList.contains('active'), true, 'Slide 14 must keep #music-popup open on click');
    assert.equal(wallpaperPopup.classList.contains('active'), false, 'Slide 14 must close #wallpaper-popup');
    assert.equal(spotlight.style.display, 'block', 'Slide 14 must spotlight #music-popup');
    assert.ok(parseFloat(card.style.top) >= parseFloat(spotlight.style.top) + parseFloat(spotlight.style.height), 'Slide 14 card must not overlap spotlight');

    // Navigating backwards with #mg-tut-prev back to slide 13 must also reopen #wallpaper-popup cleanly
    clickPrev();
    assert.ok(card.innerHTML.includes('Οδηγός 13 /'));
    assert.equal(wallpaperPopup.classList.contains('active'), true, 'Prev to slide 13 must keep #wallpaper-popup open on click');

    tutorialMod.closeTutorial(false);
  } finally {
    ac.abort();
    globalThis.window = savedWindow;
    globalThis.document = savedDocument;
    globalThis.location = savedLocation;
    globalThis.innerWidth = savedInnerWidth;
    globalThis.innerHeight = savedInnerHeight;
    globalThis.localStorage = savedLocalStorage;
    globalThis.getComputedStyle = savedGetComputedStyle;
    globalThis.requestAnimationFrame = savedRaf;
    globalThis.cancelAnimationFrame = savedCancelRaf;
  }
});
