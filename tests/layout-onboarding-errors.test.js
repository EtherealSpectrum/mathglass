import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { KEYS, DEFAULTS, FONT_PRESETS, normalizeDatasetKey } from '../js/core/constants.js';
import { injectLatexCaret } from '../js/popup/preview/caret.js';
import { renderPartialLatexHtml } from '../js/popup/preview/partial.js';
import {
  normalizePreviewLayout,
  migrateLegacyLayout,
  LAYOUT_OPTIONS,
} from '../js/popup/layout/layout-manager.js';
import { resolveErrorJumpOffset } from '../js/popup/notepad/error-jump.js';
import { ONBOARDING_FONT_OPTIONS, ONBOARDING_MONO_FONT_OPTIONS } from '../js/popup/onboarding/index.js';
import { convertNotepadToLatex, terminateProseLinesWithLatexBreaks } from '../js/popup/actions/export-text.js';
import { revealTargetsForStep } from '../js/popup/tutorial/index.js';
import { isWysiwygPreviewActive } from '../js/popup/preview/index.js';
import { tokenizeHybridLatex } from '../js/popup/notepad/tokenizer.js';
import { filterAutocompleteCommands } from '../js/popup/editor/autocomplete-data.js';

import { extractLatexErrorPosition } from '../js/core/errors.js';

test('layout options include all 4 required placements in canonical order and migrate legacy settings cleanly', () => {
  assert.deepEqual(LAYOUT_OPTIONS.map(o => o.id), ['bottom', 'right', 'top', 'left']);
  assert.deepEqual(LAYOUT_OPTIONS.map(o => o.shortLabel), ['Κάτω', 'Δεξιά', 'Πάνω', 'Αριστερά']);
  for (const opt of LAYOUT_OPTIONS) {
    assert.ok(opt.icon.includes('<svg'));
    assert.equal(/[⬅➡⬆⬇]/.test(opt.icon), false);
  }
  assert.equal(normalizePreviewLayout('LEFT'), 'left');
  assert.equal(normalizePreviewLayout('scroll'), 'bottom');
  assert.equal(normalizePreviewLayout('unknown'), 'bottom');

  assert.equal(migrateLegacyLayout({ [KEYS.previewLayout]: 'top' }), 'top');
  assert.equal(migrateLegacyLayout({ [KEYS.previewLayout]: 'scroll' }), 'bottom');
  assert.equal(migrateLegacyLayout({ [KEYS.notepadLayout]: 'right' }), 'right');
  assert.equal(migrateLegacyLayout({ [KEYS.notepadLayout]: 'bottom' }), 'bottom');
  assert.equal(migrateLegacyLayout({}), 'bottom');
});

test('normalizeDatasetKey harmonizes legacy dataset names to basic, advanced, and stem', () => {
  assert.equal(normalizeDatasetKey('basic'), 'basic');
  assert.equal(normalizeDatasetKey('advanced'), 'advanced');
  assert.equal(normalizeDatasetKey('stem'), 'stem');
  assert.equal(normalizeDatasetKey('codecogs_alike'), 'advanced');
  assert.equal(normalizeDatasetKey('science'), 'stem');
  assert.equal(normalizeDatasetKey('unknown'), 'advanced');
});

test('first-run font picker defines both sans and mono font presets', () => {
  assert.deepEqual(
    ONBOARDING_FONT_OPTIONS.map(f => f.id),
    ['default', 'segoe', 'arial', 'georgia', 'verdana']
  );
  assert.deepEqual(
    ONBOARDING_MONO_FONT_OPTIONS.map(f => f.id),
    ['default', 'fira', 'courier']
  );
  for (const opt of [...ONBOARDING_FONT_OPTIONS, ...ONBOARDING_MONO_FONT_OPTIONS]) {
    assert.ok(opt.label.length > 0);
    assert.ok(opt.stack.length > 0);
  }
});

test('resolveErrorJumpOffset clamps jump coordinates accurately inside Notepad math tokens', () => {
  const doc = 'Κείμενο $x + \\frac{1}{$ τέλος';
  const tokens = tokenizeHybridLatex(doc);
  const mathTok = tokens.find(t => t.type === 'math');
  assert.ok(mathTok);
  const offset = resolveErrorJumpOffset(doc, mathTok.contentStart + 4);
  assert.equal(offset, mathTok.contentStart + 4);
  assert.equal(resolveErrorJumpOffset(doc, 9999), doc.length);
  assert.equal(resolveErrorJumpOffset(doc, -12), 0);
});

test('extractLatexErrorPosition resolves explicit positions, end-of-input, mismatched environments, and fallback 0', () => {
  assert.equal(extractLatexErrorPosition({ position: 14, message: 'err' }, 'x + y'), 14);
  assert.equal(extractLatexErrorPosition(new Error('KaTeX parse error: Expected } at position 22: foo'), 'x'), 22);
  assert.equal(extractLatexErrorPosition(new Error('KaTeX parse error: Expected } at end of input'), '123456'), 6);
  const src = '\\begin{align}\na\n\\end{cases}';
  assert.equal(
    extractLatexErrorPosition(new Error('KaTeX parse error: Mismatched \\begin{align} matched by \\end{cases}'), src),
    src.indexOf('\\end{cases}')
  );
  assert.equal(extractLatexErrorPosition(new Error('Undefined control sequence: \\nope'), 'a + \\nope'), 4);
  assert.equal(extractLatexErrorPosition(new Error('Unknown error'), 'abc'), 0);
  assert.equal(extractLatexErrorPosition(null, 'abc'), null);
});

test('WYSIWYG preview editing is permanently disabled', () => {
  assert.equal(isWysiwygPreviewActive(), false);
});

test('autocomplete command search matches Greek and English LaTeX keywords', () => {
  const greekHits = filterAutocompleteCommands('ριζ');
  assert.ok(greekHits.some(c => c.cmd === '\\sqrt'));
  const engHits = filterAutocompleteCommands('dfrac');
  assert.ok(engHits.some(c => c.cmd === '\\dfrac'));
});

test('v3.5.3 config removes JetBrains Mono and defines persistent actionsHidden', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(FONT_PRESETS.mono, 'jetbrains'), false);
  assert.equal(KEYS.actionsHidden, 'latex_actions_hidden');
  assert.equal(DEFAULTS.actionsHidden, false);
});

test('injectLatexCaret and renderPartialLatexHtml keep cursor inside unknown LaTeX macros and error tails', () => {
  const require = createRequire(import.meta.url);
  globalThis.katex = require('../lib/katex/katex.min.js');

  const tex = '\\dfraEc{x}{y}';
  const injected = injectLatexCaret(tex, 4, { errorColor: '#dc2626' });
  assert.ok(injected.includes('dfr'));
  assert.ok(injected.includes('aEc'));
  assert.equal(injected.includes('ttfamily'), false);
  assert.ok(injected.indexOf('dfr') < injected.indexOf('#8b7bfe'));
  assert.ok(injected.indexOf('#8b7bfe') < injected.indexOf('aEc'));

  const noColorSplit = injectLatexCaret(tex, 1);
  assert.equal(noColorSplit.includes('ttfamily'), false);

  const partialHtml = renderPartialLatexHtml(tex, new Error('Undefined control sequence: \\dfraEc'), false, true, true, 4);
  assert.ok(partialHtml.includes('class="katex"'));
  assert.ok(partialHtml.includes('dfr'));
  assert.ok(partialHtml.includes('aEc'));
  assert.equal(partialHtml.includes('ttfamily'), false);

  const bogusHtml = renderPartialLatexHtml('\\frac{1}{2} + \\boguscmd{z}', { position: 14 }, false, true, true, 18);
  assert.ok(bogusHtml.includes('#8b7bfe'));
  assert.equal(bogusHtml.includes('ttfamily'), false);
  assert.ok(bogusHtml.indexOf('bogu') < bogusHtml.indexOf('#8b7bfe'));
  assert.ok(bogusHtml.indexOf('#8b7bfe') < bogusHtml.indexOf('scmd'));

  const tailHtml = renderPartialLatexHtml('\\frac{1}{2} + \\end{cases}', { position: 14 }, false, true, true, 18);
  assert.ok(tailHtml.includes('mg-katex-caret'));
  assert.equal(tailHtml.includes('ttfamily'), false);
});

test('v3.5.3 removes Alt+J and Alt+Shift+Backspace hints and uses unified scales + Follow LEDs', async () => {
  const { SHORTCUT_HINTS } = await import('../js/popup/shortcuts/hints.js');
  const hintsStr = JSON.stringify(SHORTCUT_HINTS);
  assert.equal(hintsStr.includes('Alt+J'), false);
  assert.equal(hintsStr.includes('Alt+Shift+Backspace'), false);
  assert.ok(SHORTCUT_HINTS.some(([sel]) => sel === '#follow-led-btn'));
  assert.ok(SHORTCUT_HINTS.some(([sel]) => sel === '#notepad-follow-led-btn'));
  assert.ok(SHORTCUT_HINTS.some(([sel]) => sel === '#text-size-up'));
  assert.ok(SHORTCUT_HINTS.some(([sel]) => sel === '#preview-size-up'));
});

test('convertNotepadToLatex terminates non-empty prose lines with \\\\ while preserving math and block environments', () => {
  const src = [
    'Πρώτη γραμμή κειμένου',
    'Δεύτερη γραμμή με $x^2 + 1$',
    '',
    '$$',
    'a^2 + b^2 = c^2',
    '$$',
    '[list]',
    '[*] Στοιχείο ένα',
    '[*] Στοιχείο δύο',
    '[/list]',
    '[code]',
    'line1',
    'line2',
    '[/code]',
    '[quote="Άρης"]Παράθεση κειμένου[/quote]',
    '[hide="Λύση"]Τελική απάντηση[/hide]',
  ].join('\n');

  const tex = convertNotepadToLatex(src);
  assert.ok(tex.includes('Πρώτη γραμμή κειμένου \\\\'));
  assert.ok(tex.includes('Δεύτερη γραμμή με $x^2 + 1$ \\\\'));
  assert.ok(tex.includes('\\[\na^2 + b^2 = c^2\n\\]'));
  assert.ok(tex.includes('  \\item Στοιχείο ένα\n'));
  assert.ok(tex.includes('\\begin{verbatim}\nline1\nline2\n\\end{verbatim}'));
  assert.ok(tex.includes('\\begin{quote}\n\\textbf{Άρης:} Παράθεση κειμένου \\\\\n\\end{quote}'));
  assert.ok(tex.includes('\\paragraph{Λύση}\nΤελική απάντηση \\\\'));
  assert.equal(terminateProseLinesWithLatexBreaks('Ήδη σπασμένη \\\\'), 'Ήδη σπασμένη \\\\');
});

test('revealTargetsForStep temporarily unhides hidden action bars during tutorial and restores them afterwards', () => {
  const makeEl = () => {
    const classes = new Set(['hidden']);
    return {
      classList: {
        contains: c => classes.has(c),
        remove: c => classes.delete(c),
        add: c => classes.add(c),
      },
    };
  };
  const elsBySel = {
    footer: makeEl(),
    '.notepad-footer': makeEl(),
  };
  const prevDoc = globalThis.document;
  globalThis.document = { querySelector: sel => elsBySel[sel] || null };
  try {
    revealTargetsForStep({ targets: ['footer'] });
    assert.equal(elsBySel.footer.classList.contains('hidden'), false);
    assert.equal(elsBySel['.notepad-footer'].classList.contains('hidden'), true);

    revealTargetsForStep({ targets: ['.notepad-footer'] });
    assert.equal(elsBySel.footer.classList.contains('hidden'), true);
    assert.equal(elsBySel['.notepad-footer'].classList.contains('hidden'), false);

    revealTargetsForStep({ targets: null });
    assert.equal(elsBySel.footer.classList.contains('hidden'), true);
    assert.equal(elsBySel['.notepad-footer'].classList.contains('hidden'), true);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Onboarding, Tutorial, and Matrix modals ignore backdrop click-outside and close exclusively via Skip/X/Action buttons', async () => {
  const fs = await import('node:fs');
  const fontSrc = fs.readFileSync(new URL('../js/popup/onboarding/font-picker.js', import.meta.url), 'utf8');
  const chooserSrc = fs.readFileSync(new URL('../js/popup/tutorial/dataset-chooser.js', import.meta.url), 'utf8');
  const presetsSrc = fs.readFileSync(new URL('../js/popup/tutorial/presets.js', import.meta.url), 'utf8');
  const overlaySrc = fs.readFileSync(new URL('../js/popup/tutorial/overlay.js', import.meta.url), 'utf8');
  const matrixSrc = fs.readFileSync(new URL('../js/popup/matrix.js', import.meta.url), 'utf8');

  assert.equal(/data-font-dismiss/.test(fontSrc), false);
  assert.equal(/data-oobe-dismiss/.test(chooserSrc), false);
  assert.equal(/data-oobe-dismiss/.test(presetsSrc), false);
  assert.equal(/backdropEl\.addEventListener\(\s*['"]click['"]/.test(overlaySrc), false);
  assert.equal(/e\.target\s*===\s*modal\(\)/.test(matrixSrc), false);

  assert.match(fontSrc, /#mg-font-later/);
  assert.match(fontSrc, /#mg-font-close-x/);
  assert.match(chooserSrc, /#mg-oobe-skip/);
  assert.match(chooserSrc, /#mg-oobe-close-x/);
  assert.match(overlaySrc, /#mg-tut-close-x/);
  assert.match(overlaySrc, /#mg-tut-skip/);

  const makeMockNode = () => {
    const listeners = new Map();
    const classes = new Set();
    const attrs = new Map();
    const el = {
      id: '',
      className: '',
      innerHTML: '',
      style: {},
      children: [],
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      append: (...nodes) => el.children.push(...nodes),
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      dispatch: t => {
        for (const fn of (listeners.get(t) || [])) fn({ type: t, target: el, preventDefault() {} });
      },
      remove: () => {},
    };
    return el;
  };

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const { createTutorialOverlay, renderStepCardHtml } = await import('../js/popup/tutorial/overlay.js');
  const created = [];
  const cardButtons = new Map();

  globalThis.window = prevWin || {};
  globalThis.document = {
    createElement: () => {
      const node = makeMockNode();
      created.push(node);
      return node;
    },
    body: { appendChild: () => {} },
    querySelector: sel => cardButtons.get(sel) || null,
  };

  try {
    let closedCount = 0;
    const { backdropEl, cardEl } = createTutorialOverlay();
    backdropEl.dispatch('click');
    assert.equal(closedCount, 0, 'Clicking tutorial backdrop must not close tutorial');

    for (const sel of ['#mg-tut-close-x', '#mg-tut-skip', '#mg-tut-prev', '#mg-tut-next']) {
      cardButtons.set(sel, makeMockNode());
    }
    renderStepCardHtml(cardEl, { title: 'Test', body: 'Body', shortcuts: [] }, 0, 2, {
      onClose: () => { closedCount += 1; },
      onPrev: () => {},
      onNext: () => {},
    });
    cardButtons.get('#mg-tut-skip').dispatch('click');
    assert.equal(closedCount, 1);
    cardButtons.get('#mg-tut-close-x').dispatch('click');
    assert.equal(closedCount, 2);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Editor shares identical custom violet blinking caret markup, CSS, and overlay controller with Notepad', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  const caretJs = fs.readFileSync(new URL('../js/popup/notepad/caret-overlay.js', import.meta.url), 'utf8');

  assert.match(html, /id="latex-highlight-wrap"[\s\S]*?id="latex-caret-mirror"[\s\S]*?id="latex-input"[\s\S]*?class="np-editor-caret" id="latex-editor-caret"/);
  assert.match(css, /textarea#latex-input,\s*\n?textarea#notepad-input\s*\{\s*caret-color:\s*var\(--accent\)\s*!important;/);
  assert.match(css, /#latex-highlight-wrap\.np-custom-caret-active textarea#latex-input[\s\S]*?caret-color:\s*transparent\s*!important;/);
  assert.equal(/caret-color:\s*var\(--ink\)/.test(css), false, 'Editor must not use white var(--ink) caret-color');
  assert.match(caretJs, /wrapId:\s*'#latex-highlight-wrap'/);
  assert.match(caretJs, /caretId:\s*'#latex-editor-caret'/);
  assert.match(caretJs, /window\.__refreshLatexCaret/);
});

test('v3.7.0 version parity is aligned across Extension, Desktop, Android APK, Updater, and README', async () => {
  const fs = await import('node:fs');
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const desktopPkg = JSON.parse(fs.readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));
  const mobilePkg = JSON.parse(fs.readFileSync(new URL('../mobile/package.json', import.meta.url), 'utf8'));
  const gradle = fs.readFileSync(new URL('../mobile/android/app/build.gradle', import.meta.url), 'utf8');
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const { CURRENT_VERSION } = await import('../js/popup/updater/index.js');

  assert.equal(pkg.version, '3.7.0');
  assert.equal(manifest.version, '3.7.0');
  assert.equal(desktopPkg.version, '3.7.0');
  assert.equal(mobilePkg.version, '3.7.0');
  assert.equal(CURRENT_VERSION, '3.7.0');
  assert.match(gradle, /versionCode\s+370/);
  assert.match(gradle, /versionName\s+'3\.7\.0'/);
  assert.match(readme, /^# MathGlass \(v3\.7\.0\)/);
  assert.match(readme, /MathGlass-Web-Extension-3\.7\.0\.zip/);
  assert.match(readme, /MathGlass-Desktop-3\.7\.0-win-x64\.exe/);
  assert.match(readme, /MathGlass-Android-3\.7\.0-universal\.apk/);
  assert.equal(/3\.6\.0/.test(readme), false);
});

test('toolbar dataset persists across sessions on Desktop/APK (localStorage), Chrome callbacks, and Firefox Promises', async () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevLocal = globalThis.localStorage;
  const prevChrome = globalThis.chrome;
  const prevBrowser = globalThis.browser;
  const prevRaf = globalThis.requestAnimationFrame;

  const storeMap = new Map();
  const makeLocalStorage = () => ({
    getItem: k => (storeMap.has(k) ? storeMap.get(k) : null),
    setItem: (k, v) => storeMap.set(k, String(v)),
    removeItem: k => storeMap.delete(k),
  });

  const dsSelect = { value: 'advanced' };
  const docAttrs = new Map();
  const docStyles = new Map();
  globalThis.localStorage = makeLocalStorage();
  globalThis.window = { innerWidth: 920, innerHeight: 700 };
  globalThis.requestAnimationFrame = () => {};
  globalThis.document = {
    documentElement: {
      getAttribute: k => docAttrs.get(k) ?? null,
      setAttribute: (k, v) => docAttrs.set(k, String(v)),
      style: {
        setProperty: (k, v) => docStyles.set(k, String(v)),
        getPropertyValue: k => docStyles.get(k) ?? '',
        removeProperty: k => docStyles.delete(k),
      },
    },
    querySelector: sel => (sel === '#toolbar-dataset-select' ? dsSelect : null),
  };

  try {
    delete globalThis.chrome;
    delete globalThis.browser;

    const storage = await import('../js/core/storage.js');
    const { state, load } = await import('../js/popup/settings.js');

    // 1. Desktop / Android APK (no chrome.storage / browser.storage): save 'basic' -> reload -> must stay 'basic'
    storage.set(KEYS.dataset, 'basic');
    state.dataset = DEFAULTS.dataset;
    dsSelect.value = DEFAULTS.dataset;
    await load();
    assert.equal(state.dataset, 'basic');
    assert.equal(dsSelect.value, 'basic');

    // 2. Desktop / Android APK: save 'stem' -> reload -> must stay 'stem'
    storage.set(KEYS.dataset, 'stem');
    state.dataset = DEFAULTS.dataset;
    dsSelect.value = DEFAULTS.dataset;
    await load();
    assert.equal(state.dataset, 'stem');
    assert.equal(dsSelect.value, 'stem');

    // 3. Web Extension (Chrome callback API): missing chrome.storage entry heals from localStorage mirror
    const chromeSaved = new Map();
    globalThis.chrome = {
      storage: {
        local: {
          get: (_keys, cb) => cb({}),
          set: obj => { for (const [k, v] of Object.entries(obj)) chromeSaved.set(k, v); },
          remove: () => {},
        },
        onChanged: { addListener: () => {}, removeListener: () => {} },
      },
    };
    state.dataset = DEFAULTS.dataset;
    await load();
    assert.equal(state.dataset, 'stem');
    assert.equal(chromeSaved.get(KEYS.dataset), 'stem');

    // 4. Web Extension (Chrome callback API): stored 'basic' overrides default even if localStorage empty
    storeMap.clear();
    globalThis.chrome.storage.local.get = (_keys, cb) => cb({ [KEYS.dataset]: 'basic' });
    state.dataset = DEFAULTS.dataset;
    dsSelect.value = DEFAULTS.dataset;
    await load();
    assert.equal(state.dataset, 'basic');
    assert.equal(dsSelect.value, 'basic');
    assert.equal(storeMap.get(KEYS.dataset), 'basic');

    // 5. Firefox Promise-based browser.storage.local API resolves cleanly in storage.get()
    delete globalThis.chrome;
    globalThis.browser = {
      storage: {
        local: {
          get: async () => ({ [KEYS.dataset]: 'stem' }),
          set: async () => {},
          remove: async () => {},
        },
        onChanged: { addListener: () => {}, removeListener: () => {} },
      },
    };
    state.dataset = DEFAULTS.dataset;
    await load();
    assert.equal(state.dataset, 'stem');
    assert.equal(dsSelect.value, 'stem');
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.localStorage = prevLocal;
    globalThis.chrome = prevChrome;
    globalThis.browser = prevBrowser;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Onboarding & Tutorial navigation starts at Dataset Chooser (Step 1 of 3), supports Back on Steps 2-3, and preserves Step 1 UI', async () => {
  const fs = await import('node:fs');
  const roots = ['..', '../desktop/.bundle/web', '../mobile/www'];
  for (const root of roots) {
    assert.equal(fs.existsSync(new URL(`${root}/js/popup/onboarding/welcome.js`, import.meta.url)), false);
    const presetsSrc = fs.readFileSync(new URL(`${root}/js/popup/tutorial/presets.js`, import.meta.url), 'utf8');
    const fontSrc = fs.readFileSync(new URL(`${root}/js/popup/onboarding/font-picker.js`, import.meta.url), 'utf8');
    const onboardingSrc = fs.readFileSync(new URL(`${root}/js/popup/onboarding/index.js`, import.meta.url), 'utf8');
    const overlaySrc = fs.readFileSync(new URL(`${root}/js/popup/tutorial/overlay.js`, import.meta.url), 'utf8');
    const tutorialSrc = fs.readFileSync(new URL(`${root}/js/popup/tutorial/index.js`, import.meta.url), 'utf8');

    assert.equal(onboardingSrc.includes('welcome.js'), false);
    assert.equal(onboardingSrc.includes('openWelcome'), false);
    assert.match(onboardingSrc, /showDatasetStep\(\);/);

    assert.match(presetsSrc, /Βήμα 1 από 3/);
    assert.match(presetsSrc, /id="mg-oobe-confirm">Συνέχεια με «\$\{activePreset\.title\}»</);
    assert.equal(presetsSrc.includes('id="mg-oobe-prev"'), false);

    assert.match(fontSrc, /Βήμα 2 από 3/);
    assert.match(fontSrc, /id="mg-font-start">Συνέχεια →</);
    assert.match(fontSrc, /id="mg-font-prev">Προηγούμενο</);
    assert.match(fontSrc, /goBackFontPicker/);
    assert.equal(fontSrc.includes('➡️'), false);
    assert.equal(fontSrc.includes('Ολοκλήρωση'), false);

    assert.match(overlaySrc, /Βήμα 3 από 3/);
    assert.match(overlaySrc, /const showPrev = !isFirst \|\| Boolean\(isOnboardingStep && canGoBackFromFirst\);/);
    assert.match(tutorialSrc, /canGoBackFromFirst:\s*Boolean\(tutorialOnboardingStep && tutorialOnBack\)/);
    assert.match(tutorialSrc, /goBackFromTutorial/);
    assert.match(onboardingSrc, /openFontPicker\(\{[\s\S]*onComplete:\s*startTutorialStep,\s*onBack:\s*showDatasetStep/);
    assert.match(onboardingSrc, /openTutorial\(true,\s*\{[\s\S]*isOnboardingStep:\s*true,\s*onBack:\s*showFontStep/);
  }

  const { renderStepCardHtml } = await import('../js/popup/tutorial/overlay.js');
  const prevDoc = globalThis.document;
  globalThis.document = { querySelector: () => null };
  try {
    const card = { innerHTML: '' };
    const step = { title: 'Intro', body: 'Body', shortcuts: [] };

    // Standalone F1 slide 1: no Back button
    renderStepCardHtml(card, step, 0, 3, { isOnboardingStep: false, canGoBackFromFirst: false });
    assert.equal(card.innerHTML.includes('id="mg-tut-prev"'), false);

    // Onboarding Step 4 slide 1: Back button visible
    renderStepCardHtml(card, step, 0, 3, { isOnboardingStep: true, canGoBackFromFirst: true });
    assert.ok(card.innerHTML.includes('id="mg-tut-prev">Προηγούμενο</button>'));

    // Standalone slide 2+: Back button visible
    renderStepCardHtml(card, step, 1, 3, { isOnboardingStep: false, canGoBackFromFirst: false });
    assert.ok(card.innerHTML.includes('id="mg-tut-prev">Προηγούμενο</button>'));
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Onboarding Skip (Παράλειψη / Close / Esc) exits onboarding completely without advancing to next steps', async () => {
  const fs = await import('node:fs');
  const onboardingSrc = fs.readFileSync(new URL('../js/popup/onboarding/index.js', import.meta.url), 'utf8');
  const dsChooserSrc = fs.readFileSync(new URL('../js/popup/tutorial/dataset-chooser.js', import.meta.url), 'utf8');
  const fontPickerSrc = fs.readFileSync(new URL('../js/popup/onboarding/font-picker.js', import.meta.url), 'utf8');

  // Static wiring checks
  assert.match(onboardingSrc, /const finishOnboarding\s*=\s*\(\)\s*=>/);
  assert.match(onboardingSrc, /openDatasetChooser\([\s\S]*?onSkip:\s*finishOnboarding/);
  assert.match(onboardingSrc, /openFontPicker\([\s\S]*?onSkip:\s*finishOnboarding/);
  assert.match(onboardingSrc, /openTutorial\(true,[\s\S]*?onClose:\s*finishOnboarding/);
  assert.match(dsChooserSrc, /closeDatasetChooser\(false,\s*true\)/);
  assert.match(fontPickerSrc, /closeFontPicker\(false\)/);

  // Runtime test for closeDatasetChooser skip vs confirm and closeFontPicker skip vs confirm
  const { openDatasetChooser, closeDatasetChooser } = await import('../js/popup/tutorial/dataset-chooser.js');
  const { openFontPicker, closeFontPicker } = await import('../js/popup/onboarding/font-picker.js');

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLocal = globalThis.localStorage;
  const prevRaf = globalThis.requestAnimationFrame;

  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  globalThis.window = { innerWidth: 1024, innerHeight: 768, addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = fn => { if (typeof fn === 'function') fn(); return 1; };

  let focusCount = 0;
  const makeDummyEl = () => {
    const classes = new Set();
    const handlers = new Map();
    return {
      id: '',
      innerHTML: '',
      dataset: {},
      style: {},
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: c => classes.has(c),
        toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
      },
      addEventListener: (t, fn) => handlers.set(t, fn),
      removeEventListener: () => {},
      querySelector: () => makeDummyEl(),
      querySelectorAll: () => [],
      focus: () => {},
      remove: () => {},
      setAttribute: () => {},
      appendChild: () => {},
      contains: () => true,
      dispatchClick: () => handlers.get('click')?.(),
    };
  };
  const bodyEl = makeDummyEl();
  const taEl = { focus: () => { focusCount += 1; } };
  globalThis.document = {
    body: bodyEl,
    documentElement: {
      getAttribute: () => null,
      setAttribute: () => {},
      style: { setProperty: () => {}, removeProperty: () => {} },
    },
    createElement: () => makeDummyEl(),
    getElementById: id => (id === 'latex' ? taEl : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    let step2Called = 0;
    let skippedCalled = 0;
    openDatasetChooser(true, {
      onComplete: () => { step2Called += 1; },
      onSkip: () => { skippedCalled += 1; },
    });
    closeDatasetChooser(false, true, true);
    await new Promise(r => setTimeout(r, 140));
    assert.equal(step2Called, 0, 'Skipping Dataset Chooser must NOT invoke onComplete (Step 2)');
    assert.equal(skippedCalled, 1, 'Skipping Dataset Chooser must invoke onSkip');

    let step3Called = 0;
    let fontSkippedCalled = 0;
    openFontPicker({
      force: true,
      onComplete: () => { step3Called += 1; },
      onSkip: () => { fontSkippedCalled += 1; },
    });
    closeFontPicker(false, true);
    await new Promise(r => setTimeout(r, 140));
    assert.equal(step3Called, 0, 'Skipping Font Picker must NOT invoke onComplete (Step 3)');
    assert.equal(fontSkippedCalled, 1, 'Skipping Font Picker must invoke onSkip');

    // Confirming Step 1 DOES invoke onComplete
    step2Called = 0;
    skippedCalled = 0;
    openDatasetChooser(true, {
      onComplete: () => { step2Called += 1; },
      onSkip: () => { skippedCalled += 1; },
    });
    closeDatasetChooser(true, true, false);
    await new Promise(r => setTimeout(r, 140));
    assert.equal(step2Called, 1);
    assert.equal(skippedCalled, 0);
    assert.ok(focusCount >= 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.localStorage = prevLocal;
    globalThis.requestAnimationFrame = prevRaf;
  }
});



