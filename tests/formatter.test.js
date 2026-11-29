import test from 'node:test';
import assert from 'node:assert/strict';
import { formatLatexSource, formatNotepadMathBlocks } from '../js/popup/editor/formatter.js';
import {
  protectSpecialTokens,
  restoreSpecialTokens,
  normalizeBraceInnerSpacing,
  normalizeOperatorSpacing,
  normalizeCommaSpacing,
  normalizeScriptSpacing,
} from '../js/popup/editor/formatter-rules.js';

test('formatLatexSource normalizes whitespace, operators, commas, braces, and scripts', () => {
  const input = '  x   =   \\frac{  a+b  }{ 2 } + \\sqrt{ x^2 + y_i } ,  z  ';
  const out = formatLatexSource(input);
  assert.equal(out, 'x = \\frac{a + b}{2} + \\sqrt{x^2 + y_i}, z');
});

test('formatLatexSource handles unary signs cleanly without adding binary spaces', () => {
  assert.equal(formatLatexSource('x=-b+a'), 'x = -b + a');
  assert.equal(formatLatexSource('(-a, -b)'), '(-a, -b)');
});

test('formatLatexSource preserves spacing commands and \\text spans intact', () => {
  const input = 'a  \\quad  b \\, c + \\text{some  raw   text}  \\qquad  d';
  const out = formatLatexSource(input);
  assert.ok(out.includes('\\quad'));
  assert.ok(out.includes('\\qquad'));
  assert.ok(out.includes('\\,'));
  assert.ok(out.includes('\\text{some  raw   text}'));
});

test('formatLatexSource formats multi-line matrix/cases environments cleanly', () => {
  const input = '\\begin{pmatrix} a&b \\\\ c&d \\end{pmatrix}';
  const out = formatLatexSource(input);
  assert.equal(out, '\\begin{pmatrix}\n  a & b \\\\\n  c & d\n\\end{pmatrix}');
});

test('formatLatexSource returns empty string on whitespace-only input', () => {
  assert.equal(formatLatexSource('   \t  '), '');
});

test('protectSpecialTokens & restoreSpecialTokens round-trip \\text and \\quad cleanly', () => {
  const src = 'x + \\text{α + β} + \\quad';
  const { text, tokens } = protectSpecialTokens(src);
  assert.notEqual(text, src);
  assert.equal(restoreSpecialTokens(text, tokens), src);
});

test('individual formatting rule helpers work deterministically', () => {
  assert.equal(normalizeBraceInnerSpacing('{  x }'), '{x}');
  assert.equal(normalizeCommaSpacing('f(x,y , z)'), 'f(x, y, z)');
  assert.equal(normalizeOperatorSpacing('a+b=c'), 'a + b = c');
  assert.equal(normalizeScriptSpacing('x ^ {2} + y _ i'), 'x^{2} + y_i');
});

test('formatNotepadMathBlocks formats embedded math delimiters while preserving surrounding prose', () => {
  const raw = '[b]Εξίσωση:[/b] $a+b=c$ και [tex]\\frac{ x }{ 2 }[/tex] τέλος.';
  const formatted = formatNotepadMathBlocks(raw);
  assert.equal(formatted, '[b]Εξίσωση:[/b] $a + b = c$ και [tex]\\frac{x}{2}[/tex] τέλος.');
});
