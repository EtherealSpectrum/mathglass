import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseInkBoxAttr,
  resolveImgInkRect,
  computeSyncLayerTransform,
  buildBusyTexHtmlMarkup,
} from '../js/core/busytex/sync-layer.js';
import { isUnarySignAt } from '../js/core/latex/parsing.js';
import { makeProbeTex, buildProbePass } from '../js/core/latex-click/probe-builder.js';
import { buildSelectionRects } from '../js/core/latex-click/selection.js';
import { CARET_TEX, injectLatexCaret } from '../js/popup/preview/caret.js';

test('parseInkBoxAttr parses valid bounds and rejects invalid inputs', () => {
  assert.deepEqual(parseInkBoxAttr('0.05,0.1,0.9,0.8'), {
    leftFrac: 0.05,
    topFrac: 0.1,
    widthFrac: 0.9,
    heightFrac: 0.8,
  });
  assert.equal(parseInkBoxAttr(''), null);
  assert.equal(parseInkBoxAttr(null), null);
  assert.equal(parseInkBoxAttr('0.1,0.1,0'), null);
  assert.equal(parseInkBoxAttr('0.5,0.1,0.6,0.5'), null);
  assert.equal(parseInkBoxAttr('-0.1,0.1,0.5,0.5'), null);
});

test('resolveImgInkRect maps inkBox fractions onto rendered image rect', () => {
  const imgRect = { left: 100, top: 40, width: 200, height: 100 };
  assert.deepEqual(resolveImgInkRect(imgRect, null), {
    left: 100,
    top: 40,
    width: 200,
    height: 100,
  });
  const resolved = resolveImgInkRect(imgRect, {
    leftFrac: 0.1,
    topFrac: 0.2,
    widthFrac: 0.8,
    heightFrac: 0.5,
  });
  assert.ok(Math.abs(resolved.left - 120) < 1e-6);
  assert.ok(Math.abs(resolved.top - 60) < 1e-6);
  assert.ok(Math.abs(resolved.width - 160) < 1e-6);
  assert.ok(Math.abs(resolved.height - 50) < 1e-6);
});

test('computeSyncLayerTransform aligns ink-to-ink and guards tiny-glyph distortion', () => {
  const boxRect = { left: 10, top: 20 };
  const normal = computeSyncLayerTransform(
    { left: 20, top: 25, width: 160, height: 48 },
    { left: 14, top: 22, width: 200, height: 60 },
    boxRect
  );
  assert.ok(Math.abs(normal.sx - 0.8) < 1e-6);
  assert.ok(Math.abs(normal.sy - 0.8) < 1e-6);
  // imgLeft = 10, offLeft = 4 => tx = 10 - 4 * 0.8 = 6.8
  assert.ok(Math.abs(normal.tx - 6.8) < 1e-6);
  // imgTop = 5, offTop = 2 => ty = 5 - 2 * 0.8 = 3.4
  assert.ok(Math.abs(normal.ty - 3.4) < 1e-6);

  // Thin tall glyph (svg width < 8, height >= 12) should clamp sx near sy and center-align X
  const thinTall = computeSyncLayerTransform(
    { left: 50, top: 20, width: 12, height: 24 },
    { left: 50, top: 20, width: 4, height: 30 },
    { left: 50, top: 20 }
  );
  // sy = 24 / 30 = 0.8; rawSx = 3.0 -> clamped to sy * 1.28 = 1.024
  assert.ok(Math.abs(thinTall.sy - 0.8) < 1e-6);
  assert.ok(Math.abs(thinTall.sx - 0.8 * 1.28) < 1e-6);

  // Tiny dot (width < 8, height < 8) clamps within [0.65, 1.35]
  const tinyDot = computeSyncLayerTransform(
    { left: 50, top: 20, width: 10, height: 10 },
    { left: 50, top: 20, width: 2, height: 2 },
    { left: 50, top: 20 }
  );
  assert.equal(tinyDot.sx, 1.35);
  assert.equal(tinyDot.sy, 1.35);
});

test('buildBusyTexHtmlMarkup emits data-ink-box attribute when inkBox is present', () => {
  const html = buildBusyTexHtmlMarkup(
    {
      dataUrl: 'data:image/png;base64,abc',
      widthEm: 4.5,
      heightEm: 1.5,
      inkBox: { leftFrac: 0.02, topFrac: 0.04, widthFrac: 0.96, heightFrac: 0.92 },
    },
    true,
    false,
    '<mjx-container></mjx-container>',
    'x^2'
  );
  assert.ok(html.includes('data-ink-box="0.02000,0.04000,0.96000,0.92000"'));
  assert.ok(html.includes('class="mg-busytex-sync-layer"'));
});

test('isUnarySignAt distinguishes unary and binary signs in LaTeX', () => {
  const s1 = '-b + x - y';
  assert.equal(isUnarySignAt(s1, 0), true);
  assert.equal(isUnarySignAt(s1, 3), false);
  assert.equal(isUnarySignAt(s1, 7), false);

  const s2 = '\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}';
  assert.equal(isUnarySignAt(s2, s2.indexOf('-b')), true);
  assert.equal(isUnarySignAt(s2, s2.indexOf('-4ac')), false);

  const s3 = 'a = -5, (-x), x^{-2}, \\pm -k';
  assert.equal(isUnarySignAt(s3, s3.indexOf('-5')), true);
  assert.equal(isUnarySignAt(s3, s3.indexOf('-x')), true);
  assert.equal(isUnarySignAt(s3, s3.indexOf('-2')), true);
  assert.equal(isUnarySignAt(s3, s3.indexOf('-k')), true);
});

test('makeProbeTex and buildProbePass use \\smash and preserve unary signs', () => {
  const probe = makeProbeTex(1);
  assert.ok(probe.startsWith('\\smash{\\rlap{'));

  const tex = '\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}';
  const { probedTex } = buildProbePass(tex);
  const mathordMatches = probedTex.match(/\\mathord\{-\}/g) || [];
  assert.equal(mathordMatches.length, 1, 'expected exactly 1 \\mathord{-} for unary -b (binary -4ac must remain untouched)');
});

test('injectLatexCaret uses \\smash caret and preserves unary minus when caret precedes -b', () => {
  assert.ok(CARET_TEX.startsWith('\\smash{\\rlap{'));

  const tex = '\\frac{-b + c}{2a}';
  const beforeUnary = injectLatexCaret(tex, tex.indexOf('-b'));
  assert.ok(beforeUnary.includes(`${CARET_TEX}\\mathord{-}b`));

  const beforeBinary = injectLatexCaret('b^2 - 4ac', 4);
  assert.ok(!beforeBinary.includes('\\mathord{-}'));
});

test('buildSelectionRects merges baseline math segments into unified rect and avoids 3px minus stripe', () => {
  // Simulate b^2 - 4ac where b^2 top is higher (because of ^2) while baseline aligns closely
  const probes = [
    { offset: 0, scopeId: 1, left: 100, right: 101, top: 20, bottom: 52, ruleTop: 32, ruleBottom: 50, groupTop: 18, groupBottom: 54 },
    { offset: 3, scopeId: 1, left: 132, right: 133, top: 20, bottom: 52, ruleTop: 32, ruleBottom: 50, groupTop: 18, groupBottom: 54 },
    { offset: 4, scopeId: 1, left: 158, right: 159, top: 32, bottom: 50, ruleTop: 32, ruleBottom: 50, groupTop: 18, groupBottom: 54 },
    { offset: 7, scopeId: 1, left: 215, right: 216, top: 30, bottom: 52, ruleTop: 32, ruleBottom: 50, groupTop: 18, groupBottom: 54 },
  ];
  const inkBoxes = [
    // b^2
    { left: 100, right: 131, top: 20, bottom: 50 },
    // minus bar only ~3px tall
    { left: 134, right: 156, top: 38, bottom: 41 },
    // 4ac
    { left: 159, right: 215, top: 30, bottom: 50 },
  ];

  const rects = buildSelectionRects(probes, 'b^2-4ac', 0, 7, inkBoxes);
  assert.equal(rects.length, 1, `expected 1 merged rect for b^2-4ac, got ${rects.length}: ${JSON.stringify(rects)}`);
  assert.ok(rects[0].height >= 28, `expected full formula height, got ${rects[0].height}`);
  assert.ok(rects[0].width >= 115, `expected full width across b^2-4ac, got ${rects[0].width}`);
});

test('buildSelectionRects merges b + ^2 (script scope) + - + 4ac into one rect without merging fraction denominator', () => {
  const probes = [
    // numerator scope 1: b (0..1), - (3..4), 4ac (4..7)
    { offset: 0, scopeId: 1, left: 100, right: 101, top: 24, bottom: 48, ruleTop: 26, ruleBottom: 46, groupTop: 22, groupBottom: 50 },
    { offset: 1, scopeId: 1, left: 112, right: 113, top: 24, bottom: 48, ruleTop: 26, ruleBottom: 46, groupTop: 22, groupBottom: 50 },
    // superscript ^2 in scope 2: 2 (2..3) sits higher than b!
    { offset: 2, scopeId: 2, left: 112, right: 113, top: 17, bottom: 33, ruleTop: 18, ruleBottom: 32, groupTop: 16, groupBottom: 34 },
    { offset: 3, scopeId: 2, left: 123, right: 124, top: 17, bottom: 33, ruleTop: 18, ruleBottom: 32, groupTop: 16, groupBottom: 34 },
    // back in scope 1: -4ac
    { offset: 3, scopeId: 1, left: 124, right: 125, top: 28, bottom: 46, ruleTop: 28, ruleBottom: 46, groupTop: 22, groupBottom: 50 },
    { offset: 4, scopeId: 1, left: 145, right: 146, top: 24, bottom: 48, ruleTop: 26, ruleBottom: 46, groupTop: 22, groupBottom: 50 },
    { offset: 7, scopeId: 1, left: 190, right: 191, top: 24, bottom: 48, ruleTop: 26, ruleBottom: 46, groupTop: 22, groupBottom: 50 },
    // denominator scope 3: 2a (10..12) directly below
    { offset: 10, scopeId: 3, left: 130, right: 131, top: 62, bottom: 84, ruleTop: 64, ruleBottom: 82, groupTop: 60, groupBottom: 86 },
    { offset: 12, scopeId: 3, left: 160, right: 161, top: 62, bottom: 84, ruleTop: 64, ruleBottom: 82, groupTop: 60, groupBottom: 86 },
  ];
  const inkBoxes = [
    { left: 100, right: 112, top: 24, bottom: 46 },
    { left: 112, right: 123, top: 17, bottom: 32 },
    { left: 125, right: 143, top: 36, bottom: 39 },
    { left: 145, right: 190, top: 24, bottom: 46 },
    { left: 130, right: 160, top: 64, bottom: 82 },
  ];

  // Numerator only
  const numOnly = buildSelectionRects(probes, 'b^2-4ac   2a', 0, 7, inkBoxes);
  assert.equal(numOnly.length, 1, `expected 1 merged rect for numerator b^2-4ac, got ${JSON.stringify(numOnly)}`);
  assert.ok(numOnly[0].top <= 17 && numOnly[0].top + numOnly[0].height >= 46);
  assert.ok(numOnly[0].left <= 100 && numOnly[0].left + numOnly[0].width >= 190);

  // Numerator + Denominator
  const both = buildSelectionRects(probes, 'b^2-4ac   2a', 0, 12, inkBoxes);
  assert.equal(both.length, 2, `expected numerator and denominator to remain 2 separate rects, got ${JSON.stringify(both)}`);

  // Outer scope spans entire b^2 [0..3] while script scope spans ^2 [2..3] 100% inside it
  const outerAndInnerProbes = [
    { offset: 0, scopeId: 1, left: 280, right: 281, top: 24.5, bottom: 65, ruleTop: 26, ruleBottom: 63, groupTop: 22, groupBottom: 66 },
    { offset: 3, scopeId: 1, left: 325, right: 326, top: 24.5, bottom: 65, ruleTop: 26, ruleBottom: 63, groupTop: 22, groupBottom: 66 },
    { offset: 2, scopeId: 2, left: 304, right: 305, top: 21, bottom: 42, ruleTop: 22, ruleBottom: 41, groupTop: 20, groupBottom: 43 },
    { offset: 3, scopeId: 2, left: 325, right: 326, top: 21, bottom: 42, ruleTop: 22, ruleBottom: 41, groupTop: 20, groupBottom: 43 },
    { offset: 7, scopeId: 1, left: 463, right: 464, top: 24.5, bottom: 65, ruleTop: 26, ruleBottom: 63, groupTop: 22, groupBottom: 66 },
  ];
  const merged = buildSelectionRects(outerAndInnerProbes, 'b^2-4ac', 0, 7, []);
  assert.equal(merged.length, 1, `expected 1 seamless rect when script scope sits inside base+script outer span, got ${JSON.stringify(merged)}`);
});
