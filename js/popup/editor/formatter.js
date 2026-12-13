import { KEYS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import { set } from '../../core/storage.js';
import { tokenizeHybridLatex } from '../notepad/tokenizer.js';
import {
  protectSpecialTokens,
  restoreSpecialTokens,
  collapseHorizontalSpaces,
  trimTrailingSpaces,
  normalizeBraceInnerSpacing,
  normalizeOperatorSpacing,
  normalizeCommaSpacing,
  normalizeScriptSpacing,
  normalizeDoubleBackslash,
  formatEnvironments,
} from './formatter-rules.js';

/**
 * Formats raw LaTeX source code according to MathGlass v3.5.0 formatting rules.
 * Preserves visible spacing macros (`\ `, `\quad`, `\qquad`, `\,`, `\;`, `\:`) and `\text{...}` spans.
 *
 * @param {string} input - Unformatted LaTeX expression.
 * @returns {string} Formatted LaTeX source.
 */
export function formatLatexSource(input) {
  const raw = String(input ?? '');
  if (!raw.trim()) return raw.trim();

  const { text: protectedText, tokens } = protectSpecialTokens(raw);
  let out = protectedText.replace(/\r\n?/g, '\n');

  out = normalizeBraceInnerSpacing(out);
  out = normalizeScriptSpacing(out);
  out = normalizeDoubleBackslash(out);
  out = normalizeOperatorSpacing(out);
  out = normalizeCommaSpacing(out);
  out = collapseHorizontalSpaces(out);
  out = normalizeBraceInnerSpacing(out);
  out = normalizeScriptSpacing(out);

  if (/\\begin\{[a-zA-Z*]+\}/.test(out)) {
    out = formatEnvironments(out);
  }

  out = trimTrailingSpaces(out);
  out = restoreSpecialTokens(out, tokens);
  out = out.trim();
  return out;
}

/**
 * Formats every LaTeX math span (`$...$`, `$$...$$`, `\[...\]`, `\(...)`, `[tex]...[/tex]`, `[latex]...[/latex]`)
 * inside hybrid Notepad text while leaving surrounding prose and phpBB tags untouched.
 *
 * @param {string} input - Notepad hybrid document text.
 * @returns {string} Notepad text with formatted LaTeX segments.
 */
export function formatNotepadMathBlocks(input) {
  const raw = String(input ?? '');
  if (!raw) return raw;
  const tokens = tokenizeHybridLatex(raw);
  let out = '';
  for (const tok of tokens) {
    if (tok.type !== 'math') {
      out += tok.raw;
      continue;
    }
    const open = raw.slice(tok.start, tok.contentStart);
    const close = raw.slice(tok.contentEnd, tok.end);
    const formatted = formatLatexSource(tok.content);
    const isMultiLine = formatted.includes('\n');
    const inner = isMultiLine && !open.endsWith('\n') ? `\n${formatted}\n` : formatted;
    out += `${open}${inner}${close}`;
  }
  return out;
}

/**
 * Formats the currently active editor (LaTeX Editor or Notepad) in place while preserving undo history.
 * Triggered via `Shift+Alt+F`.
 *
 * @returns {boolean} `true` if text was present and formatting ran.
 */
export function formatActiveDocument() {
  const inNotepad = document.body.classList.contains('notepad-open');
  const ta = inNotepad ? $('#notepad-input') : $('#latex-input');
  if (!ta) return false;

  const raw = ta.value || '';
  if (!raw.trim()) return false;

  const formatted = inNotepad ? formatNotepadMathBlocks(raw) : formatLatexSource(raw);
  if (formatted !== raw) {
    const caret = Math.min(formatted.length, ta.selectionStart ?? formatted.length);
    replaceRangePreservingUndo(ta, 0, raw.length, formatted, caret, caret);
  }

  if (inNotepad) {
    window.__renderHybridPreview?.(true, false);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCounter?.();
    window.__refreshNotepadCaret?.(true);
    set(KEYS.notepadText, ta.value);
  } else {
    window.__draftUserEdited = true;
    window.__renderPreview?.(false);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, ta.value);
  }
  return true;
}
