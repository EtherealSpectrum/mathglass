import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Wallpaper adaptive ink polarity works below 90% and yields to behind-panel backdrop at 90%–100%', async () => {
  const {
    computeWallpaperAdaptivePolarity,
    setWallpaperAdaptiveState,
    applyAdaptiveInk,
    onTransparencyLevelChange,
  } = await import('../js/popup/settings/adaptive-theme.js');

  // Even at 0% transparency, active wallpaper is immediately visible -> adaptive ink runs
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.95, dim: 0, transparencyLevel: 0 }), 'dark');
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.15, dim: 0, transparencyLevel: 0 }), 'light');

  // Bright wallpaper below 90% -> dark ink (paired with light glass)
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 10, transparencyLevel: 45 }), 'dark');
  // At >= 90% transparency, wallpaper adaptive polarity yields null so behind-panel backdrop drives contrast
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 10, transparencyLevel: 90 }), null);
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 10, transparencyLevel: 100 }), null);

  // Heavy dimming darkens effective luminance below threshold -> switches to light ink
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 75, transparencyLevel: 45 }), 'light');

  // Dark wallpaper -> light ink
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.15, dim: 15, transparencyLevel: 45 }), 'light');

  // Hysteresis avoids flicker in mid-band [0.38, 0.45]
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.42, dim: 0, transparencyLevel: 60, prevPolarity: 'dark' }), 'dark');
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.42, dim: 0, transparencyLevel: 60, prevPolarity: 'light' }), 'light');

  // Turning off adaptiveInk below 90% disables override
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 0, transparencyLevel: 0, enabled: false }), null);
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 0, transparencyLevel: 45, enabled: false }), null);
  assert.equal(computeWallpaperAdaptivePolarity({ avgLum: 0.9, dim: 0, transparencyLevel: 95, enabled: false }), null);

  // Runtime DOM test: dark wallpaper (lum 0.1) at 95% transparency over bright webpage -> dark ink ('dark') wins!
  const attrs = new Map([['data-transparent', 'true'], ['data-theme', 'dark']]);
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.window = { ...prevWin };
  globalThis.document = {
    documentElement: {
      style: { getPropertyValue: () => '0.05' },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
    },
    body: { classList: { contains: () => false } },
    querySelector: () => null,
  };
  try {
    onTransparencyLevelChange(40);
    setWallpaperAdaptiveState({ active: true, enabled: true, avgLum: 0.1, dim: 0 });
    assert.equal(attrs.get('data-adaptive-ink'), 'light');

    onTransparencyLevelChange(95);
    applyAdaptiveInk({ active: true, polarity: 'dark', source: 'pixel' });
    assert.equal(attrs.get('data-adaptive-ink'), 'dark');
    assert.equal(attrs.get('data-theme'), 'light');
  } finally {
    setWallpaperAdaptiveState({ active: false });
    onTransparencyLevelChange(35);
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Wallpaper helpers compute pixel luminance, validate files/settings, and bundle 5 built-in presets', async () => {
  const {
    BUILTIN_WALLPAPERS,
    isAcceptedImageFile,
    normalizeFitMode,
    normalizeDim,
    normalizeWpBlur,
    computeLuminanceFromRgba,
  } = await import('../js/popup/wallpaper/index.js');

  assert.equal(BUILTIN_WALLPAPERS.length, 5);
  for (const wp of BUILTIN_WALLPAPERS) {
    assert.equal(wp.isPreset, true);
    const rootFile = path.join(ROOT, wp.src);
    const desktopFile = path.join(ROOT, 'desktop', '.bundle', 'web', wp.src);
    const mobileFile = path.join(ROOT, 'mobile', 'www', wp.src);
    assert.ok(fs.existsSync(rootFile), `Expected built-in wallpaper at ${rootFile}`);
    assert.ok(fs.statSync(rootFile).size > 50000);
    assert.ok(fs.readFileSync(desktopFile).equals(fs.readFileSync(rootFile)), `desktop bundle out of sync for ${wp.src}`);
    assert.ok(fs.readFileSync(mobileFile).equals(fs.readFileSync(rootFile)), `mobile bundle out of sync for ${wp.src}`);
  }

  assert.equal(isAcceptedImageFile({ name: 'bg.webp', type: 'image/webp' }), true);
  assert.equal(isAcceptedImageFile({ name: 'space.avif', type: '' }), true);
  assert.equal(isAcceptedImageFile({ name: 'song.mp3', type: 'audio/mpeg' }), false);

  assert.equal(normalizeFitMode('contain'), 'contain');
  assert.equal(normalizeFitMode('bogus'), 'cover');
  assert.equal(normalizeDim(120), 85);
  assert.equal(normalizeDim(-5), 0);
  assert.equal(normalizeWpBlur(40), 24);

  // Pure white RGBA -> ~1.0, Pure black RGBA -> ~0.0
  const white = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
  const black = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 255]);
  assert.ok(computeLuminanceFromRgba(white) > 0.99);
  assert.ok(computeLuminanceFromRgba(black) < 0.01);
});

test('Wallpaper UI, CSS opacity/glass variables, shortcuts, and media-store are wired', async () => {
  const mediaStore = await import('../js/core/media-store.js');
  for (const fn of [
    'listCustomTracks',
    'saveCustomTrack',
    'deleteCustomTrack',
    'listWallpapers',
    'saveWallpaperRecord',
    'deleteWallpaperRecord',
  ]) {
    assert.equal(typeof mediaStore[fn], 'function');
  }

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  for (const id of [
    'wallpaper-popup',
    'wallpaper-upload-btn',
    'wallpaper-clear-btn',
    'wallpaper-file-input',
    'wallpaper-gallery',
    'wallpaper-fit-seg',
    'wallpaper-dim-slider',
    'wallpaper-blur-row',
    'wallpaper-blur-slider',
    'blur-level-slider',
  ]) {
    assert.ok(popupHtml.includes(`id="${id}"`), `Expected #${id} in popup.html`);
  }
  const wpPopupSection = popupHtml.slice(popupHtml.indexOf('id="wallpaper-popup"'), popupHtml.indexOf('id="matrix-modal"'));
  assert.ok(
    wpPopupSection.indexOf('id="wallpaper-dim-slider"') < wpPopupSection.indexOf('id="wallpaper-blur-slider"'),
    'Expected #wallpaper-blur-slider below #wallpaper-dim-slider inside #wallpaper-popup'
  );
  for (const removedId of [
    'wallpaper-transparency-slider',
    'wallpaper-adaptive-toggle',
    'settings-wallpaper-upload-btn',
    'settings-wallpaper-clear-btn',
    'settings-wallpaper-adaptive-toggle',
  ]) {
    assert.ok(!popupHtml.includes(`id="${removedId}"`), `Expected #${removedId} to be removed from popup.html`);
  }

  const addCss = fs.readFileSync(path.join(ROOT, 'css', 'wallpaper.css'), 'utf8');
  assert.ok(addCss.includes('.mg-wp-inline-blur-row {\n  display: none;\n}'));
  assert.ok(addCss.includes('html[data-inline="true"] .mg-wp-inline-blur-row {\n  display: flex;\n}'));
  const v350Css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  assert.ok(v350Css.includes('html[data-inline="true"] #settings-popup .settings-blur-row'));

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('id="wallpaper-toggle"'));
  assert.ok(mainSrc.includes('wallpaper.init(ac)'));

  const visualsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'visuals.js'), 'utf8');
  assert.ok(visualsSrc.includes('--wp-panel-alpha'));
  assert.ok(visualsSrc.includes('--mg-wp-opacity'));
  assert.ok(visualsSrc.includes('!isInlineMode() && root.style.getPropertyValue(\'--mg-wp-active-blur\')'));

  assert.ok(addCss.includes('opacity: var(--mg-wp-opacity, 1);'));
  assert.ok(addCss.includes(':root[data-custom-wallpaper="true"] .preview-outer'));

  const patchCss = fs.readFileSync(path.join(ROOT, 'css', 'blur-and-phpbb-patch.css'), 'utf8');
  assert.ok(patchCss.includes('[data-custom-wallpaper="true"]'));

  const dispatchSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'dispatch.js'), 'utf8');
  assert.ok(dispatchSrc.includes('window.__toggleWallpaperPopup?.()'));

  const shortcutsIndexSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'index.js'), 'utf8');
  assert.ok(shortcutsIndexSrc.includes('#wallpaper-popup'));
});

test('Active wallpaper locks #theme-toggle and blocks manual/Alt+T theme changes below 90% transparency', async () => {
  const {
    state,
    isThemeLocked,
    isTransparencyThemeLocked,
    isWallpaperThemeLocked,
    setWallpaperAdaptiveState,
    applyTheme,
  } = await import('../js/popup/settings/index.js');
  const { onTransparencyLevelChange } = await import('../js/popup/settings/adaptive-theme.js');
  const { handleAltShortcuts } = await import('../js/popup/shortcuts/dispatch.js');

  const attrs = new Map([['data-transparent', 'true'], ['data-theme', 'dark']]);
  const themeBtnAttrs = new Map();
  const themeBtn = {
    hidden: false,
    disabled: false,
    title: 'Εναλλαγή θέματος (Alt+T)',
    setAttribute: (k, v) => themeBtnAttrs.set(k, String(v)),
    getAttribute: k => themeBtnAttrs.get(k) ?? null,
  };
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLoc = globalThis.location;
  const prevManualTheme = state.manualTheme;
  globalThis.window = { ...prevWin };
  globalThis.location = { search: '', protocol: 'https:' };
  globalThis.document = {
    documentElement: {
      style: { getPropertyValue: () => '0.6' },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
    },
    body: { classList: { contains: () => false } },
    querySelector: sel => (sel === '#theme-toggle' ? themeBtn : null),
  };

  try {
    state.manualTheme = 'dark';
    onTransparencyLevelChange(40);
    setWallpaperAdaptiveState({ active: false });
    assert.equal(isThemeLocked(), false);
    assert.equal(isWallpaperThemeLocked(), false);
    assert.equal(themeBtn.disabled, false);

    // Activate dark wallpaper -> auto light ink (dark theme) and locked theme toggle
    setWallpaperAdaptiveState({ active: true, enabled: true, avgLum: 0.1, dim: 0 });
    assert.equal(isTransparencyThemeLocked(), false);
    assert.equal(isWallpaperThemeLocked(), true);
    assert.equal(isThemeLocked(), true);
    assert.equal(attrs.get('data-theme-locked'), 'true');
    assert.equal(themeBtn.disabled, true);
    assert.equal(themeBtnAttrs.get('aria-disabled'), 'true');
    assert.match(themeBtn.title, /ταπετσαρία/);

    // Manual applyTheme and Alt+T must be blocked while wallpaper is active
    applyTheme('light', false);
    assert.equal(attrs.get('data-theme'), 'dark');
    assert.equal(state.manualTheme, 'dark');

    let focusScheduled = false;
    const handled = handleAltShortcuts(
      { code: 'KeyT', preventDefault() {} },
      false,
      false,
      () => { focusScheduled = true; }
    );
    assert.equal(handled, true);
    assert.equal(focusScheduled, false);
    assert.equal(attrs.get('data-theme'), 'dark');

    // Raising transparency to 95% switches lock reason to 90%–100%, lowering to 40% keeps wallpaper lock
    onTransparencyLevelChange(95);
    assert.equal(isThemeLocked(), true);
    assert.match(themeBtn.title, /90%–100%/);

    onTransparencyLevelChange(40);
    assert.equal(isThemeLocked(), true);
    assert.equal(themeBtn.disabled, true);
    assert.match(themeBtn.title, /ταπετσαρία/);

    // Clearing wallpaper below 90% unlocks #theme-toggle and restores manualTheme
    setWallpaperAdaptiveState({ active: false });
    assert.equal(isThemeLocked(), false);
    assert.equal(isWallpaperThemeLocked(), false);
    assert.equal(attrs.has('data-theme-locked'), false);
    assert.equal(themeBtn.disabled, false);
    assert.equal(themeBtnAttrs.get('aria-disabled'), 'false');
    assert.equal(attrs.get('data-theme'), 'dark');

    // Now Alt+T works again
    const handledUnlocked = handleAltShortcuts(
      { code: 'KeyT', preventDefault() {} },
      false,
      false,
      () => { focusScheduled = true; }
    );
    assert.equal(handledUnlocked, true);
    assert.equal(focusScheduled, true);
    assert.equal(attrs.get('data-theme'), 'light');
  } finally {
    setWallpaperAdaptiveState({ active: false });
    onTransparencyLevelChange(35);
    state.manualTheme = prevManualTheme;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.location = prevLoc;
  }

  const floatingSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  assert.ok(floatingSrc.includes('const isThemeLocked = () => transparency >= 90 || wallpaperActive;'));
  assert.ok(floatingSrc.includes('if (wallpaperActive !== prevWallpaperActive)'));
});

test('notifyPopupState emits effectiveTheme and notepad notifyState preserves wallpaper state', async () => {
  const { setWallpaperAdaptiveState, onTransparencyLevelChange } = await import('../js/popup/settings/adaptive-theme.js');
  const { notifyState } = await import('../js/popup/notepad/view-mode.js');

  const posted = [];
  const attrs = new Map([
    ['data-transparent', 'true'],
    ['data-theme', 'dark'],
    ['data-custom-wallpaper', 'true'],
  ]);
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  globalThis.window = {
    ...prevWin,
    parent: { postMessage: msg => posted.push(msg) },
  };
  globalThis.document = {
    documentElement: {
      style: { getPropertyValue: () => '0.65' },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
    },
    body: { classList: { contains: () => false } },
    querySelector: sel => (sel === '#wallpaper-toggle' ? { classList: { contains: () => true } } : null),
  };

  try {
    onTransparencyLevelChange(35);
    posted.length = 0;

    // Bright wallpaper with low dim -> light theme, dark adaptive ink
    setWallpaperAdaptiveState({ active: true, enabled: true, avgLum: 0.85, dim: 0 });
    assert.ok(posted.length >= 1);
    const lightMsg = posted.at(-1);
    assert.equal(lightMsg.wallpaperActive, true);
    assert.equal(lightMsg.effectiveTheme, 'light');
    assert.equal(lightMsg.adaptiveInk, 'dark');
    assert.equal(lightMsg.themeLocked, true);

    // Increase dim -> dark theme, light adaptive ink
    posted.length = 0;
    setWallpaperAdaptiveState({ active: true, enabled: true, avgLum: 0.85, dim: 75 });
    assert.ok(posted.length >= 1);
    const darkMsg = posted.at(-1);
    assert.equal(darkMsg.wallpaperActive, true);
    assert.equal(darkMsg.effectiveTheme, 'dark');
    assert.equal(darkMsg.adaptiveInk, 'light');
    assert.equal(darkMsg.themeLocked, true);

    // Notepad notifyState() must still preserve wallpaperActive & effectiveTheme
    posted.length = 0;
    notifyState();
    assert.equal(posted.length, 1);
    assert.equal(posted[0].wallpaperActive, true);
    assert.equal(posted[0].effectiveTheme, 'dark');
  } finally {
    setWallpaperAdaptiveState({ active: false });
    onTransparencyLevelChange(35);
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Floating panel header bar and theme icon update dynamically when wallpaper dim changes effectiveTheme', async () => {
  const vm = await import('node:vm');
  const floatingSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');

  const createMockElement = (tag = 'div') => {
    const attrs = new Map();
    const classes = new Set();
    const children = [];
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      type: '',
      min: '',
      max: '',
      step: '',
      value: '',
      title: '',
      disabled: false,
      hidden: false,
      textContent: '',
      innerHTML: '',
      src: '',
      tabIndex: 0,
      allowFullscreen: false,
      offsetLeft: 0,
      offsetTop: 0,
      offsetWidth: 900,
      offsetHeight: 620,
      scrollWidth: 440,
      style: {
        setProperty: (k, v) => { el.style[k] = v; },
        getPropertyValue: k => el.style[k] || '',
      },
      children,
      contentWindow: { postMessage() {} },
      classList: {
        add: (...cls) => cls.forEach(c => classes.add(c)),
        remove: (...cls) => cls.forEach(c => classes.delete(c)),
        toggle: (c, force) => {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains: c => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
      append: (...nodes) => children.push(...nodes),
      appendChild: node => { children.push(node); return node; },
      remove: () => {},
      focus: () => {},
      closest: () => null,
      contains: target => target === el || children.some(c => c === target || c.contains?.(target)),
      querySelector: sel => {
        if (sel.startsWith('#')) {
          const want = sel.slice(1);
          for (const c of children) {
            if (c.id === want) return c;
            const nested = c.querySelector?.(sel);
            if (nested) return nested;
          }
        }
        return null;
      },
      getBoundingClientRect: () => ({ left: 10, top: 10, right: 910, bottom: 630, width: 900, height: 620 }),
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener: (ev, fn) => {
        const list = listeners.get(ev);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      click: () => {
        for (const fn of listeners.get('click') || []) fn({ stopPropagation() {}, preventDefault() {}, target: el });
      },
    };
    return el;
  };

  const windowListeners = new Map();
  const rootEl = createMockElement('html');
  rootEl.clientWidth = 1280;
  rootEl.clientHeight = 800;
  const headEl = createMockElement('head');
  const bodyEl = createMockElement('body');

  const doc = {
    documentElement: rootEl,
    head: headEl,
    body: bodyEl,
    activeElement: bodyEl,
    hidden: false,
    scrollingElement: rootEl,
    createElement: tag => createMockElement(tag),
    getElementById: id => {
      for (const container of [headEl, bodyEl]) {
        for (const c of container.children) {
          if (c.id === id) return c;
        }
      }
      return null;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    elementsFromPoint: () => [],
  };

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    scrollX: 0,
    scrollY: 0,
    addEventListener: (ev, fn) => {
      if (!windowListeners.has(ev)) windowListeners.set(ev, []);
      windowListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = windowListeners.get(ev);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    matchMedia: () => ({ matches: false }),
  };

  const sandbox = {
    window: win,
    document: doc,
    scrollX: 0,
    scrollY: 0,
    innerWidth: 1280,
    innerHeight: 800,
    chrome: {
      storage: { local: { get: (_keys, cb) => cb({ latex_theme: 'dark', latex_transparency_level: 35 }), set() {}, remove() {} } },
      runtime: { getURL: p => p },
    },
    getComputedStyle: () => ({ colorScheme: 'normal', opacity: '1', backgroundColor: 'transparent', backgroundImage: 'none', display: 'block', visibility: 'visible' }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    Number,
    Boolean,
    String,
    Object,
    Array,
    Infinity,
    performance,
  };
  vm.runInNewContext(floatingSrc, sandbox);

  const wrapper = doc.getElementById('latex-editor-floating-panel');
  assert.ok(wrapper, 'Floating panel wrapper should be mounted');
  // wrapper children: [backdropLayer, handle, iframe, resizeHandle]
  const handle = wrapper.children[1];
  const iframe = wrapper.children[2];
  // handle children: [titleSpan, controlsGroup, tutOverlay]
  const controlsGroup = handle.children[1];
  // btnTheme is index 10 in controlsGroup
  const btnTheme = controlsGroup.children[10];

  const emitPopupState = payload => {
    for (const fn of windowListeners.get('message') || []) {
      fn({ source: iframe.contentWindow, data: { type: 'latex-panel-popup-state', ...payload } });
    }
  };

  // Initially dark theme, sun icon, dark header
  assert.equal(wrapper.getAttribute('data-theme'), 'dark');
  assert.equal(handle.style.background, '#13151b');
  assert.equal(handle.style.color, '#f1f4f9');
  assert.ok(btnTheme.innerHTML.includes('M12 2v2'), 'Expected sun icon initially');
  assert.equal(btnTheme.disabled, false);

  // Activate wallpaper at low dim -> switches inner iframe to light theme -> header & moon icon must update
  emitPopupState({ wallpaperActive: true, effectiveTheme: 'light' });
  assert.equal(wrapper.getAttribute('data-theme'), 'light');
  assert.equal(wrapper.getAttribute('data-theme-locked'), 'true');
  assert.equal(handle.style.background, '#e3e6eb');
  assert.equal(handle.style.color, '#111318');
  assert.ok(btnTheme.innerHTML.includes('M21 12.79'), 'Expected moon icon when wallpaper switches to light theme');
  assert.equal(btnTheme.disabled, true);

  // Raise wallpaper dim -> switches back to dark theme -> header & sun icon must update dynamically
  emitPopupState({ wallpaperActive: true, effectiveTheme: 'dark' });
  assert.equal(wrapper.getAttribute('data-theme'), 'dark');
  assert.equal(wrapper.getAttribute('data-theme-locked'), 'true');
  assert.equal(handle.style.background, '#13151b');
  assert.equal(handle.style.color, '#f1f4f9');
  assert.ok(btnTheme.innerHTML.includes('M12 2v2'), 'Expected sun icon when wallpaper dim switches back to dark theme');
  assert.equal(btnTheme.disabled, true);

  // Deactivate wallpaper -> unlocks theme button and restores manual dark theme
  emitPopupState({ wallpaperActive: false, effectiveTheme: 'dark' });
  assert.equal(wrapper.getAttribute('data-theme'), 'dark');
  assert.equal(wrapper.getAttribute('data-theme-locked'), 'false');
  assert.equal(btnTheme.disabled, false);

  win.__latexPanelCleanup?.();
});

test('Inline panel mounts wallpaper & music buttons, toggles popups, and syncs theme lock + icon on M_POPUP_STATE', async () => {
  const vm = await import('node:vm');
  const inlineSrc = fs.readFileSync(path.join(ROOT, 'js', 'content', 'mathematica-inline.js'), 'utf8');
  const listeners = { window: {}, document: {} };
  const posted = [];
  let iframeContentWin = null;

  const createClassList = el => {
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
  };

  const makeNode = (tag, attrs = {}) => {
    const el = {
      tagName: tag.toUpperCase(),
      id: attrs.id || '',
      className: attrs.className || '',
      name: attrs.name || '',
      value: attrs.value ?? '',
      title: '',
      disabled: false,
      innerHTML: '',
      textContent: attrs.textContent ?? '',
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      attributes: new Map(),
      style: { setProperty() {}, getPropertyValue() { return ''; } },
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
      addEventListener(ev, fn) { (this._listeners[ev] ||= []).push(fn); },
      removeEventListener(ev, fn) { this._listeners[ev] = (this._listeners[ev] || []).filter(f => f !== fn); },
      dispatchEvent(ev) { for (const fn of (this._listeners[ev.type] || [])) fn({ ...ev, target: this }); return true; },
      click() { for (const fn of (this._listeners.click || [])) fn({ stopPropagation() {}, preventDefault() {}, target: this }); },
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
      getBoundingClientRect() { return { left: 100, top: 20, right: 740, bottom: 580, width: 640, height: 560 }; },
      closest() { return null; },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = node => {
          for (const ch of node.children) {
            if (sel.includes('#message-box') && ch.id === 'message-box') out.push(ch);
            else if (sel.includes('#message') && ch.id === 'message') out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    el.classList = createClassList(el);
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

  const doc = {
    readyState: 'complete',
    documentElement: root,
    body,
    activeElement: ta,
    createElement(tag) {
      const node = makeNode(tag);
      if (tag.toLowerCase() === 'iframe') {
        iframeContentWin = { postMessage(msg) { posted.push(msg); } };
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
    innerHeight: 900,
    addEventListener(ev, fn) { (listeners.window[ev] ||= []).push(fn); },
    scrollBy() {},
    emitMessage(data) {
      for (const fn of (listeners.window.message || [])) fn({ data, source: iframeContentWin });
    },
  };
  win.window = win;
  win.document = doc;
  const storageData = { latex_inline_theme: 'dark' };
  const chrome = {
    runtime: { getURL: p => `chrome-extension://ext/${p}` },
    storage: {
      local: {
        get(_k, cb) { cb?.(storageData); },
        set(p) { Object.assign(storageData, p); },
      },
      onChanged: { addListener() {} },
    },
  };
  vm.runInNewContext(inlineSrc, {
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
  });

  const wrapper = doc.getElementById('mathglass-inline-panel');
  const header = wrapper.children[0];
  const controls = header.children[1];
  // [btnSettings, btnRecent, btnNotepad, btnPreview, btnToolbar, btnActions, btnTheme, btnWallpaper, btnMusic, btnTutorial, divider, btnCollapse]
  const btnTheme = controls.children[6];
  const btnWallpaper = controls.children[7];
  const btnMusic = controls.children[8];

  assert.ok(btnWallpaper.title.includes('Ταπετσαρία'), 'Expected wallpaper button in inline header');
  assert.ok(btnMusic.classList.contains('mgi-music-btn'), 'Expected music button in inline header');
  assert.equal(btnTheme.disabled, false);

  posted.length = 0;
  btnWallpaper.click();
  btnMusic.click();
  assert.ok(posted.some(m => m.action === 'toggle-wallpaper'), 'Clicking wallpaper button must message iframe');
  assert.ok(posted.some(m => m.action === 'toggle-music'), 'Clicking music button must message iframe');

  // Wallpaper activates with bright background -> switches inline header to light + locks theme button
  win.emitMessage({ type: 'latex-panel-popup-state', wallpaperActive: true, effectiveTheme: 'light', themeLocked: true, musicPlaying: true });
  assert.equal(wrapper.getAttribute('data-theme'), 'light');
  assert.equal(wrapper.getAttribute('data-theme-locked'), 'true');
  assert.equal(btnTheme.disabled, true);
  assert.ok(btnTheme.innerHTML.includes('M21 12.79'), 'Expected moon icon when wallpaper sets light theme');
  assert.equal(btnWallpaper.classList.contains('mgi-active'), true);
  assert.equal(btnMusic.classList.contains('is-playing'), true);

  // Clicking locked theme button must not override wallpaper theme
  posted.length = 0;
  btnTheme.click();
  assert.equal(posted.some(m => m.action === 'set-theme'), false);
  assert.equal(wrapper.getAttribute('data-theme'), 'light');

  // Deactivating wallpaper restores manual dark theme & unlocks button
  win.emitMessage({ type: 'latex-panel-popup-state', wallpaperActive: false, effectiveTheme: 'dark', themeLocked: false, musicPlaying: false });
  assert.equal(wrapper.getAttribute('data-theme'), 'dark');
  assert.equal(wrapper.getAttribute('data-theme-locked'), 'false');
  assert.equal(btnTheme.disabled, false);
});

test('Web App disables window transparency & Blur button, keeps wallpaper blur under Dimming, and updates tutorial slides 7 & 11', async () => {
  const { isWebAppMode } = await import('../js/core/dom.js');
  const { state } = await import('../js/popup/settings/index.js');
  const { applyTransparency, applyBlur } = await import('../js/popup/settings/visuals.js');
  const { handleAltShortcuts } = await import('../js/popup/shortcuts/dispatch.js');
  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');

  const wpCss = fs.readFileSync(path.join(ROOT, 'css', 'wallpaper.css'), 'utf8');
  assert.ok(wpCss.includes('html[data-web-app="true"] .mg-wp-inline-blur-row {\n  display: flex;\n}'));
  assert.ok(wpCss.includes(':root:not([data-inline="true"]):not([data-web-app="true"]):not([data-mobile="true"])[data-blur="false"] .mg-wallpaper-img'));

  const v350Css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  assert.ok(v350Css.includes('html[data-web-app="true"] .transparency-group'));
  assert.ok(v350Css.includes('html[data-web-app="true"] #blur-toggle'));
  assert.ok(v350Css.includes('html[data-web-app="true"] #settings-popup .settings-blur-row'));

  const mainSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'main.js'), 'utf8');
  assert.ok(mainSrc.includes('const transparencyHtml = isWebApp'));
  assert.ok(mainSrc.includes('const blurBtnHtml = isWebApp'));

  const preInitSrc = fs.readFileSync(path.join(ROOT, 'js', 'pre-init.js'), 'utf8');
  assert.ok(preInitSrc.includes('isWebApp'));
  assert.ok(preInitSrc.includes("root.setAttribute('data-web-app', 'true')"));

  const rendererSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'wallpaper', 'renderer.js'), 'utf8');
  assert.ok(rendererSrc.includes('if (isInlineEmbedded() || isWebAppMode() || isMobileAppMode())'));

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLoc = globalThis.location;
  const prevBlurLvl = state.blurLevel;
  const attrs = new Map([['data-web-app', 'true']]);
  const styleProps = new Map();

  globalThis.window = { ...prevWin };
  globalThis.location = { protocol: 'https:', search: '' };
  globalThis.document = {
    documentElement: {
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: k => styleProps.get(k) || '',
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
    },
    body: { classList: { contains: () => false } },
    querySelector: () => null,
  };

  try {
    const { applyBlurLevel } = await import('../js/popup/settings/visuals.js');
    assert.equal(isWebAppMode(), true);
    applyTransparency(85, false);
    assert.equal(attrs.get('data-transparent'), 'false');
    assert.equal(attrs.get('data-full-transparent'), 'false');
    assert.equal(styleProps.get('--panel-alpha'), '1');
    assert.equal(styleProps.get('--mg-wp-opacity'), '1');

    applyBlurLevel(20, false);
    assert.equal(state.blurLevel, 0);

    applyBlur(true, false);
    assert.equal(attrs.get('data-blur'), 'false');

    // Alt+O and Alt+B must be ignored on Web App
    assert.equal(handleAltShortcuts({ code: 'KeyO', preventDefault() {} }, false, false), false);
    assert.equal(handleAltShortcuts({ code: 'KeyB', preventDefault() {} }, false, false), false);
  } finally {
    state.blurLevel = prevBlurLvl;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.location = prevLoc;
  }

  // Web App tutorial includes Web Mode slide (header-web-globe), hides glass/blur controls in header-modes-view, and describes wallpaper blur directly
  const webSteps = getAllStepDefinitions({ isDesktop: false, isMobile: false, isExtension: false, isInline: false, isWebApp: true });
  const webSettingsStep = webSteps.find(s => s.id === 'header-settings-recent');
  const webGlobeStep = webSteps.find(s => s.id === 'header-web-globe');
  const webViewStep = webSteps.find(s => s.id === 'header-modes-view');
  const webWpStep = webSteps.find(s => s.id === 'wallpaper-background');
  assert.ok(webSettingsStep);
  assert.equal(webSettingsStep.body.includes('θόλωμα'), false, 'Web App settings slide must not mention blur slider in Settings');
  assert.ok(webGlobeStep, 'Web App tutorial must include header-web-globe');
  assert.equal(webViewStep?.title, 'Σημειωματάριο & Προβολή');
  assert.equal(webViewStep.targets.includes('#transparency-toggle'), false);
  assert.equal(webViewStep.targets.includes('#blur-toggle'), false);
  assert.equal(webViewStep.shortcuts.some(s => s.includes('Alt+O') || s.includes('Alt+B')), false);
  assert.ok(webWpStep?.body.includes('βαθμό θολώματος απευθείας από εδώ'), 'Web App wallpaper slide must mention wallpaper blur control');

  // Web App viewed on a touch device still keeps Web App wallpaper blur / no window glass controls
  const webTouchSteps = getAllStepDefinitions({ isDesktop: false, isMobile: true, isExtension: false, isInline: false, isWebApp: true });
  assert.ok(webTouchSteps.some(s => s.id === 'header-web-globe'));
  const webTouchWp = webTouchSteps.find(s => s.id === 'wallpaper-background');
  assert.ok(webTouchWp?.body.includes('βαθμό θολώματος απευθείας από εδώ'));
});

test('Android hides Settings blur row, shows wallpaper blur under Dimming, and updates Android tutorial slides', async () => {
  const { isMobileAppMode } = await import('../js/core/dom.js');
  const { state } = await import('../js/popup/settings/index.js');
  const { applyTransparency, applyBlur, applyBlurLevel } = await import('../js/popup/settings/visuals.js');
  const { handleAltShortcuts } = await import('../js/popup/shortcuts/dispatch.js');
  const { getAllStepDefinitions } = await import('../js/popup/tutorial/steps.js');

  const wpCss = fs.readFileSync(path.join(ROOT, 'css', 'wallpaper.css'), 'utf8');
  assert.ok(wpCss.includes('html[data-mobile="true"] .mg-wp-inline-blur-row {\n  display: flex;\n}'));
  assert.ok(wpCss.includes(':root:not([data-inline="true"]):not([data-web-app="true"]):not([data-mobile="true"])[data-blur="false"] .mg-wallpaper-img'));

  const v350Css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  assert.ok(v350Css.includes('html[data-mobile="true"] #settings-popup .settings-blur-row'));
  assert.ok(v350Css.includes('html[data-mobile="true"] #settings-popup .settings-section-label:has(+ .settings-blur-row)'));

  const rendererSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'wallpaper', 'renderer.js'), 'utf8');
  assert.ok(rendererSrc.includes('if (isInlineEmbedded() || isWebAppMode() || isMobileAppMode())'));

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLoc = globalThis.location;
  const prevBlurLvl = state.blurLevel;
  const attrs = new Map([['data-mobile', 'true']]);
  const styleProps = new Map();

  globalThis.window = { ...prevWin };
  globalThis.location = { protocol: 'capacitor:', search: '' };
  globalThis.document = {
    documentElement: {
      style: {
        setProperty: (k, v) => styleProps.set(k, String(v)),
        getPropertyValue: k => styleProps.get(k) || '',
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      hasAttribute: k => attrs.has(k),
      removeAttribute: k => attrs.delete(k),
    },
    body: { classList: { contains: () => false } },
    querySelector: () => null,
  };

  try {
    assert.equal(isMobileAppMode(), true);
    applyTransparency(75, false);
    assert.equal(attrs.get('data-transparent'), 'false');
    assert.equal(styleProps.get('--panel-alpha'), '1');

    applyBlurLevel(18, false);
    assert.equal(state.blurLevel, 0);

    applyBlur(true, false);
    assert.equal(attrs.get('data-blur'), 'false');

    assert.equal(handleAltShortcuts({ code: 'KeyO', preventDefault() {} }, false, false), false);
    assert.equal(handleAltShortcuts({ code: 'KeyB', preventDefault() {} }, false, false), false);
  } finally {
    state.blurLevel = prevBlurLvl;
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.location = prevLoc;
  }

  const androidSteps = getAllStepDefinitions({ isDesktop: false, isMobile: true, isExtension: false, isInline: false });
  const settingsStep = androidSteps.find(s => s.id === 'header-settings-recent');
  const viewStep = androidSteps.find(s => s.id === 'header-modes-view');
  const wpStep = androidSteps.find(s => s.id === 'wallpaper-background');
  assert.equal(settingsStep?.body.includes('θόλωμα'), false, 'Android settings tutorial must not mention blur slider in Settings');
  assert.equal(viewStep?.title, 'Σημειωματάριο & Προβολή');
  assert.ok(wpStep?.body.includes('βαθμό θολώματος απευθείας από εδώ'), 'Android wallpaper tutorial must mention blur slider in Wallpaper');
});



