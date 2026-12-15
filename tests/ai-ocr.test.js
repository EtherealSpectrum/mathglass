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

test('Version 4.0.4 is synchronized across all platform manifests, updater, guides, and README', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const extManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const desktopPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'));
  const mobilePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'mobile', 'package.json'), 'utf8'));
  const gradle = fs.readFileSync(path.join(ROOT, 'mobile', 'android', 'app', 'build.gradle'), 'utf8');
  const updater = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'updater', 'index.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const desktopReadme = fs.readFileSync(path.join(ROOT, 'desktop', 'README.md'), 'utf8');
  const mobileReadme = fs.readFileSync(path.join(ROOT, 'mobile', 'README.md'), 'utf8');
  const guideHtml = fs.readFileSync(path.join(ROOT, 'ai-ocr-guide.html'), 'utf8');

  assert.equal(pkg.version, '4.0.4');
  assert.equal(extManifest.version, '4.0.4');
  assert.equal(extManifest.version_name, '4.0.4');
  assert.equal(desktopPkg.version, '4.0.4');
  assert.equal(mobilePkg.version, '4.0.4');
  assert.match(gradle, /versionCode\s+404/);
  assert.match(gradle, /versionName\s+['"]4\.0\.4['"]/);
  assert.match(updater, /CURRENT_VERSION\s*=\s*'4\.0\.4'/);
  assert.ok(readme.includes('# MathGlass `v4.0.4`'));
  assert.ok(desktopReadme.includes('v4.0.4'));
  assert.ok(mobileReadme.includes('4.0.4'));
  assert.ok(guideHtml.includes('MathGlass v4.0.4'));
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

test('Settings contains independent toggles, info button ("i"), expandable details, guide links, and BYOK API key input', () => {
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

  // Ensure BYOK API key input field exists in settings UI
  assert.ok(html.includes('id="byok-api-key-input"'));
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

    // Empty prompt + empty currentTex + no images -> 400
    const rBadAssist = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '   ', currentTex: '', mode: 'editor' }),
    });
    assert.equal(rBadAssist.status, 400);

    // Unsupported MIME type on AI assist image -> 415
    const rAssistBadMime = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Λύσε την άσκηση',
        mode: 'editor',
        images: [{ mimeType: 'application/pdf', imageBase64: 'AAAA' }],
      }),
    });
    assert.equal(rAssistBadMime.status, 415);

    // More than 4 images on AI assist -> 400
    const samplePng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const rAssistTooMany = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Σύγκρινε',
        images: new Array(5).fill({ mimeType: 'image/png', imageBase64: samplePng }),
      }),
    });
    assert.equal(rAssistTooMany.status, 400);

    // Image-only AI assist request without GEMINI_API_KEY passes validation -> 503
    const rAssistImgNoKey = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: '',
        currentTex: '',
        mode: 'editor',
        task: 'solve',
        images: [{ mimeType: 'image/png', imageBase64: samplePng }],
      }),
    });
    assert.equal(rAssistImgNoKey.status, 503);

    // Valid assist request without GEMINI_API_KEY -> 503 with helpful Greek error + README reference
    const rNoKey = await fetch(`${base}/api/ai/assist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Γράψε τη ρίζα του 2', mode: 'editor', task: 'convert' }),
    });
    assert.equal(rNoKey.status, 503);
    const noKeyJson = await rNoKey.json();
    assert.ok(noKeyJson.error && noKeyJson.error.includes('κλειδί API'));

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
        imageBase64: samplePng,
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

test('AI and OCR are supported across Web App, Extension, Desktop, and Android (disabled only in inline mode or via meta)', async () => {
  const seeded = makeStorage({
    latex_ai_feature_enabled: 'true',
    latex_ocr_feature_enabled: 'true',
  });

  // Web App, Extension, Desktop, and Android all support AI & OCR and respect saved toggles
  for (const ctx of [
    { location: { protocol: 'http:', search: '' } },
    { location: { protocol: 'chrome-extension:', search: '' } },
    { isDesktop: true, location: { protocol: 'file:', search: '' } },
    { isAndroid: true, location: { protocol: 'https:', search: '' } },
  ]) {
    const res = runUiInitWithButtons(seeded, ctx);
    assert.equal(res.rootAttrs['data-ai-ocr-supported'], 'true');
    assert.equal(res.rootAttrs['data-ai-enabled'], 'true');
    assert.equal(res.rootAttrs['data-ocr-enabled'], 'true');
    assert.equal(res.elements['#editor-ai-btn'].hidden, false);
    assert.equal(res.elements['#editor-ocr-btn'].hidden, false);
    assert.equal(res.elements['#notepad-ai-btn'].hidden, false);
    assert.equal(res.elements['#notepad-ocr-btn'].hidden, false);
  }

  // Inline iframe mode and explicit meta[mg-ai-ocr="disabled"] keep AI & OCR disabled
  for (const ctx of [
    { location: { protocol: 'chrome-extension:', search: '?mode=inline' } },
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

  // Desktop & Android bundles include AI/OCR UI, modules, and guide
  for (const [label, dir, htmlFile] of [
    ['desktop', path.join(ROOT, 'desktop', '.bundle', 'web'), 'popup.html'],
    ['mobile', path.join(ROOT, 'mobile', 'www'), 'index.html'],
  ]) {
    const htmlPath = path.join(dir, htmlFile);
    assert.ok(fs.existsSync(htmlPath), `Expected ${label} bundle HTML at ${htmlPath}`);
    const bundledHtml = fs.readFileSync(htmlPath, 'utf8');
    assert.equal(bundledHtml.includes('<meta name="mg-ai-ocr" content="disabled">'), false, `${label} bundle must not disable AI/OCR`);
    for (const requiredId of [
      'id="ai-ocr-settings-group"',
      'id="byok-api-key-input"',
      'id="editor-ai-btn"',
      'id="editor-ocr-btn"',
      'id="notepad-ai-btn"',
      'id="notepad-ocr-btn"',
      'id="ai-modal"',
      'id="ai-image-dropzone"',
      'id="ai-pick-img-btn"',
      'id="ai-camera-img-btn"',
      'id="ai-attachments-list"',
      'id="ocr-modal"',
    ]) {
      assert.ok(bundledHtml.includes(requiredId), `${label} bundle must include ${requiredId}`);
    }
    assert.equal(fs.existsSync(path.join(dir, 'ai-ocr-guide.html')), true, `${label} bundle must include ai-ocr-guide.html`);
    assert.equal(fs.existsSync(path.join(dir, 'js', 'ai-ocr-guide.js')), true, `${label} bundle must include js/ai-ocr-guide.js`);
    assert.equal(fs.existsSync(path.join(dir, 'js', 'popup', 'ai-ocr', 'index.js')), true, `${label} bundle must include js/popup/ai-ocr/index.js`);
  }

  // Verify standalone BYOK transport helpers in js/popup/ai-ocr/index.js
  const aiOcrSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'ai-ocr', 'index.js'), 'utf8');
  assert.ok(aiOcrSrc.includes('export function resolveAiExecutionMode('));
  assert.ok(aiOcrSrc.includes('export async function requestGeminiAssistDirect('));
  assert.ok(aiOcrSrc.includes('export async function requestGeminiOcrDirect('));
  assert.ok(aiOcrSrc.includes('generativelanguage.googleapis.com/v1beta/models'));
  assert.ok(aiOcrSrc.includes("'x-goog-api-key'"));

  const domSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'dom.js'), 'utf8');
  assert.equal(domSrc.includes("document.documentElement?.getAttribute?.('data-desktop') === 'true'"), true); // inside isWebAppMode only
  const { pathToFileURL } = require('node:url');
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevLoc = global.location;
  try {
    global.window = {};
    global.document = {
      documentElement: {
        getAttribute: name => (name === 'data-desktop' ? 'true' : null),
      },
    };
    global.location = { protocol: 'file:', search: '?mode=desktop' };
    const mod = await import(pathToFileURL(path.join(ROOT, 'js', 'popup', 'ai-ocr', 'index.js')).href);
    const desktopExec = mod.resolveAiExecutionMode('/api/ai/assist');
    assert.equal(desktopExec.transport, 'direct-gemini');

    global.document = {
      documentElement: {
        getAttribute: name => (name === 'data-web-app' ? 'true' : null),
      },
    };
    global.location = { protocol: 'http:', search: '' };
    const webExec = mod.resolveAiExecutionMode('/api/ai/assist');
    assert.equal(webExec.transport, 'server');
    assert.equal(webExec.endpoint, '/api/ai/assist');

    await assert.rejects(
      () => mod.requestGeminiAssistDirect({ apiKey: '   ', prompt: 'x^2', mode: 'editor', task: 'convert' }),
      /BYOK|κλειδί/i,
    );

    let capturedUrl = '';
    let capturedOpts = null;
    const assistRes = await mod.requestGeminiAssistDirect({
      apiKey: 'AIzaTestKey123',
      prompt: 'Ρίζα 2',
      currentTex: '',
      mode: 'editor',
      task: 'convert',
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedOpts = opts;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{ text: JSON.stringify({ output: '\\sqrt{2}', explanation: 'Τετραγωνική ρίζα του 2.' }) }],
              },
            }],
          }),
        };
      },
    });
    assert.ok(capturedUrl.includes('gemini-4-hydrogen:generateContent'));
    assert.equal(capturedOpts.headers['x-goog-api-key'], 'AIzaTestKey123');
    assert.equal(assistRes.output, '\\sqrt{2}');
    assert.equal(assistRes.explanation, 'Τετραγωνική ρίζα του 2.');

    const assistImgRes = await mod.requestGeminiAssistDirect({
      apiKey: 'AIzaTestKey123',
      prompt: 'Λύσε την άσκηση',
      currentTex: '',
      mode: 'editor',
      task: 'solve',
      images: [
        { mimeType: 'image/png', base64: 'IMG1' },
        { mimeType: 'image/jpeg', base64: 'IMG2' },
      ],
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        assert.equal(body.contents[0].parts.length, 3);
        assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'image/png');
        assert.equal(body.contents[0].parts[0].inlineData.data, 'IMG1');
        assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/jpeg');
        assert.equal(body.contents[0].parts[1].inlineData.data, 'IMG2');
        assert.ok(body.contents[0].parts[2].text.includes('Συνημμένες εικόνες: 2'));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{ text: JSON.stringify({ output: 'x = 5', explanation: 'Από τις συνημμένες εικόνες.' }) }],
              },
            }],
          }),
        };
      },
    });
    assert.equal(assistImgRes.output, 'x = 5');

    const ocrRes = await mod.requestGeminiOcrDirect({
      apiKey: 'AIzaTestKey123',
      imageBase64: 'AAAA',
      mimeType: 'image/png',
      mode: 'editor',
      hint: '',
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'image/png');
        assert.equal(body.contents[0].parts[0].inlineData.data, 'AAAA');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{ text: JSON.stringify({ output: '\\frac{a}{b}', notes: 'Καθαρή ανάγνωση.' }) }],
              },
            }],
          }),
        };
      },
    });
    assert.equal(ocrRes.output, '\\frac{a}{b}');
    assert.equal(ocrRes.notes, 'Καθαρή ανάγνωση.');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.location = prevLoc;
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


