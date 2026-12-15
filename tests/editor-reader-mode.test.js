import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Editor preview-controls places #preview-inline-btn left of #follow-led-btn and #editor-reader-btn after #follow-led-btn', () => {
  const html = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const controlsMatch = html.match(/<div class="preview-controls">([\s\S]*?)<\/div>\s*<div class="preview-wrap"/);
  assert.ok(controlsMatch, 'Expected .preview-controls block in popup.html');
  const block = controlsMatch[1];

  const inlineIdx = block.indexOf('id="preview-inline-btn"');
  const followIdx = block.indexOf('id="follow-led-btn"');
  const readerIdx = block.indexOf('id="editor-reader-btn"');

  assert.ok(inlineIdx >= 0, 'Missing #preview-inline-btn');
  assert.ok(followIdx >= 0, 'Missing #follow-led-btn');
  assert.ok(readerIdx >= 0, 'Missing #editor-reader-btn');
  assert.ok(inlineIdx < followIdx, 'Expected #preview-inline-btn to the left of #follow-led-btn');
  assert.ok(followIdx < readerIdx, 'Expected #editor-reader-btn after #follow-led-btn');
});

test('Editor Reader Mode module and CSS rules mirror Notepad Reader Mode cleanly', () => {
  const viewModeJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'preview', 'view-mode.js'), 'utf8');
  assert.ok(viewModeJs.includes("export function getEditorViewMode()"));
  assert.ok(viewModeJs.includes("export function setEditorViewMode(mode, opts = {})"));
  assert.ok(viewModeJs.includes("export function initEditorViewMode(ac)"));
  assert.ok(viewModeJs.includes("window.__toggleEditorReaderMode"));
  assert.ok(viewModeJs.includes("type: 'latex-panel-reader-mode'"));

  const previewIndexJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'preview', 'index.js'), 'utf8');
  assert.ok(previewIndexJs.includes("initEditorViewMode(ac)"));

  const renderJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'preview', 'render.js'), 'utf8');
  assert.ok(renderJs.includes("'editor-reader-mode'"));

  const adaptiveJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'settings', 'adaptive-theme.js'), 'utf8');
  assert.ok(adaptiveJs.includes("'editor-reader-mode'"));

  const layoutManagerJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'layout', 'layout-manager.js'), 'utf8');
  assert.ok(layoutManagerJs.includes("$('#editor-reader-btn')"));

  const fixCss = fs.readFileSync(path.join(ROOT, 'css', 'notepad-placeholder-fix.css'), 'utf8');
  assert.ok(fixCss.includes('.preview-controls button.notepad-reader-btn'));
  assert.ok(fixCss.includes('body:not(.notepad-open).editor-reader-mode .preview-outer'));
  assert.ok(fixCss.includes(':root[data-desktop="true"] body:not(.notepad-open).editor-reader-mode .preview-outer'));

  const layoutCss = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'layout', 'layout-styles.css'), 'utf8');
  assert.ok(layoutCss.includes('body:not(.notepad-open).editor-reader-mode main'));
  assert.ok(layoutCss.includes('body:not(.notepad-open).editor-reader-mode .preview-outer'));
});

test('Shortcuts and floating-panel host integrate Editor Reader Mode', () => {
  const dispatchJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'dispatch.js'), 'utf8');
  assert.ok(dispatchJs.includes('window.__toggleEditorReaderMode?.()'));
  assert.ok(dispatchJs.includes('window.__getEditorViewMode?.()'));

  const shortcutsIndexJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'index.js'), 'utf8');
  assert.ok(shortcutsIndexJs.includes("window.__getEditorViewMode?.() === 'reader'"));
  assert.ok(shortcutsIndexJs.includes("window.__toggleEditorReaderMode?.(false)"));
  assert.ok(shortcutsIndexJs.includes("document.body.classList.contains('editor-reader-mode')"));

  const hintsJs = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'shortcuts', 'hints.js'), 'utf8');
  assert.ok(hintsJs.includes("'#editor-reader-btn'"));

  const floatingJs = fs.readFileSync(path.join(ROOT, 'js', 'content', 'floating-panel.js'), 'utf8');
  assert.ok(floatingJs.includes("d.editorViewMode === 'reader'"));
});

test('Desktop and mobile bundles stay synced with root popup.html and view-mode.js', () => {
  const expectedBundledHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  const desktopHtml = fs.readFileSync(path.join(ROOT, 'desktop', '.bundle', 'web', 'popup.html'), 'utf8');
  const mobileHtml = fs.readFileSync(path.join(ROOT, 'mobile', 'www', 'popup.html'), 'utf8');
  assert.equal(desktopHtml, expectedBundledHtml);
  assert.equal(mobileHtml, expectedBundledHtml);

  const rootVm = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'preview', 'view-mode.js'), 'utf8');
  const desktopVm = fs.readFileSync(path.join(ROOT, 'desktop', '.bundle', 'web', 'js', 'popup', 'preview', 'view-mode.js'), 'utf8');
  const mobileVm = fs.readFileSync(path.join(ROOT, 'mobile', 'www', 'js', 'popup', 'preview', 'view-mode.js'), 'utf8');
  assert.equal(desktopVm, rootVm);
  assert.equal(mobileVm, rootVm);
});
