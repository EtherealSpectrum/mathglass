'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function makeStorage(seed = {}) {
  const data = { ...seed };
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? String(data[k]) : null;
    },
    setItem(k, v) {
      data[k] = String(v);
    },
    removeItem(k) {
      delete data[k];
    },
    _data: data,
  };
}

function makeFakeElement(tag = 'button') {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  return {
    tagName: tag.toUpperCase(),
    hidden: false,
    className: '',
    attrs,
    classList: {
      add: (...xs) => xs.forEach(x => classes.add(x)),
      remove: (...xs) => xs.forEach(x => classes.delete(x)),
      toggle: (x, force) => {
        if (force === true) { classes.add(x); return true; }
        if (force === false) { classes.delete(x); return false; }
        if (classes.has(x)) { classes.delete(x); return false; }
        classes.add(x);
        return true;
      },
      contains: x => classes.has(x),
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] ?? null; },
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
  };
}

function runUiInitWithButtons(localStorage, ctx = {}) {
  const elements = {
    '#editor-ai-btn': makeFakeElement('button'),
    '#editor-ocr-btn': makeFakeElement('button'),
    '#notepad-ai-btn': makeFakeElement('button'),
    '#notepad-ocr-btn': makeFakeElement('button'),
    '#toggle-group': makeFakeElement('div'),
    '#settings-btn': makeFakeElement('button'),
  };
  const rootAttrs = {};
  const code = fs.readFileSync(path.join(ROOT, 'js', 'ui-init.js'), 'utf8');
  const sandbox = {
    document: {
      documentElement: {
        style: { setProperty() {} },
        setAttribute(k, v) { rootAttrs[k] = String(v); },
        getAttribute(k) { return rootAttrs[k] ?? null; },
      },
      body: {
        classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      },
      querySelector: sel => (sel === 'meta[name="mg-ai-ocr"]' && ctx.metaDisabled
        ? { getAttribute: k => (k === 'content' ? 'disabled' : null) }
        : (elements[sel] || null)),
      getElementById: id => elements[`#${id}`] || null,
      addEventListener() {},
    },
    window: {
      mathglassDesktop: ctx.isDesktop ? { isDesktop: true } : null,
      MathGlassAndroid: ctx.isAndroid ? {} : undefined,
    },
    ...(ctx.location ? { location: ctx.location } : {}),
    localStorage,
    Number,
    Math,
    String,
    Array,
    JSON,
    Boolean,
    Promise,
  };
  vm.runInNewContext(code, sandbox);
  return { elements, rootAttrs };
}

test('Version 4.0.2 is synchronized across all platform manifests, updater, and README', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const extManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const desktopPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'));
  const mobilePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'package.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(ROOT, 'mobile', 'android', 'app', 'build.gradle'), 'utf8');
  const updater = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'updater', 'index.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

  assert.equal(pkg.version, '4.0.2');
  assert.equal(extManifest.version_name, '4.0.2');
  assert.equal(desktopPkg.version, '4.0.2');
  assert.equal(mobilePkg.version, '4.0.2');
  assert.match(gradle, /versionName\s+['"]4\.0\.2['"]/);
  assert.match(updater, /CURRENT_VERSION\s*=\s*'4\.0\.2'/);
  assert.ok(readme.includes('# MathGlass `v4.0.2`'));
  assert.equal(readme.includes('4.0.0-beta.2'), false);
});

test('AI and OCR panel buttons start hidden by default and toggle independently', () => {
  const constantsSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'constants.js'), 'utf8');
  assert.match(constantsSrc, /aiFeatureEnabled:\s*false/);
  assert.match(constantsSrc, /ocrFeatureEnabled:\s*false/);

  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  for (const id of ['editor-ai-btn', 'editor-ocr-btn', 'notepad-ai-btn', 'notepad-ocr-btn']) {
    const tagMatch = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
    assert.ok(tagMatch, `Expected button #${id} in popup.html`);
    assert.ok(/\bhidden\b/.test(tagMatch[0]), `Button #${id} must start hidden in HTML`);
  }

  const visualsSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'visuals.js'), 'utf8');
  assert.ok(visualsSrc.includes("panelBtn.classList.toggle('hidden', !on)"));

  // Default state: all hidden
  const fresh = runUiInitWithButtons(makeStorage());
  assert.equal(fresh.rootAttrs['data-ai-enabled'], 'false');
  assert.equal(fresh.rootAttrs['data-ocr-enabled'], 'false');
  assert.equal(fresh.elements['#editor-ai-btn'].hidden, true);
  assert.equal(fresh.elements['#notepad-ai-btn'].hidden, true);
  assert.equal(fresh.elements['#editor-ocr-btn'].hidden, true);
  assert.equal(fresh.elements['#notepad-ocr-btn'].hidden, true);
  assert.equal(fresh.elements['#editor-ai-btn'].classList.contains('hidden'), true);
  assert.equal(fresh.elements['#notepad-ai-btn'].classList.contains('hidden'), true);

  // Only AI enabled
  const aiOnly = runUiInitWithButtons(makeStorage({ latex_ai_feature_enabled: 'true' }));
  assert.equal(aiOnly.rootAttrs['data-ai-enabled'], 'true');
  assert.equal(aiOnly.rootAttrs['data-ocr-enabled'], 'false');
  assert.equal(aiOnly.elements['#editor-ai-btn'].hidden, false);
  assert.equal(aiOnly.elements['#notepad-ai-btn'].hidden, false);
  assert.equal(aiOnly.elements['#editor-ai-btn'].classList.contains('hidden'), false);
  assert.equal(aiOnly.elements['#notepad-ai-btn'].classList.contains('hidden'), false);
  assert.equal(aiOnly.elements['#editor-ocr-btn'].hidden, true);
  assert.equal(aiOnly.elements['#notepad-ocr-btn'].hidden, true);

  // Only OCR enabled
  const ocrOnly = runUiInitWithButtons(makeStorage({ latex_ocr_feature_enabled: 'true' }));
  assert.equal(ocrOnly.rootAttrs['data-ai-enabled'], 'false');
  assert.equal(ocrOnly.rootAttrs['data-ocr-enabled'], 'true');
  assert.equal(ocrOnly.elements['#editor-ai-btn'].hidden, true);
  assert.equal(ocrOnly.elements['#notepad-ai-btn'].hidden, true);
  assert.equal(ocrOnly.elements['#editor-ocr-btn'].hidden, false);
  assert.equal(ocrOnly.elements['#notepad-ocr-btn'].hidden, false);
  assert.equal(ocrOnly.elements['#editor-ocr-btn'].classList.contains('hidden'), false);
  assert.equal(ocrOnly.elements['#notepad-ocr-btn'].classList.contains('hidden'), false);
});

test('Settings contains independent toggles, info button ("i"), expandable details, guide links, and no API key inputs', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  assert.ok(html.includes('id="ai-feature-toggle"'));
  assert.ok(html.includes('id="ocr-feature-toggle"'));
  assert.ok(html.includes('id="ai-ocr-info-btn"'));
  assert.ok(html.includes('id="ai-ocr-info-panel"'));
  assert.ok(html.includes('id="ai-ocr-more-btn"'));
  assert.ok(html.includes('id="ai-ocr-more-details"'));
  assert.ok(html.includes('href="ai-ocr-guide.html"'));
  assert.ok(fs.existsSync(path.join(ROOT, 'ai-ocr-guide.html')));
  assert.ok(html.includes('https://github.com/EtherealSpectrum/mathglass#ai-ocr'));
  assert.ok(html.includes('https://aistudio.google.com/apikey'));
  assert.ok(html.includes('https://ai.google.dev/gemini-api/docs'));

  // Ensure no API key input fields exist anywhere in HTML or JS UI
  assert.equal(/<input[^>]*(api[_-]?key|gemini)/i.test(html), false);
});

test('Server /api/ai/assist and /api/ai/ocr validate payloads and missing API key cleanly', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete require.cache[require.resolve(path.join(ROOT, 'server.js'))];
  const { app } = require(path.join(ROOT, 'server.js'));

  const server = await new Promise(resolve => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // Bundled MathGlass AI/OCR guide page resolves cleanly
    const rGuide = await fetch(`${base}/ai-ocr-guide.html`);
    assert.equal(rGuide.status, 200);
    const guideHtml = await rGuide.text();
    assert.ok(guideHtml.includes('MathGlass'));

    // Empty prompt + empty currentTex -> 400
    const rBadAssist = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '   ', currentTex: '', mode: 'editor' }),
    });
    assert.equal(rBadAssist.status, 400);

    // Valid assist request without GEMINI_API_KEY -> 503 with helpful Greek error + README reference
    const rNoKey = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Γράψε τη ρίζα του 2', mode: 'editor', task: 'convert' }),
    });
    assert.equal(rNoKey.status, 503);
    const noKeyJson = await rNoKey.json();
    assert.ok(noKeyJson.error && noKeyJson.error.includes('GEMINI_API_KEY'));

    // Unsupported MIME type -> 415
    const rBadMime = await fetch(`${base}/api/ai/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mimeType: 'application/pdf', imageBase64: 'AAAA' }),
    });
    assert.equal(rBadMime.status, 415);

    // Valid OCR payload without GEMINI_API_KEY -> 503
    const rOcrNoKey = await fetch(`${base}/api/ai/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mimeType: 'image/png',
        imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        mode: 'editor',
      }),
    });
    assert.equal(rOcrNoKey.status, 503);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
  }
});

test('AI and OCR modals style run buttons cleanly, avoid truncated footer labels, and disable empty result actions', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  for (const id of [
    'copy-ai-result',
    'insert-ai-result',
    'replace-ai-result',
    'copy-ocr-result',
    'insert-ocr-result',
    'replace-ocr-result',
  ]) {
    const tagMatch = html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`));
    assert.ok(tagMatch, `Expected button #${id} in popup.html`);
    assert.ok(/\bdisabled\b/.test(tagMatch[0]), `Result action #${id} should start disabled until output is present`);
  }

  const aiOcrJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'ai-ocr', 'index.js'), 'utf8');
  assert.ok(aiOcrJs.includes('function syncResultActionButtons('));

  const css = fs.readFileSync(path.join(ROOT, 'css', 'v350-additions.css'), 'utf8');
  assert.ok(css.includes('.mg-ai-action-row .btn-apply'));
  assert.ok(css.includes('.mg-ai-modal-footer button'));
  assert.ok(css.includes('flex: 0 0 auto;'));
  assert.ok(css.includes('white-space: nowrap;'));
});

test('AI and OCR are restricted to Web App only and stripped from Extension, Desktop, and Android', () => {
  const seeded = makeStorage({
    latex_ai_feature_enabled: 'true',
    latex_ocr_feature_enabled: 'true',
  });

  // Web App allows saved toggles
  const webCtx = runUiInitWithButtons(seeded, { location: { protocol: 'http:', search: '' } });
  assert.equal(webCtx.rootAttrs['data-ai-ocr-supported'], 'true');
  assert.equal(webCtx.rootAttrs['data-ai-enabled'], 'true');
  assert.equal(webCtx.rootAttrs['data-ocr-enabled'], 'true');

  // Extension, Desktop, Android, and meta[mg-ai-ocr="disabled"] force AI & OCR off
  for (const ctx of [
    { location: { protocol: 'chrome-extension:', search: '' } },
    { isDesktop: true, location: { protocol: 'file:', search: '' } },
    { isAndroid: true, location: { protocol: 'https:', search: '' } },
    { metaDisabled: true, location: { protocol: 'http:', search: '' } },
  ]) {
    const res = runUiInitWithButtons(seeded, ctx);
    assert.equal(res.rootAttrs['data-ai-ocr-supported'], 'false');
    assert.equal(res.rootAttrs['data-ai-enabled'], 'false');
    assert.equal(res.rootAttrs['data-ocr-enabled'], 'false');
    assert.equal(res.elements['#editor-ai-btn'].hidden, true);
    assert.equal(res.elements['#editor-ocr-btn'].hidden, true);
    assert.equal(res.elements['#notepad-ai-btn'].hidden, true);
    assert.equal(res.elements['#notepad-ocr-btn'].hidden, true);
  }

  // Desktop & Android bundles exclude AI/OCR UI, modules, and guide
  for (const [label, dir, htmlFile] of [
    ['desktop', path.join(ROOT, 'desktop', '.bundle', 'web'), 'popup.html'],
    ['mobile', path.join(ROOT, 'mobile', 'www'), 'index.html'],
  ]) {
    const htmlPath = path.join(dir, htmlFile);
    assert.ok(fs.existsSync(htmlPath), `Expected ${label} bundle HTML at ${htmlPath}`);
    const bundledHtml = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(bundledHtml.includes('<meta name="mg-ai-ocr" content="disabled">'), `${label} bundle must disable AI/OCR meta`);
    for (const forbidden of [
      'id="ai-ocr-settings-group"',
      'id="editor-ai-btn"',
      'id="editor-ocr-btn"',
      'id="notepad-ai-btn"',
      'id="notepad-ocr-btn"',
      'id="ai-modal"',
      'id="ocr-modal"',
    ]) {
      assert.equal(bundledHtml.includes(forbidden), false, `${label} bundle must omit ${forbidden}`);
    }
    assert.equal(fs.existsSync(path.join(dir, 'ai-ocr-guide.html')), false, `${label} bundle must exclude ai-ocr-guide.html`);
    assert.equal(fs.existsSync(path.join(dir, 'js', 'popup', 'ai-ocr')), false, `${label} bundle must exclude js/popup/ai-ocr`);
  }
});

test('Server returns 404 (not popup.html) for missing BusyTeX WASM/static assets so remote CDN fallback triggers cleanly', async () => {
  delete require.cache[require.resolve(path.join(ROOT, 'server.js'))];
  const { app } = require(path.join(ROOT, 'server.js'));
  const server = await new Promise(resolve => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    for (const rel of ['/lib/busytex/busytex.wasm', '/lib/busytex/busytex.wasm.part00', '/lib/missing-file.js']) {
      const r = await fetch(`${base}${rel}`);
      assert.equal(r.status, 404, `Expected 404 for ${rel}, got ${r.status}`);
    }
    const rChunk = await fetch(`${base}/lib/busytex/busytex-chunks.json`);
    assert.equal(rChunk.status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }

  const pipelineSrc = fs.readFileSync(path.join(ROOT, 'lib', 'busytex', 'busytex_pipeline.js'), 'utf8');
  assert.ok(pipelineSrc.includes('text/html'), 'BusytexPipeline must reject HTML masquerading as binary assets');
});


