import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

function setupMockDom(initialTheme = 'dark') {
  const attrs = new Map([['data-theme', initialTheme]]);
  const styles = new Map();
  const classes = new Map();
  const elements = new Map();

  function makeEl(id = '') {
    const cls = new Set();
    const el = {
      id,
      hidden: false,
      disabled: false,
      value: '',
      title: '',
      textContent: '',
      style: { setProperty: () => {}, fontSize: '' },
      attrs: new Map(),
      classList: {
        toggle: (name, force) => {
          const on = force === undefined ? !cls.has(name) : Boolean(force);
          if (on) cls.add(name); else cls.delete(name);
          return on;
        },
        contains: (name) => cls.has(name),
        add: (name) => cls.add(name),
        remove: (name) => cls.delete(name),
      },
      setAttribute: (k, v) => el.attrs.set(k, String(v)),
      getAttribute: (k) => el.attrs.get(k) ?? null,
      removeAttribute: (k) => el.attrs.delete(k),
    };
    return el;
  }

  elements.set('#theme-toggle', makeEl('theme-toggle'));
  elements.set('#transparency-toggle', makeEl('transparency-toggle'));
  elements.set('#transparency-slider', makeEl('transparency-slider'));
  elements.set('#transparency-val', makeEl('transparency-val'));
  elements.set('#reader-mode-btn', {
    ...makeEl('reader-mode-btn'),
    _clicked: 0,
    click() { this._clicked++; },
  });

  const documentElement = {
    style: {
      setProperty: (k, v) => styles.set(k, String(v)),
      getPropertyValue: (k) => styles.get(k) ?? '',
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => attrs.get(k) ?? null,
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
  };

  globalThis.document = {
    documentElement,
    activeElement: null,
    querySelector: (sel) => elements.get(sel) ?? null,
    querySelectorAll: () => [],
  };
  globalThis.window = {
    __renderPreview: () => {},
    __renderHybridPreview: () => {},
    __refreshNotepadCaret: () => {},
  };
  globalThis.requestAnimationFrame = fn => { fn(); return 0; };
  globalThis.localStorage = {
    _map: new Map(),
    getItem(k) { return this._map.get(k) ?? null; },
    setItem(k, v) { this._map.set(k, String(v)); },
    removeItem(k) { this._map.delete(k); },
  };

  return { attrs, styles, elements, classes };
}

test('createBackdropSampler runs exclusively at >= 90% transparency (panelAlpha <= 0.11)', async () => {
  const require = createRequire(import.meta.url);
  const { createBackdropSampler } = require('../desktop/backdrop-sampler.js');

  let captureCalls = 0;
  const emitted = [];
  const w = 60, h = 40;
  const whiteBgra = Buffer.alloc(w * h * 4, 245);
  for (let i = 3; i < whiteBgra.length; i += 4) whiteBgra[i] = 255;

  const mockWin = {
    isDestroyed: () => false,
    isMinimized: () => false,
    getBounds: () => ({ x: 0, y: 0, width: 600, height: 400 }),
    webContents: { send: (ch, payload) => emitted.push({ ch, payload }) },
  };

  const sampler = createBackdropSampler({
    desktopCapturer: {
      getSources: async () => {
        captureCalls++;
        return [{
          display_id: '1',
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: w, height: h }),
            toBitmap: () => whiteBgra,
          },
        }];
      },
    },
    screen: {
      getPrimaryDisplay: () => ({ id: 1, bounds: { x: 0, y: 0, width: 600, height: 400 } }),
      getDisplayMatching: () => ({ id: 1, bounds: { x: 0, y: 0, width: 600, height: 400 } }),
    },
    getWindow: () => mockWin,
  });

  // 35% transparency (alpha = 0.65) -> must NOT capture
  sampler.updateConfig({ transparent: true, panelAlpha: 0.65 });
  await sampler.sampleOnce();
  assert.equal(captureCalls, 0);

  // 85% transparency (alpha = 0.15) -> must NOT capture
  sampler.updateConfig({ transparent: true, panelAlpha: 0.15 });
  await sampler.sampleOnce();
  assert.equal(captureCalls, 0);

  // 90% transparency (alpha = 0.10) -> MUST capture and emit active: true
  sampler.updateConfig({ transparent: true, panelAlpha: 0.10, panelRgb: [28, 31, 38] });
  await sampler.sampleOnce();
  assert.ok(captureCalls >= 1);
  assert.equal(emitted.at(-1)?.payload?.active, true);
  assert.equal(emitted.at(-1)?.payload?.polarity, 'dark');

  // Drop back to 85% -> MUST emit active: false and stop
  sampler.updateConfig({ transparent: true, panelAlpha: 0.15 });
  assert.equal(emitted.at(-1)?.payload?.active, false);
  const callsAfterOff = captureCalls;
  await sampler.sampleOnce();
  assert.equal(captureCalls, callsAfterOff);

  sampler.stop();
});

test('Auto-theme lock activates >= 90%, keeps #theme-toggle visible & disabled, blocks manual theme change & Alt+T, and restores saved theme < 90%', async () => {
  const { attrs, elements } = setupMockDom('dark');
  let readerToggled = 0;
  let viewMode = 'split';
  globalThis.window.__getNotepadViewMode = () => viewMode;
  globalThis.window.__toggleNotepadReaderMode = () => {
    readerToggled++;
    viewMode = viewMode === 'reader' ? 'split' : 'reader';
  };
  globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } };
  globalThis.location = { protocol: 'http:', search: '' };

  const { state } = await import('../js/popup/settings/state.js');
  const { applyTheme, applyTransparency, applyAdaptiveInk, isThemeLocked } = await import('../js/popup/settings/visuals.js');
  const { handleAltShortcuts, handleCtrlShortcuts } = await import('../js/popup/shortcuts/dispatch.js');

  state.manualTheme = 'dark';
  state.transparencyLevel = 0;
  state.themeLocked = false;

  assert.equal(isThemeLocked(0), false);
  assert.equal(isThemeLocked(85), false);
  assert.equal(isThemeLocked(90), true);
  assert.equal(isThemeLocked(100), true);

  // Below 90%: manual switch allowed and persisted in state.manualTheme
  applyTransparency(85, false);
  assert.equal(isThemeLocked(), false);
  assert.equal(attrs.has('data-theme-locked'), false);
  assert.equal(elements.get('#theme-toggle').hidden, false);
  assert.equal(elements.get('#theme-toggle').disabled, false);

  applyTheme('light', false);
  assert.equal(attrs.get('data-theme'), 'light');
  assert.equal(state.manualTheme, 'light');

  // Jump to 90%: #theme-toggle remains visible but disabled/locked
  applyTransparency(90, false);
  assert.equal(isThemeLocked(), true);
  assert.equal(attrs.get('data-theme-locked'), 'true');
  assert.equal(elements.get('#theme-toggle').hidden, false);
  assert.equal(elements.get('#theme-toggle').disabled, true);
  assert.equal(elements.get('#theme-toggle').getAttribute('aria-disabled'), 'true');

  // Adaptive ink on light background -> auto-switches to dark while preserving saved manualTheme ('light')
  applyAdaptiveInk({ active: true, polarity: 'light' });
  assert.equal(attrs.get('data-theme'), 'dark');
  assert.equal(state.manualTheme, 'light');

  // Manual theme change and Alt+T shortcut MUST be blocked while locked (90% / 100%)
  applyTheme('light', false);
  assert.equal(attrs.get('data-theme'), 'dark');
  let altTPrevented = false;
  const altHandled = handleAltShortcuts({
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    code: 'KeyT',
    key: 't',
    preventDefault: () => { altTPrevented = true; },
  }, false, false, () => {});
  assert.equal(altHandled, true);
  assert.equal(altTPrevented, true);
  assert.equal(attrs.get('data-theme'), 'dark');

  // Drop below 90%: unlocks, re-enables #theme-toggle, and restores user's saved manualTheme ('light')
  applyTransparency(50, false);
  assert.equal(isThemeLocked(), false);
  assert.equal(attrs.has('data-theme-locked'), false);
  assert.equal(attrs.has('data-adaptive-ink'), false);
  assert.equal(elements.get('#theme-toggle').hidden, false);
  assert.equal(elements.get('#theme-toggle').disabled, false);
  assert.equal(attrs.get('data-theme'), 'light');

  // Ctrl+F works in Web Extension context (without window.mathglassDesktop)
  let readerPrevented = false;
  const ctrlHandled = handleCtrlShortcuts({
    altKey: false,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    code: 'KeyF',
    key: 'f',
    preventDefault: () => { readerPrevented = true; },
  }, false, true, false, () => {});
  assert.equal(ctrlHandled, true);
  assert.equal(readerPrevented, true);
  assert.equal(readerToggled, 1);
});

test('CSS & Extension floating-panel maintain P1-P3 invariants (Action Bar opacity, violet hover, full blur, font parity, header title)', () => {
  const styleCss = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const patchCss = fs.readFileSync(new URL('../css/blur-and-phpbb-patch.css', import.meta.url), 'utf8');
  const floatingJs = fs.readFileSync(new URL('../js/content/floating-panel.js', import.meta.url), 'utf8');
  const mainJs = fs.readFileSync(new URL('../js/popup/main.js', import.meta.url), 'utf8');

  // P1 & P2 & P3: Action bar isolation, glow-free unified hover, visible disabled theme lock, and Εργαλειοθήκη ▾ hover
  assert.match(styleCss, /footer button\.action,\s*[\r\n]+.*notepad-footer button\.action/);
  assert.match(styleCss, /opacity:\s*1\s*!important;/);
  assert.doesNotMatch(styleCss, /:root\[data-transparent="true"\]\s+button\.ghost,\s*[\r\n]+\s*:root\[data-transparent="true"\]\s+\.notepad-clear-safe\s*\{/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\s+footer button\.ghost:hover/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\s+\.notepad-footer button\.ghost:hover/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\s+\.notepad-footer \.notepad-btn\.active:hover/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\s+\.notepad-footer \.notepad-btn\.accent:hover/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\s+\.notepad-footer \.notepad-clear-safe:not\(\.confirming\):hover/);
  assert.match(styleCss, /\.notepad-btn\.active:hover\s*\{/);
  assert.doesNotMatch(styleCss, /--mg-transp-boost/);

  // P1: Theme toggle stays visible with disabled/grayed styling at 90% and 100%
  assert.doesNotMatch(styleCss, /:root\[data-theme-locked="true"\]\s+#theme-toggle\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(styleCss, /:root\[data-theme-locked="true"\]\s+#theme-toggle,\s*[\r\n]+\s*#theme-toggle:disabled/);
  assert.match(floatingJs, /\.lfp-bar-btn:disabled/);

  // P1.3: Full-UI Web Extension blur & font parity
  assert.match(styleCss, /:root:not\(\[data-desktop="true"\]\)\[data-transparent="true"\]\[data-blur="true"\]\s+\.notepad-footer/);
  assert.match(patchCss, /:root:not\(\[data-desktop="true"\]\)\[data-transparent="true"\]\[data-blur="true"\]\s+#latex-highlight-wrap/);
  assert.match(floatingJs, /const blurVal = \(isTransp && blurEnabled\) \? 'blur\(14px\) saturate\(145%\)' : 'none';[\s\S]*wrapper\.style\.backdropFilter = blurVal;/);
  assert.match(floatingJs, /K_SANS_FONT/);
  assert.match(floatingJs, /K_MONO_FONT/);

  // P2: Notepad toolbar hover unified without glow regardless of transparency
  assert.match(styleCss, /\.phpbb-tb-btn:hover,\s*[\r\n]+\s*:root\[data-transparent="true"\]\s+\.phpbb-tb-btn:not\(\.phpbb-tb-danger\):hover\s*\{[\s\S]*box-shadow:\s*none\s*!important;/);

  // P2.5 & P2.6 & P3.7: Floating panel >= 90% sampler threshold, F11/Ctrl+F, and 'MathGlass' title
  assert.match(floatingJs, /transparency\s*>=\s*90/);
  assert.match(floatingJs, /latex-panel-toggle-fullscreen/);
  assert.match(floatingJs, /titleSpan\.textContent\s*=\s*'MathGlass'/);
  assert.doesNotMatch(floatingJs, /LaTeX\s*&\s*phpBB/);
  assert.match(mainJs, /<span class="standalone-brand-label">MathGlass<\/span>/);
});

test('Web Extension pixel sampler unblends translucent canvas pixels and resolves adaptive polarity cleanly', async () => {
  const { analyzeExtRgbaLuminance, resolveExtPolarity } = await import('../js/popup/settings/ext-backdrop-sampler.js');

  function makeRgba(w, h, r, g, b) {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      buf[i * 4] = r;
      buf[i * 4 + 1] = g;
      buf[i * 4 + 2] = b;
      buf[i * 4 + 3] = 255;
    }
    return buf;
  }

  // Dark page behind 90% transparent light-tinted panel (alpha=0.10, panelRgb=[245,246,248]) -> ~42 -> unblended ~20 -> 'light' ink + dark theme
  const darkPageBuf = makeRgba(24, 16, 42, 43, 44);
  const darkLum = analyzeExtRgbaLuminance(darkPageBuf, 24, 16, { panelAlpha: 0.1, panelRgb: [245, 246, 248] });
  assert.ok(darkLum !== null && darkLum < 0.25);
  assert.equal(resolveExtPolarity(darkLum, 'dark'), 'light');

  // Bright page behind 90% transparent dark-tinted panel (alpha=0.10, panelRgb=[28,31,38]) -> ~232 -> unblended ~255 -> 'dark' ink + light theme
  const lightPageBuf = makeRgba(24, 16, 232, 233, 234);
  const lightLum = analyzeExtRgbaLuminance(lightPageBuf, 24, 16, { panelAlpha: 0.1, panelRgb: [28, 31, 38] });
  assert.ok(lightLum !== null && lightLum > 0.9);
  assert.equal(resolveExtPolarity(lightLum, 'light'), 'dark');

  // Hysteresis band 0.45..0.55 prevents oscillation
  assert.equal(resolveExtPolarity(0.50, 'light'), 'light');
  assert.equal(resolveExtPolarity(0.50, 'dark'), 'dark');
});

test('createPolarityStabilizer & applyAdaptiveInk lock onto dark/light pages and prevent ~0.5s flickering', async () => {
  const { createPolarityStabilizer } = await import('../js/popup/settings/ext-backdrop-sampler.js');
  const { attrs, elements } = setupMockDom('dark');
  const { state } = await import('../js/popup/settings/state.js');
  const { applyTransparency, applyAdaptiveInk } = await import('../js/popup/settings/visuals.js');

  let domRenderCalls = 0;
  globalThis.window.__renderPreview = () => { domRenderCalls++; };

  // 1. Dark page (e.g. Google Dark Mode / Blank.page Dark Mode): settles immediately on 'light' ink, resists transient flash
  const darkLock = createPolarityStabilizer({ confirmCount: 2, cooldownMs: 1800 });
  assert.equal(darkLock.update(0.08, 1000), 'light');
  // Single bright glitch frame or within cooldown must NOT flip
  assert.equal(darkLock.update(0.85, 1500), 'light');
  assert.equal(darkLock.update(0.85, 2900), 'light'); // 1st sample after cooldown -> still locked until 2nd confirmation
  assert.equal(darkLock.update(0.10, 3600), 'light'); // drops back to dark -> streak reset

  // 2. White video background (YouTube): settles immediately on 'dark' ink, rejects brief dark video cut
  const whiteVideoLock = createPolarityStabilizer({ confirmCount: 2, cooldownMs: 1800 });
  assert.equal(whiteVideoLock.update(0.94, 1000), 'dark');
  assert.equal(whiteVideoLock.update(0.12, 1500), 'dark');
  assert.equal(whiteVideoLock.update(0.12, 3000), 'dark'); // 1st dark sample after cooldown
  assert.equal(whiteVideoLock.update(0.92, 3700), 'dark'); // white frame returns -> streak reset

  // Sustained change after cooldown + 2 confirmations cleanly locks onto new polarity
  assert.equal(whiteVideoLock.update(0.15, 4500), 'dark'); // 1st confirmation
  assert.equal(whiteVideoLock.update(0.15, 5300), 'light'); // 2nd confirmation -> switches & locks
  assert.equal(whiteVideoLock.update(0.95, 5800), 'light'); // locked during cooldown!

  // 3. Fast decisive response (strongLowThresh/strongHighThresh) switches in 1 frame after 650ms cooldown, while borderline luminance still requires 2 confirmations
  const fastLock = createPolarityStabilizer({
    confirmCount: 2,
    cooldownMs: 650,
    lowThresh: 0.40,
    highThresh: 0.60,
    strongLowThresh: 0.25,
    strongHighThresh: 0.75,
  });
  assert.equal(fastLock.update(0.08, 1000), 'light'); // dark page
  assert.equal(fastLock.update(0.92, 1300), 'light'); // still within 650ms cooldown -> no flicker
  assert.equal(fastLock.update(0.92, 1700), 'dark'); // decisive jump after 650ms cooldown -> 1-frame immediate switch!
  assert.equal(fastLock.update(0.35, 2500), 'dark'); // borderline luminance (0.35) -> waits for 2nd confirmation
  assert.equal(fastLock.update(0.35, 3000), 'light'); // 2nd confirmation -> switches

  // 4. Pixel sample stays authoritative over DOM heuristics (prevents YouTube <video> DOM-vs-pixel ping-pong)
  state.manualTheme = 'light';
  applyTransparency(90, false);
  domRenderCalls = 0;
  applyAdaptiveInk({ active: true, polarity: 'dark', source: 'pixel' }); // bright white YouTube video -> light theme
  assert.equal(attrs.get('data-theme'), 'light');
  const rendersAfterFirstPixel = domRenderCalls;

  // Conflicting DOM sample from black player container must be ignored!
  applyAdaptiveInk({ active: true, polarity: 'light', source: 'dom' });
  assert.equal(attrs.get('data-theme'), 'light');

  // Repeated identical pixel samples must not trigger redundant re-renders
  applyAdaptiveInk({ active: true, polarity: 'dark', source: 'pixel' });
  assert.equal(domRenderCalls, rendersAfterFirstPixel);
  assert.equal(elements.get('#theme-toggle').disabled, true);
});

test('Theme toggle stays visible and disabled/locked at 90% and 100%, Header Bar blurs in Desktop & Web (including Fullscreen) at 90%-100%, and Consolas options are unified', async () => {
  const { attrs, elements } = setupMockDom('dark');
  const { state } = await import('../js/popup/settings/state.js');
  const { applyTransparency, syncThemeLockUi, isThemeLocked, applyMonoFont } = await import('../js/popup/settings/visuals.js');

  state.manualTheme = 'dark';
  state.transparencyLevel = 35;
  state.themeLocked = false;
  state.transparencyDragActive = false;

  // Dragging slider to 90% and 100% -> #theme-toggle MUST stay visible and become disabled/locked
  state.transparencyDragActive = true;
  applyTransparency(90, false);
  assert.equal(isThemeLocked(), true);
  assert.equal(attrs.get('data-theme-locked'), 'true');
  assert.equal(elements.get('#theme-toggle').hidden, false);
  assert.equal(elements.get('#theme-toggle').disabled, true);

  state.transparencyDragActive = false;
  applyTransparency(100, false);
  syncThemeLockUi(isThemeLocked(), false);
  assert.equal(attrs.get('data-theme-locked'), 'true');
  assert.equal(elements.get('#theme-toggle').hidden, false);
  assert.equal(elements.get('#theme-toggle').disabled, true);

  // Legacy 'consolas' mono font normalizes cleanly to 'default'
  applyMonoFont('consolas', false);
  assert.equal(state.monoFont, 'default');

  // Check static CSS, Extension JS, background.js, and popup.html requirements
  const styleCss = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const patchCss = fs.readFileSync(new URL('../css/blur-and-phpbb-patch.css', import.meta.url), 'utf8');
  const floatingJs = fs.readFileSync(new URL('../js/content/floating-panel.js', import.meta.url), 'utf8');
  const extSamplerJs = fs.readFileSync(new URL('../js/popup/settings/ext-backdrop-sampler.js', import.meta.url), 'utf8');
  const bgJs = fs.readFileSync(new URL('../js/background.js', import.meta.url), 'utf8');
  const popupHtml = fs.readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  const fontPickerJs = fs.readFileSync(new URL('../js/popup/onboarding/font-picker.js', import.meta.url), 'utf8');

  // Header Bar: opaque < 90%, dynamic exact transparency & dynamic blur at 90% and 100% (Desktop + Web + Floating Panel, including Fullscreen)
  assert.match(styleCss, /:root\[data-transparent="true"\]:not\(\[data-theme-locked="true"\]\)\s+\.standalone-header\s*\{\s*background:\s*var\(--toolbar-bg\)\s*!important;/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\s+\.standalone-header\s*\{\s*background:\s*rgba\(var\(--toolbar-rgb\),\s*var\(--panel-alpha\)\)\s*!important;/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\s+\.standalone-header\s*\{[\s\S]*blur\(22px\) saturate\(175%\)/);
  assert.match(styleCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\[data-full-transparent="true"\]\s+\.standalone-header\s*\{[\s\S]*blur\(26px\) saturate\(190%\)/);
  assert.match(patchCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\s+\.standalone-header\s*\{[\s\S]*blur\(22px\) saturate\(175%\)/);
  assert.match(patchCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\[data-full-transparent="true"\]\s+\.standalone-header\s*\{[\s\S]*blur\(26px\) saturate\(190%\)/);
  assert.doesNotMatch(styleCss, /data-theme-locked="true"\]:not\(\[data-fullscreen="true"\]\)/);
  assert.doesNotMatch(patchCss, /data-theme-locked="true"\]:not\(\[data-fullscreen="true"\]\)/);
  assert.doesNotMatch(patchCss, /:root\[data-desktop="true"\]\[data-fullscreen="true"\]\s+\.standalone-header/);
  assert.match(patchCss, /:root\[data-transparent="true"\]\[data-blur="false"\]:not\(\[data-theme-locked="true"\]\)\s+\.standalone-header/);
  assert.match(floatingJs, /handle\.style\.background\s*=\s*`rgba\(\$\{c\.handleRgb\},\s*\$\{headerAlpha\}\)`/);
  assert.match(floatingJs, /const headerBlur = transparency >= 100 \? 'blur\(26px\) saturate\(190%\)' : 'blur\(22px\) saturate\(175%\)';/);
  assert.match(floatingJs, /handle\.style\.backdropFilter\s*=\s*headerBlur/);
  assert.match(floatingJs, /handle\.style\.boxShadow\s*=\s*'none'/);
  assert.match(floatingJs, /handle\.style\.textShadow\s*=\s*'none'/);
  assert.match(floatingJs, /handle\.style\.background\s*=\s*c\.solidHandle;/);
  assert.match(styleCss, /\.standalone-header\s*\{[\s\S]*box-shadow:\s*none\s*!important;[\s\S]*text-shadow:\s*none\s*!important;/);
  assert.match(styleCss, /\.standalone-header\s+\.standalone-brand-label[\s\S]*box-shadow:\s*none\s*!important;[\s\S]*text-shadow:\s*none\s*!important;/);
  assert.match(patchCss, /:root\[data-transparent="true"\]\[data-theme-locked="true"\]\s+\.standalone-header\s*\{[\s\S]*box-shadow:\s*none\s*!important;/);

  // Web Extension captureVisibleTab + zero-delay auto-theme & live move sampling
  assert.match(bgJs, /latex-capture-visible-tab/);
  assert.match(bgJs, /captureVisibleTab/);
  assert.match(bgJs, /msg\?\.force/);
  assert.match(extSamplerJs, /confirmCount:\s*1/);
  assert.match(extSamplerJs, /cooldownMs:\s*0/);
  assert.match(floatingJs, /isDraggingSlider/);
  assert.match(floatingJs, /latex-panel-ext-polarity/);
  assert.match(floatingJs, /nudge-sampler/);
  assert.match(floatingJs, /scheduleMoveSample/);
  assert.match(floatingJs, /isCanvasDark/);

  // Consolas options unified
  assert.match(popupHtml, /<option value="default">Consolas \(Προεπιλογή\)<\/option>/);
  assert.doesNotMatch(popupHtml, /Consolas \(Windows\)/);
  assert.doesNotMatch(popupHtml, /Προεπιλογή \(Consolas\)/);
  assert.match(fontPickerJs, /Consolas \(Προεπιλογή\)/);
  assert.doesNotMatch(fontPickerJs, /Consolas \(Windows\)/);

  // README layout arrows replaced by SVG icon assets
  const readmeMd = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const dir of ['bottom', 'right', 'top', 'left']) {
    assert.match(readmeMd, new RegExp(`icons/layout-${dir}\\.svg`));
    assert.ok(fs.existsSync(new URL(`../icons/layout-${dir}.svg`, import.meta.url)));
  }
  assert.doesNotMatch(readmeMd, /⬅️|➡️|⬆️|⬇️/);
});

test('Reading Mode preserves user transparency in Web Extension and hides Header Bar across Desktop & Web Extension', async () => {
  const notepadFixCss = fs.readFileSync(new URL('../css/notepad-placeholder-fix.css', import.meta.url), 'utf8');
  const floatingJs = fs.readFileSync(new URL('../js/content/floating-panel.js', import.meta.url), 'utf8');

  // P1: Web Extension Reading Mode must respect --panel-alpha instead of forcing 100% transparent
  assert.doesNotMatch(
    notepadFixCss,
    /:root:not\(\[data-desktop="true"\]\)\[data-transparent="true"\]\s+body\.notepad-open\.notepad-reader-mode\s+#notepad-preview-outer[\s\S]*?background:\s*transparent\s*!important/
  );
  assert.match(
    notepadFixCss,
    /:root\[data-transparent="true"\]\s+body\.notepad-open\.notepad-reader-mode\s+#notepad-preview-outer\s*\{\s*background:\s*rgba\(var\(--renderer-rgb\),\s*var\(--panel-alpha,\s*1\)\)\s*!important;/
  );
  assert.match(
    notepadFixCss,
    /:root\[data-transparent="true"\]\s+body\.notepad-open\.notepad-reader-mode\s+\.notepad-preview-header\s*\{\s*background:\s*transparent\s*!important;/
  );

  // P2: Global Header Bar hiding in Reading Mode (CSS .standalone-header + Floating Panel handle)
  assert.match(
    notepadFixCss,
    /body\.notepad-open\.notepad-reader-mode\s+\.standalone-header[\s\S]*?display:\s*none\s*!important;/
  );
  assert.match(floatingJs, /const syncReaderHeaderVisibility = active => \{[\s\S]*handle\.style\.display = next \? 'none' : 'flex';/);
  assert.match(floatingJs, /d\?\.type === 'latex-panel-reader-mode'[\s\S]*?syncReaderHeaderVisibility\(d\.active\);/);
  assert.match(floatingJs, /d\?\.type === M_POPUP_STATE[\s\S]*?syncReaderHeaderVisibility\(inReaderMode\);/);

  // Desktop: headerBlurManager hides acrylic header glass strip when readerMode is active
  const require = createRequire(import.meta.url);
  const { createBackdropManager } = require('../desktop/backdrop-manager.js');
  const { createHeaderBlurManager } = require('../desktop/header-blur-manager.js');

  const bm = createBackdropManager({ platform: 'linux' });
  const fakeWin = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false };
  bm.apply(fakeWin, { blur: false, transparent: true, themeLocked: true, panelAlpha: 0.1, headerHeight: 40, readerMode: false });

  const hbm = createHeaderBlurManager({
    BrowserWindow: class {},
    winDwm: null,
    getMainWindow: () => fakeWin,
    getState: () => bm.getState(),
    isPinned: () => false,
    isMinimized: () => false,
  });
  assert.equal(hbm.shouldShow(), true);

  bm.apply(fakeWin, { readerMode: true, headerHeight: 0 });
  assert.equal(hbm.shouldShow(), false);

  bm.apply(fakeWin, { readerMode: false, headerHeight: 40 });
  assert.equal(hbm.shouldShow(), true);
});

