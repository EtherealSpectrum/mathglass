import { KEYS, DEFAULTS, LIMITS } from '../../core/constants.js';
import { $, on, clamp } from '../../core/dom.js';
import { render as renderMath, isEngineReady, resolveItemForEngine } from '../../core/math-engine.js';
import { computeTabJumpTarget, replaceRangePreservingUndo } from '../../core/latex-nav.js';
import { set, mirrorSet } from '../../core/storage.js';
import { state } from '../settings/state.js';
import {
  bindSpacebarTrackpad,
  bindIntegratedHistory,
  focusTextareaNoScroll,
} from './mobile-spacebar.js';
import { createClipboardManager } from './clipboard-manager.js';

export const MOBILE_KBD_LAYERS = ['latex', 'el', 'en', 'sym'];
export const DEFAULT_KBD_HEIGHT_PX = DEFAULTS.mobileKbdHeight; // 236
export const MAGNET_SNAP_RADIUS_PX = 12;
export const CLOSE_DRAG_THRESHOLD_PX = 24;
export const LONG_PRESS_DELAY_MS = 280;
export const LONG_PRESS_SLIDE_DEADZONE_PX = 14;

export const LONG_PRESS_VARIANTS = {
  // Greek lowercase & uppercase vowels (Gboard-style accent & diaeresis slide menu)
  'α': [{ label: 'ά', ch: 'ά' }],
  'Α': [{ label: 'Ά', ch: 'Ά' }],
  'ε': [{ label: 'έ', ch: 'έ' }],
  'Ε': [{ label: 'Έ', ch: 'Έ' }],
  'η': [{ label: 'ή', ch: 'ή' }],
  'Η': [{ label: 'Ή', ch: 'Ή' }],
  'ι': [{ label: 'ί', ch: 'ί' }, { label: 'ϊ', ch: 'ϊ' }, { label: 'ΐ', ch: 'ΐ' }],
  'Ι': [{ label: 'Ί', ch: 'Ί' }, { label: 'Ϊ', ch: 'Ϊ' }],
  'ο': [{ label: 'ό', ch: 'ό' }],
  'Ο': [{ label: 'Ό', ch: 'Ό' }],
  'υ': [{ label: 'ύ', ch: 'ύ' }, { label: 'ϋ', ch: 'ϋ' }, { label: 'ΰ', ch: 'ΰ' }],
  'Υ': [{ label: 'Ύ', ch: 'Ύ' }, { label: 'Ϋ', ch: 'Ϋ' }],
  'ω': [{ label: 'ώ', ch: 'ώ' }],
  'Ω': [{ label: 'Ώ', ch: 'Ώ' }],

  // Punctuation & shared keys
  ',': [{ label: ';', ch: ';' }, { label: ':', ch: ':' }],
  '.': [{ label: ',', ch: ',' }, { label: '?', ch: '?' }, { label: '!', ch: '!' }, { label: ':', ch: ':' }],
  '~': [{ label: '∼', before: '\\sim', after: '' }, { label: '≈', before: '\\approx', after: '' }],
  '\\%': [{ label: '%', ch: '%' }],

  // LaTeX quick variants
  '+': [{ label: '−', ch: '-' }, { label: '±', before: '\\pm', after: '' }, { label: '∓', before: '\\mp', after: '' }],
  '=': [
    { label: '≠', before: '\\neq', after: '' },
    { label: '≤', before: '\\le', after: '' },
    { label: '≥', before: '\\ge', after: '' },
    { label: '≈', before: '\\approx', after: '' },
  ],
  'x': [{ label: 'z', ch: 'z' }, { label: 'n', ch: 'n' }, { label: 'a', ch: 'a' }, { label: 'b', ch: 'b' }],
  'y': [{ label: 'i', ch: 'i' }, { label: 'j', ch: 'j' }, { label: 'k', ch: 'k' }, { label: 't', ch: 't' }],
  '\\pm': [
    { label: '∓', before: '\\mp', after: '' },
    { label: '·', before: '\\cdot', after: '' },
    { label: '×', before: '\\times', after: '' },
  ],
  '\\alpha': [
    { label: 'β', before: '\\beta', after: '' },
    { label: 'γ', before: '\\gamma', after: '' },
    { label: 'δ', before: '\\delta', after: '' },
  ],
  '\\pi': [
    { label: 'φ', before: '\\varphi', after: '' },
    { label: 'λ', before: '\\lambda', after: '' },
    { label: 'μ', before: '\\mu', after: '' },
  ],
  '\\theta': [
    { label: 'ω', before: '\\omega', after: '' },
    { label: 'σ', before: '\\sigma', after: '' },
    { label: 'ε', before: '\\varepsilon', after: '' },
  ],
  '\\infty': [
    { label: '∑', before: '\\sum', after: '' },
    { label: '∫', before: '\\int', after: '' },
    { label: '∂', before: '\\partial', after: '' },
  ],
};

// Rows 1-3 for each layer (Row 4 is shared and fixed-geometry across all 4 modes)
const LATEX_UPPER_ROWS = [
  {
    layout: '10',
    keys: [
      { ch: '1' }, { ch: '2' }, { ch: '3' }, { ch: '4' }, { ch: '5' },
      { ch: '6' }, { ch: '7' }, { ch: '8' }, { ch: '9' }, { ch: '0' },
    ],
  },
  {
    layout: '10',
    keys: [
      { label: 'a/b', tex: '\\frac{a}{b}', before: '\\frac{', after: '}{}', title: 'Κλάσμα (\\frac)', cls: 'is-cmd' },
      { label: '√x', tex: '\\sqrt{x}', before: '\\sqrt{', after: '}', title: 'Ρίζα (\\sqrt)', cls: 'is-cmd' },
      { label: 'xⁿ', tex: 'x^n', before: '^{', after: '}', title: 'Εκθέτης (^{})', cls: 'is-cmd' },
      { label: 'xₙ', tex: 'x_n', before: '_{', after: '}', title: 'Δείκτης (_{})', cls: 'is-cmd' },
      { label: '{ }', tex: '\\{\\,\\}', before: '{', after: '}', title: 'Άγκιστρα {}', cls: 'is-accent' },
      { label: '( )', before: '(', after: ')', title: 'Παρενθέσεις ()' },
      { label: '[ ]', before: '[', after: ']', title: 'Αγκύλες []' },
      { ch: '\\', title: 'Backslash (\\)', cls: 'is-accent' },
      { ch: '$', title: 'Μαθηματικό $', cls: 'is-accent' },
      { ch: '+', title: 'Συν (+ · παρατεταμένα −, ±)', variantKey: '+' },
    ],
  },
  {
    layout: 'edge-7-edge',
    keys: [
      { label: '±', tex: '\\pm', before: '\\pm', after: '', title: '\\pm (παρατεταμένα ∓, ·, ×)', cls: 'is-mod is-cmd', variantKey: '\\pm' },
      { label: '\\α', tex: '\\alpha', before: '\\alpha', after: '', title: '\\alpha (παρατεταμένα β, γ, δ)', cls: 'is-cmd', variantKey: '\\alpha' },
      { label: 'π', tex: '\\pi', before: '\\pi', after: '', title: '\\pi (παρατεταμένα φ, λ, μ)', cls: 'is-cmd', variantKey: '\\pi' },
      { label: 'θ', tex: '\\theta', before: '\\theta', after: '', title: '\\theta (παρατεταμένα ω, σ, ε)', cls: 'is-cmd', variantKey: '\\theta' },
      { label: '∞', tex: '\\infty', before: '\\infty', after: '', title: '\\infty (παρατεταμένα ∑, ∫, ∂)', cls: 'is-cmd', variantKey: '\\infty' },
      { ch: '=', title: 'Ίσο (= · παρατεταμένα ≠, ≤, ≥, ≈)', variantKey: '=' },
      { ch: 'x', title: 'x (παρατεταμένα z, n, a, b)', variantKey: 'x' },
      { ch: 'y', title: 'y (παρατεταμένα i, j, k, t)', variantKey: 'y' },
      { action: 'backspace', label: '⌫', title: 'Διαγραφή', cls: 'is-mod is-backspace' },
    ],
  },
];

const SYM_PAGE_1_ROWS = [
  {
    layout: '10',
    keys: [
      { ch: '1' }, { ch: '2' }, { ch: '3' }, { ch: '4' }, { ch: '5' },
      { ch: '6' }, { ch: '7' }, { ch: '8' }, { ch: '9' }, { ch: '0' },
    ],
  },
  {
    layout: '10',
    keys: [
      { ch: '@' },
      { ch: '#' },
      { ch: '$', title: 'Μαθηματικό $', cls: 'is-accent' },
      { ch: '_', title: 'Κάτω δείκτης (_)', cls: 'is-accent' },
      { ch: '&' },
      { ch: '-' },
      { ch: '+', title: 'Συν (+ · παρατεταμένα −, ±)', variantKey: '+' },
      { ch: '(' },
      { ch: ')' },
      { ch: '/' },
    ],
  },
  {
    layout: 'edge-7-edge',
    keys: [
      { action: 'sympage', label: '=\\<', title: 'Περισσότερα σύμβολα', cls: 'is-mod is-sympage' },
      { ch: '*' }, { ch: '"' }, { ch: '\'' }, { ch: ':' }, { ch: ';' }, { ch: '!' }, { ch: '?' },
      { action: 'backspace', label: '⌫', title: 'Διαγραφή', cls: 'is-mod is-backspace' },
    ],
  },
];

const SYM_PAGE_2_ROWS = [
  {
    layout: '10',
    keys: [
      { ch: '~', title: '~ (παρατεταμένα ∼, ≈)', variantKey: '~' },
      { ch: '`' },
      { ch: '|' },
      { label: '•', tex: '\\bullet', before: '\\bullet', after: '', title: '\\bullet', cls: 'is-cmd is-cmd-sym' },
      { label: '√', tex: '\\sqrt{\\phantom{x}}', before: '\\sqrt{', after: '}', title: 'Ρίζα (\\sqrt{})', cls: 'is-cmd is-cmd-sym' },
      { label: 'π', tex: '\\pi', before: '\\pi', after: '', title: '\\pi (παρατεταμένα φ, λ, μ)', cls: 'is-cmd is-cmd-sym', variantKey: '\\pi' },
      { label: '÷', tex: '\\div', before: '\\div', after: '', title: '\\div', cls: 'is-cmd is-cmd-sym' },
      { label: '×', tex: '\\times', before: '\\times', after: '', title: '\\times', cls: 'is-cmd is-cmd-sym' },
      { label: '§', tex: '\\S', before: '\\S', after: '', title: '\\S', cls: 'is-cmd is-cmd-sym' },
      { label: 'Δ', tex: '\\Delta', before: '\\Delta', after: '', title: '\\Delta', cls: 'is-cmd is-cmd-sym' },
    ],
  },
  {
    layout: '10',
    keys: [
      { label: '£', tex: '\\text{£}', katexTex: '\\pounds', before: '\\text{£}', katexBefore: '\\pounds', after: '', title: 'Λίρα (£)', cls: 'is-cmd is-cmd-sym' },
      { ch: '¢' },
      { ch: '€' },
      { ch: '¥' },
      { ch: '^', title: 'Εκθέτης (^)', cls: 'is-accent' },
      { label: '°', tex: '^\\circ', before: '^\\circ', after: '', title: 'Μοίρες (^\\circ)', cls: 'is-cmd is-cmd-sym' },
      { ch: '=', title: 'Ίσο (= · παρατεταμένα ≠, ≤, ≥, ≈)', variantKey: '=' },
      { ch: '{', title: 'Άγκιστρο ({)', cls: 'is-accent' },
      { ch: '}', title: 'Άγκιστρο (})', cls: 'is-accent' },
      { ch: '\\', title: 'Backslash (\\)', cls: 'is-accent' },
    ],
  },
  {
    layout: 'edge-7-edge',
    keys: [
      { action: 'sympage', label: '?123', title: 'Επιστροφή στα βασικά σύμβολα', cls: 'is-mod is-sympage active' },
      { label: '%', tex: '\\%', before: '\\%', after: '', title: '\\% (παρατεταμένα: απλό %)', cls: 'is-cmd is-cmd-sym', variantKey: '\\%' },
      { label: '©', tex: '\\text{©}', katexTex: '\\copyright', before: '\\text{©}', katexBefore: '\\copyright', after: '', title: 'Πνευματικά δικαιώματα (©)', cls: 'is-cmd is-cmd-sym' },
      { ch: '®' },
      { ch: '™' },
      { label: '✓', tex: '\\checkmark', before: '\\checkmark', after: '', title: '\\checkmark', cls: 'is-cmd is-cmd-sym' },
      { ch: '[' },
      { ch: ']' },
      { action: 'backspace', label: '⌫', title: 'Διαγραφή', cls: 'is-mod is-backspace' },
    ],
  },
];

const EN_UPPER_ROWS = [
  {
    layout: '10',
    keys: [
      { ch: 'q' }, { ch: 'w' }, { ch: 'e' }, { ch: 'r' }, { ch: 't' },
      { ch: 'y' }, { ch: 'u' }, { ch: 'i' }, { ch: 'o' }, { ch: 'p' },
    ],
  },
  {
    layout: '9',
    keys: [
      { ch: 'a' }, { ch: 's' }, { ch: 'd' }, { ch: 'f' }, { ch: 'g' },
      { ch: 'h' }, { ch: 'j' }, { ch: 'k' }, { ch: 'l' },
    ],
  },
  {
    layout: 'edge-7-edge',
    keys: [
      { action: 'shift', label: '⇧', title: 'Shift', cls: 'is-mod is-shift' },
      { ch: 'z' }, { ch: 'x' }, { ch: 'c' }, { ch: 'v' }, { ch: 'b' }, { ch: 'n' }, { ch: 'm' },
      { action: 'backspace', label: '⌫', title: 'Διαγραφή', cls: 'is-mod is-backspace' },
    ],
  },
];

// Greek layout: NO separate tonos key — vowels carry Gboard long-press tonos accents
const EL_UPPER_ROWS = [
  {
    layout: '10',
    keys: [
      { ch: ';' }, { ch: 'ς' }, { ch: 'ε' }, { ch: 'ρ' }, { ch: 'τ' },
      { ch: 'υ' }, { ch: 'θ' }, { ch: 'ι' }, { ch: 'ο' }, { ch: 'π' },
    ],
  },
  {
    layout: '9',
    keys: [
      { ch: 'α' }, { ch: 'σ' }, { ch: 'δ' }, { ch: 'φ' }, { ch: 'γ' },
      { ch: 'η' }, { ch: 'ξ' }, { ch: 'κ' }, { ch: 'λ' },
    ],
  },
  {
    layout: 'edge-7-edge',
    keys: [
      { action: 'shift', label: '⇧', title: 'Shift', cls: 'is-mod is-shift' },
      { ch: 'ζ' }, { ch: 'χ' }, { ch: 'ψ' }, { ch: 'ω' }, { ch: 'β' }, { ch: 'ν' }, { ch: 'μ' },
      { action: 'backspace', label: '⌫', title: 'Διαγραφή', cls: 'is-mod is-backspace' },
    ],
  },
];

let kbdRoot = null;
let kbdSheet = null;
let kbdUpperHost = null;
let kbdBottomRow = null;
let kbdClipboardHeader = null;
let kbdClipboardPanel = null;
let kbdClipboardBtn = null;
let kbdReopenBar = null;
let kbdPreviewPopup = null;
let kbdLongPressPopup = null;
let kbdOpen = false;
let kbdVisibleHeight = DEFAULT_KBD_HEIGHT_PX;
let shiftMode = 'off'; // 'off' | 'once' | 'caps'
let symPage = 0; // 0 | 1
let lastLangLayer = 'el';
let suppressAutoOpenUntil = 0;
let lastPointerTapAt = 0;
let lastEditableTarget = null;
let backspaceRepeatTimer = null;
let backspaceRepeatInterval = null;
let activeKeyPress = null;
let historyBridge = null;
let webModeActive = false;

const clipboardManager = createClipboardManager({
  onPaste: clipText => pasteClipboardText(clipText),
  onClose: () => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  },
  onBeforeOpen: () => {
    cancelActiveKeyPress();
    stopBackspaceRepeat();
  },
  pulseHaptic: ms => pulseHaptic(ms),
});

export function recordClipboardClip(rawText) {
  return clipboardManager.recordClip(rawText);
}

function isMobileMode() {
  return document.documentElement?.getAttribute?.('data-mobile') === 'true';
}

function isTouchMode() {
  return isMobileMode() || document.documentElement?.getAttribute?.('data-touch') === 'true';
}

function getManagedInputSelectors() {
  return '#latex-input, #notepad-input, #toolbar-search-input, #phpbb-media-url, #phpbb-media-text';
}

function isManagedEditable(el) {
  if (!el || el.readOnly || el.disabled) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === 'url' || type === 'number';
  }
  return false;
}

function getActiveEditable() {
  const active = document.activeElement;
  if (isManagedEditable(active)) {
    lastEditableTarget = active;
    return active;
  }
  if (lastEditableTarget && lastEditableTarget.isConnected && !lastEditableTarget.disabled) {
    return lastEditableTarget;
  }
  const inNotepad = document.body?.classList?.contains('notepad-open');
  return $(inNotepad ? '#notepad-input' : '#latex-input') || state.ta || null;
}

function pulseHaptic(ms = 4) {
  if (state.mobileKbdHaptic === false) return;
  try { navigator.vibrate?.(ms); } catch { }
}

export function snapKeyboardHeightPx(rawHeight) {
  const numeric = Number(rawHeight);
  const base = Number.isFinite(numeric) ? numeric : DEFAULT_KBD_HEIGHT_PX;
  const clamped = clamp(Math.round(base), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (Math.abs(clamped - DEFAULT_KBD_HEIGHT_PX) <= MAGNET_SNAP_RADIUS_PX) {
    return DEFAULT_KBD_HEIGHT_PX;
  }
  return clamped;
}

function dispatchKeyDown(el, key) {
  if (!el || typeof el.dispatchEvent !== 'function') return false;
  try {
    const evt = typeof KeyboardEvent === 'function'
      ? new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      : { type: 'keydown', key, bubbles: true, cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    const notCanceled = el.dispatchEvent(evt);
    return !notCanceled || Boolean(evt.defaultPrevented);
  } catch {
    return false;
  }
}

function dispatchInputEvent(el, inputType, data) {
  if (!el || typeof el.dispatchEvent !== 'function') return;
  try {
    const evt = typeof InputEvent === 'function'
      ? new InputEvent('input', { bubbles: true, inputType, data })
      : Object.assign(new Event('input', { bubbles: true }), { inputType, data });
    el.dispatchEvent(evt);
  } catch {
    try {
      const fallback = typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input' };
      fallback.inputType = inputType;
      fallback.data = data;
      el.dispatchEvent(fallback);
    } catch { }
  }
}

function syncTargetAfterSimpleEdit(el) {
  if (!el) return;
  if (el.id === 'latex-input') {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, el.value);
  } else if (el.id === 'notepad-input') {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.(true);
    window.__refreshNotepadCounter?.();
    set(KEYS.notepadText, el.value);
  }
  historyBridge?.sync?.();
}

function insertCharacter(ch) {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if (ch === '\n') {
    if (dispatchKeyDown(target, 'Enter')) return true;
  } else if (dispatchKeyDown(target, ch)) {
    return true;
  }

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));

  if (typeof target.setRangeText === 'function') {
    target.setRangeText(ch, s, en, 'end');
  } else {
    target.value = val.slice(0, s) + ch + val.slice(en);
  }
  const nextPos = s + ch.length;
  try { target.setSelectionRange(nextPos, nextPos); } catch { }

  dispatchInputEvent(target, 'insertText', ch);
  syncTargetAfterSimpleEdit(target);
  return true;
}

function insertSnippetKey(before, after = '') {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if ((target.id === 'latex-input' || target.id === 'notepad-input') && typeof window.__insertSnippet === 'function') {
    if ((target.id === 'notepad-input') === Boolean(document.body?.classList?.contains('notepad-open'))) {
      window.__insertSnippet(before, after);
      window.__closeLatexAutocomplete?.();
      historyBridge?.sync?.();
      return true;
    }
  }

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  const sel = val.slice(s, en);
  const text = `${before}${sel}${after}`;
  const pos = !sel.length && after.length ? s + before.length : s + text.length;
  replaceRangePreservingUndo(target, s, en, text, pos, pos);
  syncTargetAfterSimpleEdit(target);
  return true;
}

function performBackspace() {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);

  if (dispatchKeyDown(target, 'Backspace')) return true;

  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  if (s === 0 && en === 0) return false;

  let delStart = s;
  const delEnd = en;
  if (s === en) {
    delStart = s - 1;
    if (delStart > 0) {
      const low = val.charCodeAt(delStart);
      const high = val.charCodeAt(delStart - 1);
      if (low >= 0xDC00 && low <= 0xDFFF && high >= 0xD800 && high <= 0xDBFF) {
        delStart -= 1;
      }
    }
  }

  if (typeof target.setRangeText === 'function') {
    target.setRangeText('', delStart, delEnd, 'start');
  } else {
    target.value = val.slice(0, delStart) + val.slice(delEnd);
  }
  try { target.setSelectionRange(delStart, delStart); } catch { }
  dispatchInputEvent(target, 'deleteContentBackward', null);
  syncTargetAfterSimpleEdit(target);
  return true;
}

function performSlotJump() {
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);
  if (window.__isLatexAutocompleteOpen?.() && dispatchKeyDown(target, 'Tab')) return true;

  const val = target.value || '';
  const pos = target.selectionEnd ?? val.length;
  const next = computeTabJumpTarget(val, pos, 1);
  if (typeof next === 'number') {
    try { target.setSelectionRange(next, next); } catch { }
    window.__closeLatexAutocomplete?.();
    if (target.id === 'notepad-input') {
      window.__syncNotepadCursor?.();
      window.__refreshNotepadCaret?.(true);
    } else if (target.id === 'latex-input') {
      window.__renderPreview?.(Boolean(state.previewFollowEnabled));
      window.__refreshLatexCaret?.(true);
    }
    return true;
  }
  return false;
}

function syncSoftKeyboardSuppression() {
  const active = isMobileMode() && state.mobileKbdEnabled !== false && !isMobileWebModeActive();
  document.documentElement?.setAttribute?.('data-custom-kbd', active ? 'true' : 'false');
  if (typeof document.querySelectorAll !== 'function') return;
  for (const el of document.querySelectorAll(getManagedInputSelectors())) {
    if (active) {
      el.setAttribute('inputmode', 'none');
    } else if (el.getAttribute('inputmode') === 'none') {
      el.removeAttribute('inputmode');
    }
  }
  try { window.MathGlassAndroid?.setSoftKeyboardSuppressed?.(active); } catch { }
}

function applyKeyboardCssVars() {
  const rootStyle = document.documentElement?.style;
  if (!rootStyle) return;
  const height = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  const scale = clamp(Number(state.mobileKbdKeyScale) || DEFAULTS.mobileKbdKeyScale, LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max);
  const visible = clamp(Math.round(Number(kbdVisibleHeight) || height), 0, LIMITS.mobileKbdHeight.max);
  rootStyle.setProperty('--mg-kbd-height', `${height}px`);
  rootStyle.setProperty('--mg-kbd-visible-height', `${visible}px`);
  rootStyle.setProperty('--mg-kbd-key-scale', scale.toFixed(2));
  if (kbdRoot) {
    kbdRoot.classList.toggle('is-partially-lowered', kbdOpen && visible < LIMITS.mobileKbdHeight.min);
  }
}

function syncReopenBarVisibility() {
  if (!kbdReopenBar) return;
  const show = !kbdOpen && isTouchMode() && state.mobileKbdEnabled !== false && !isMobileWebModeActive();
  kbdReopenBar.classList.toggle('is-visible', show);
  kbdReopenBar.setAttribute('aria-hidden', String(!show));
}

function resolveKeyDisplayChar(keyDef) {
  let ch = keyDef.ch;
  if (!ch) return '';
  if (shiftMode !== 'off') ch = ch.toUpperCase();
  return ch;
}

export function getUpperRowsForLayer(layer, curSymPage = 0) {
  if (layer === 'el') return EL_UPPER_ROWS;
  if (layer === 'en') return EN_UPPER_ROWS;
  if (layer === 'sym') return curSymPage === 1 ? SYM_PAGE_2_ROWS : SYM_PAGE_1_ROWS;
  return LATEX_UPPER_ROWS;
}

function renderKeyTexVisual(host, tex, fallbackLabel) {
  if (tex && isEngineReady()) {
    const mathWrap = document.createElement('span');
    mathWrap.className = 'mg-kbd-katex';
    mathWrap.setAttribute('aria-hidden', 'true');
    try {
      renderMath(tex, mathWrap, { throwOnError: true, displayMode: false });
      host.replaceChildren?.(mathWrap);
      if (!host.replaceChildren) host.appendChild(mathWrap);
      return true;
    } catch { }
  }
  host.textContent = fallbackLabel;
  return false;
}

function buildKeyButton(rawDef, layer) {
  const def = resolveItemForEngine(rawDef);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mg-kbd-key' + (def.cls ? ` ${def.cls}` : '');
  btn.setAttribute('tabindex', '-1');

  let variantLookup = def.variantKey || '';
  let fallbackLabel = def.label || '';
  if (def.action === 'shift') {
    btn.classList.toggle('active', shiftMode !== 'off');
    btn.classList.toggle('is-caps', shiftMode === 'caps');
    btn.dataset.kbdAction = 'shift';
  } else if (def.action) {
    btn.dataset.kbdAction = def.action;
    if (def.targetLayer) btn.dataset.kbdTargetLayer = def.targetLayer;
  } else if (def.before !== undefined) {
    btn.dataset.kbdBefore = def.before;
    btn.dataset.kbdAfter = def.after || '';
    if (!variantLookup && def.before && LONG_PRESS_VARIANTS[def.before]) {
      variantLookup = def.before;
    }
  } else if (def.ch !== undefined) {
    const displayCh = resolveKeyDisplayChar(def);
    btn.dataset.kbdChar = displayCh;
    fallbackLabel = def.label || displayCh;
    if (!variantLookup && LONG_PRESS_VARIANTS[displayCh]) {
      variantLookup = displayCh;
    }
  }

  btn.dataset.kbdLabel = fallbackLabel;
  if (def.tex) {
    btn.dataset.kbdTex = def.tex;
    renderKeyTexVisual(btn, def.tex, fallbackLabel);
  } else {
    btn.textContent = fallbackLabel;
  }

  if (variantLookup && LONG_PRESS_VARIANTS[variantLookup]?.length) {
    btn.dataset.kbdVariants = variantLookup;
    btn.classList.add('has-variants');
  }

  if (def.title) {
    btn.title = def.title;
    btn.setAttribute('aria-label', def.title);
  } else if (fallbackLabel) {
    btn.setAttribute('aria-label', fallbackLabel);
  }
  btn.dataset.kbdLayerKey = layer;
  return btn;
}

function renderKeyboardKeys() {
  if (!kbdRoot || !kbdUpperHost || typeof document.createElement !== 'function') return;
  const layer = MOBILE_KBD_LAYERS.includes(state.mobileKbdLayer) ? state.mobileKbdLayer : DEFAULTS.mobileKbdLayer;
  kbdRoot.dataset.kbdLayer = layer;

  const returnLayer = lastLangLayer === 'en' ? 'en' : 'el';

  const rows = getUpperRowsForLayer(layer, symPage);
  const rowNodes = [];

  for (const rowDef of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = `mg-kbd-row is-row-${rowDef.layout}`;
    rowEl.dataset.rowLayout = rowDef.layout;
    for (const def of rowDef.keys) {
      rowEl.appendChild(buildKeyButton(def, layer));
    }
    rowNodes.push(rowEl);
  }

  if (typeof document.createDocumentFragment === 'function') {
    const frag = document.createDocumentFragment();
    rowNodes.forEach(n => frag.appendChild(n));
    kbdUpperHost.replaceChildren?.(frag);
  } else {
    kbdUpperHost.replaceChildren?.(...rowNodes);
  }

  // Sync bottom row controls: [?123/ABC] [TeX] [Globe] [Spacebar ↔] [,/ <] [./ >] [Enter]
  if (kbdBottomRow) {
    const isSym = layer === 'sym';
    const isSymPage2 = isSym && symPage === 1;

    const symBtn = kbdBottomRow.querySelector('[data-kbd-bottom="sym"]');
    if (symBtn) {
      symBtn.classList?.toggle?.('active', isSym);
      symBtn.dataset.kbdTargetLayer = isSym ? returnLayer : 'sym';
      symBtn.textContent = isSym ? 'ABC' : '?123';
      symBtn.title = isSym ? 'Επιστροφή στα γράμματα (ABC)' : 'Αριθμοί & Σύμβολα (?123)';
      symBtn.setAttribute?.('aria-label', symBtn.title);
      symBtn.setAttribute?.('aria-pressed', String(isSym));
    }

    const latexBtn = kbdBottomRow.querySelector('[data-kbd-bottom="latex"]');
    if (latexBtn) {
      const isLatex = layer === 'latex';
      latexBtn.classList?.toggle?.('active', isLatex);
      latexBtn.setAttribute?.('aria-pressed', String(isLatex));
    }

    const globeBtn = kbdBottomRow.querySelector('[data-kbd-bottom="globe"]');
    if (globeBtn) {
      const isLang = layer === 'el' || layer === 'en';
      globeBtn.classList?.toggle?.('active', isLang);
      globeBtn.dataset.activeLang = layer === 'en' ? 'en' : 'el';
      globeBtn.title = layer === 'el'
        ? 'Ελληνικά → Αγγλικά (EN)'
        : (layer === 'en' ? 'Αγγλικά → Ελληνικά (ΕΛ)' : 'Εναλλαγή γλώσσας (ΕΛ ↔ EN)');
      globeBtn.setAttribute?.('aria-label', globeBtn.title);
      globeBtn.setAttribute?.('aria-pressed', String(isLang));
    }

    const spaceLangLabel = kbdBottomRow.querySelector('.mg-spacebar-lang');
    if (spaceLangLabel) {
      spaceLangLabel.textContent = lastLangLayer === 'en' ? 'QWERTY' : 'Ελληνικά';
    }

    const commaBtn = kbdBottomRow.querySelector('[data-kbd-bottom="comma"]');
    const periodBtn = kbdBottomRow.querySelector('[data-kbd-bottom="period"]');
    if (commaBtn) {
      if (isSymPage2) {
        commaBtn.dataset.kbdChar = '<';
        delete commaBtn.dataset.kbdVariants;
        commaBtn.classList.remove('has-variants');
        commaBtn.textContent = '<';
        commaBtn.title = 'Μικρότερο (<)';
        commaBtn.setAttribute?.('aria-label', 'Μικρότερο (<)');
      } else {
        commaBtn.dataset.kbdChar = ',';
        commaBtn.dataset.kbdVariants = ',';
        commaBtn.classList.add('has-variants');
        commaBtn.textContent = ',';
        commaBtn.title = 'Κόμμα (παρατεταμένα ;, :)';
        commaBtn.setAttribute?.('aria-label', 'Κόμμα (παρατεταμένα ;, :)');
      }
    }
    if (periodBtn) {
      if (isSymPage2) {
        periodBtn.dataset.kbdChar = '>';
        delete periodBtn.dataset.kbdVariants;
        periodBtn.classList.remove('has-variants');
        periodBtn.textContent = '>';
        periodBtn.title = 'Μεγαλύτερο (>)';
        periodBtn.setAttribute?.('aria-label', 'Μεγαλύτερο (>)');
      } else {
        periodBtn.dataset.kbdChar = '.';
        periodBtn.dataset.kbdVariants = '.';
        periodBtn.classList.add('has-variants');
        periodBtn.textContent = '.';
        periodBtn.title = 'Τελεία (παρατεταμένα , ? ! :)';
        periodBtn.setAttribute?.('aria-label', 'Τελεία (παρατεταμένα , ? ! :)');
      }
    }
  }
}

function getVariantsForButton(btn) {
  const key = btn?.dataset?.kbdVariants;
  if (!key) return [];
  return LONG_PRESS_VARIANTS[key] || [];
}

function hideKeyPopups() {
  if (kbdPreviewPopup) kbdPreviewPopup.classList.remove('active');
  if (kbdLongPressPopup) {
    kbdLongPressPopup.classList.remove('active');
    kbdLongPressPopup.replaceChildren?.();
  }
}

function showKeyPreviewBubble(keyBtn) {
  if (!kbdPreviewPopup || !kbdRoot || !keyBtn) return;
  const mainEl = keyBtn.querySelector?.('.mg-kbd-mainchar');
  const label = (mainEl?.textContent || keyBtn.dataset?.kbdLabel || keyBtn.dataset?.kbdChar || keyBtn.textContent || '').trim();
  const tex = keyBtn.dataset?.kbdTex || '';
  if (!label && !tex) return;
  renderKeyTexVisual(kbdPreviewPopup, tex, label);
  kbdPreviewPopup.classList.add('active');
  try {
    const rootRect = kbdRoot.getBoundingClientRect();
    const keyRect = keyBtn.getBoundingClientRect();
    if (rootRect.width > 0 && keyRect.width > 0) {
      const centerX = (keyRect.left - rootRect.left) + keyRect.width / 2;
      const topY = (keyRect.top - rootRect.top) - 42;
      kbdPreviewPopup.style.left = `${clamp(centerX, 24, rootRect.width - 24)}px`;
      kbdPreviewPopup.style.top = `${topY}px`;
    }
  } catch { }
}

function openLongPressMenu(press) {
  if (!press || !kbdLongPressPopup || !kbdRoot) return;
  press.popupOpen = true;
  press.selectedIndex = 0;
  press.hasSlidPastDeadzone = false;
  press.popupAnchorX = Number.isFinite(press.lastX) ? press.lastX : press.startX;
  if (kbdPreviewPopup) kbdPreviewPopup.classList.remove('active');
  pulseHaptic(8);

  const items = [];
  if (typeof document.createElement === 'function') {
    press.variants.forEach((v, idx) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'mg-kbd-longpress-item' + (v.action ? ' is-action-pill' : '') + (idx === 0 ? ' is-selected' : '');
      pill.dataset.variantIdx = String(idx);
      pill.textContent = v.label;
      pill.setAttribute('aria-label', v.action === 'layer' ? 'Λειτουργία TeX (LaTeX)' : v.label);
      items.push(pill);
    });
    kbdLongPressPopup.replaceChildren?.(...items);
  }
  kbdLongPressPopup.classList.remove('is-reversed');
  kbdLongPressPopup.classList.add('active');
  kbdLongPressPopup.dataset.selectedIdx = '0';

  try {
    const rootRect = kbdRoot.getBoundingClientRect();
    const keyRect = press.keyBtn.getBoundingClientRect();
    if (rootRect.width > 0 && keyRect.width > 0) {
      const keyCenterRelX = (keyRect.left - rootRect.left) + keyRect.width / 2;
      const fingerRelX = Number.isFinite(press.popupAnchorX)
        ? clamp(press.popupAnchorX - rootRect.left, 8, rootRect.width - 8)
        : keyCenterRelX;
      const topY = (keyRect.top - rootRect.top) - 52;
      const popupRect = kbdLongPressPopup.getBoundingClientRect();
      const popupW = popupRect?.width > 0 ? popupRect.width : Math.max(48, press.variants.length * 42 + 16);
      const pill0Rect = items[0]?.getBoundingClientRect?.();
      const pill0W = pill0Rect?.width > 0 ? pill0Rect.width : 38;

      // Align Pill 0 directly above the finger so sliding across intermediate variants follows 1-to-1;
      // if near the right edge and LTR overflows, reverse pills right-to-left so Pill 0 stays over the finger.
      const pad = 6;
      const pillCenterOffset = pad + pill0W / 2;
      let desiredLeft = fingerRelX - pillCenterOffset;
      if (press.variants.length > 1 && desiredLeft + popupW > rootRect.width - 6) {
        kbdLongPressPopup.classList.add('is-reversed');
        desiredLeft = fingerRelX - (popupW - pillCenterOffset);
      }
      const clampedLeft = clamp(desiredLeft, 6, Math.max(6, rootRect.width - popupW - 6));
      kbdLongPressPopup.style.transform = 'none';
      kbdLongPressPopup.style.left = `${clampedLeft}px`;
      kbdLongPressPopup.style.top = `${topY}px`;
    }
  } catch { }
}

function updateLongPressSelection(press, clientX) {
  if (!press || !press.popupOpen || !kbdLongPressPopup || !Number.isFinite(clientX)) return;
  const children = Array.from(kbdLongPressPopup.children || []);
  if (children.length <= 1) return;

  const anchorX = Number.isFinite(press.popupAnchorX) ? press.popupAnchorX : press.startX;
  const dxFromAnchor = clientX - anchorX;
  if (!press.hasSlidPastDeadzone) {
    if (Math.abs(dxFromAnchor) < LONG_PRESS_SLIDE_DEADZONE_PX) {
      if (press.selectedIndex !== 0) {
        press.selectedIndex = 0;
        kbdLongPressPopup.dataset.selectedIdx = '0';
        children.forEach((node, idx) => node.classList?.toggle?.('is-selected', idx === 0));
        pulseHaptic(3);
      }
      return;
    }
    press.hasSlidPastDeadzone = true;
  }

  let nextIdx = press.selectedIndex;
  let matchedByRect = false;
  try {
    let bestDist = Infinity;
    let nearestIdx = 0;
    let hasAnyRect = false;
    children.forEach((node, idx) => {
      const r = node.getBoundingClientRect?.();
      if (r && r.width > 0) {
        hasAnyRect = true;
        if (clientX >= r.left - 2 && clientX <= r.right + 2) {
          nextIdx = idx;
          matchedByRect = true;
        }
        const cx = r.left + r.width / 2;
        const dist = Math.abs(clientX - cx);
        if (dist < bestDist) {
          bestDist = dist;
          nearestIdx = idx;
        }
      }
    });
    if (hasAnyRect && !matchedByRect) {
      nextIdx = nearestIdx;
      matchedByRect = true;
    }
  } catch { }

  if (!matchedByRect) {
    const step = Math.trunc(dxFromAnchor / 36);
    nextIdx = clamp(step, 0, children.length - 1);
  }

  if (nextIdx !== press.selectedIndex) {
    press.selectedIndex = nextIdx;
    kbdLongPressPopup.dataset.selectedIdx = String(nextIdx);
    children.forEach((node, idx) => node.classList?.toggle?.('is-selected', idx === nextIdx));
    pulseHaptic(3);
  }
}

function isOutsideLongPressZone(press, clientX, clientY) {
  if (!press || !press.popupOpen) return false;
  try {
    const popupRect = kbdLongPressPopup?.getBoundingClientRect?.();
    const keyRect = press.keyBtn?.getBoundingClientRect?.();
    if (popupRect && popupRect.width > 0 && popupRect.height > 0 && keyRect && keyRect.width > 0 && keyRect.height > 0) {
      const minX = Math.min(popupRect.left, keyRect.left) - 34;
      const maxX = Math.max(popupRect.right, keyRect.right) + 34;
      const minY = Math.min(popupRect.top, keyRect.top) - 38;
      const maxY = Math.max(popupRect.bottom, keyRect.bottom) + 28;
      if (Number.isFinite(clientX) && (clientX < minX || clientX > maxX)) return true;
      if (Number.isFinite(clientY) && (clientY < minY || clientY > maxY)) return true;
      return false;
    }
  } catch { }

  const anchorX = Number.isFinite(press.popupAnchorX) ? press.popupAnchorX : press.startX;
  const anchorY = Number.isFinite(press.startY) ? press.startY : 0;
  const dx = Number.isFinite(clientX) ? (clientX - anchorX) : 0;
  const dy = Number.isFinite(clientY) ? (clientY - anchorY) : 0;
  const maxHoriz = Math.max(96, (press.variants?.length || 1) * 44 + 42);
  return dy < -95 || dy > 44 || Math.abs(dx) > maxHoriz;
}

function commitVariant(rawVariant) {
  if (!rawVariant) return;
  const variant = resolveItemForEngine(rawVariant);
  pulseHaptic(4);
  if (variant.action === 'layer') {
    setMobileKeyboardLayer(variant.targetLayer || 'latex', true);
    return;
  }
  if (variant.before !== undefined) {
    insertSnippetKey(variant.before, variant.after || '');
    return;
  }
  if (variant.ch !== undefined) {
    insertCharacter(variant.ch);
    if (shiftMode === 'once') {
      shiftMode = 'off';
      renderKeyboardKeys();
    }
  }
}

function handleImmediateActionKey(btn) {
  if (!btn) return false;
  const action = btn.dataset.kbdAction;
  if (action === 'shift') {
    pulseHaptic(4);
    shiftMode = shiftMode === 'off' ? 'once' : (shiftMode === 'once' ? 'caps' : 'off');
    renderKeyboardKeys();
    return true;
  }
  if (action === 'sympage') {
    pulseHaptic(4);
    symPage = symPage === 0 ? 1 : 0;
    renderKeyboardKeys();
    return true;
  }
  if (action === 'layer') {
    pulseHaptic(4);
    setMobileKeyboardLayer(btn.dataset.kbdTargetLayer || 'latex', true);
    return true;
  }
  if (action === 'globe') {
    pulseHaptic(4);
    const cur = MOBILE_KBD_LAYERS.includes(state.mobileKbdLayer) ? state.mobileKbdLayer : DEFAULTS.mobileKbdLayer;
    const nextLang = cur === 'el' ? 'en' : (cur === 'en' ? 'el' : (lastLangLayer === 'en' ? 'en' : 'el'));
    setMobileKeyboardLayer(nextLang, true);
    return true;
  }
  if (action === 'enter') {
    pulseHaptic(4);
    insertCharacter('\n');
    return true;
  }
  if (action === 'backspace') {
    pulseHaptic(4);
    performBackspace();
    return true;
  }
  return false;
}

function commitStandardKey(btn) {
  if (!btn) return;
  pulseHaptic(4);
  if (btn.dataset.kbdBefore !== undefined) {
    insertSnippetKey(btn.dataset.kbdBefore, btn.dataset.kbdAfter || '');
    return;
  }
  if (btn.dataset.kbdChar !== undefined) {
    insertCharacter(btn.dataset.kbdChar);
    if (shiftMode === 'once') {
      shiftMode = 'off';
      renderKeyboardKeys();
    }
  }
}

function cancelActiveKeyPress() {
  if (!activeKeyPress) {
    hideKeyPopups();
    return;
  }
  clearTimeout(activeKeyPress.timer);
  activeKeyPress.keyBtn?.classList?.remove?.('is-pressed');
  activeKeyPress = null;
  hideKeyPopups();
}

function stopBackspaceRepeat() {
  clearTimeout(backspaceRepeatTimer);
  clearInterval(backspaceRepeatInterval);
  backspaceRepeatTimer = null;
  backspaceRepeatInterval = null;
}

export function isMobileKeyboardOpen() {
  return kbdOpen;
}

export function getMobileKeyboardVisibleHeight() {
  return kbdOpen ? kbdVisibleHeight : 0;
}

export function isMobileWebModeActive() {
  return webModeActive || document.documentElement?.getAttribute?.('data-web-mode') === 'true';
}

export function setMobileWebModeActive(active) {
  webModeActive = Boolean(active);
  document.documentElement?.setAttribute?.('data-web-mode', webModeActive ? 'true' : 'false');
  if (webModeActive) {
    closeMobileKeyboard();
    try { window.__closeLatexAutocomplete?.(); } catch { }
  }
  syncSoftKeyboardSuppression();
  syncReopenBarVisibility();
  return webModeActive;
}

export function openMobileKeyboard({ heightPx, visibleHeightPx } = {}) {
  if (!kbdRoot || isMobileWebModeActive()) return;
  if (typeof heightPx === 'number' && Number.isFinite(heightPx)) {
    setMobileKeyboardHeight(heightPx, false);
  }
  const fullH = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (typeof visibleHeightPx === 'number' && Number.isFinite(visibleHeightPx)) {
    kbdVisibleHeight = clamp(Math.round(visibleHeightPx), 0, LIMITS.mobileKbdHeight.max);
  } else {
    kbdVisibleHeight = fullH;
  }
  kbdOpen = true;
  applyKeyboardCssVars();
  kbdRoot.classList.add('active');
  kbdRoot.setAttribute('aria-hidden', 'false');
  document.documentElement?.setAttribute?.('data-kbd-open', 'true');
  syncReopenBarVisibility();
  syncSoftKeyboardSuppression();
  historyBridge?.sync?.();
  if (isMobileMode()) {
    try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
  }
  requestAnimationFrame(() => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  });
}

export function closeMobileKeyboard() {
  stopBackspaceRepeat();
  cancelActiveKeyPress();
  closeClipboardPanel();
  kbdOpen = false;
  kbdVisibleHeight = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (kbdRoot) {
    kbdRoot.classList.remove('active', 'is-partially-lowered');
    kbdRoot.setAttribute('aria-hidden', 'true');
  }
  document.documentElement?.setAttribute?.('data-kbd-open', 'false');
  applyKeyboardCssVars();
  syncReopenBarVisibility();
  requestAnimationFrame(() => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  });
}

export function toggleMobileKeyboard() {
  if (kbdOpen) closeMobileKeyboard();
  else openMobileKeyboard();
  return kbdOpen;
}

export function setMobileKeyboardHeight(heightPx, shouldPersist = true) {
  const v = clamp(Math.round(Number(heightPx) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  state.mobileKbdHeight = v;
  if (!kbdOpen || kbdVisibleHeight >= LIMITS.mobileKbdHeight.min) {
    kbdVisibleHeight = v;
  }
  applyKeyboardCssVars();
  const slider = $('#mobile-kbd-height-slider');
  const label = $('#mobile-kbd-height-val');
  if (slider && Number(slider.value) !== v) slider.value = String(v);
  if (label) label.textContent = `${v}px`;
  if (shouldPersist) set(KEYS.mobileKbdHeight, v);
  else mirrorSet(KEYS.mobileKbdHeight, v);
  return v;
}

export function setMobileKeyboardKeyScale(scale, shouldPersist = true) {
  const v = Math.round(clamp(Number(scale) || DEFAULTS.mobileKbdKeyScale, LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max) * 100) / 100;
  state.mobileKbdKeyScale = v;
  applyKeyboardCssVars();
  const label = $('#mobile-kbd-size-label');
  if (label) label.value = String(Math.round(v * 100));
  if (shouldPersist) set(KEYS.mobileKbdKeyScale, v);
  else mirrorSet(KEYS.mobileKbdKeyScale, v);
  return v;
}

export function setMobileKeyboardLayer(layer, shouldPersist = true) {
  const next = MOBILE_KBD_LAYERS.includes(layer) ? layer : DEFAULTS.mobileKbdLayer;
  if (next === 'el' || next === 'en') lastLangLayer = next;
  if (next === 'sym' && state.mobileKbdLayer !== 'sym') symPage = 0;
  closeClipboardPanel();
  state.mobileKbdLayer = next;
  renderKeyboardKeys();
  if (shouldPersist) set(KEYS.mobileKbdLayer, next);
  else mirrorSet(KEYS.mobileKbdLayer, next);
  return next;
}

export function setMobileKeyboardHaptic(enabled, shouldPersist = true) {
  const onFlag = enabled !== false;
  state.mobileKbdHaptic = onFlag;
  const btn = $('#mobile-kbd-haptic-toggle');
  if (btn) {
    btn.classList.toggle('active', onFlag);
    btn.setAttribute('aria-pressed', String(onFlag));
    btn.textContent = onFlag ? 'Δόνηση Πλήκτρων: ΕΝΕΡΓΗ' : 'Δόνηση Πλήκτρων: ΑΝΕΝΕΡΓΗ';
  }
  if (shouldPersist) set(KEYS.mobileKbdHaptic, onFlag);
  else mirrorSet(KEYS.mobileKbdHaptic, onFlag);
  return onFlag;
}

export function setMobileKeyboardEnabled(enabled, shouldPersist = true) {
  const onFlag = enabled !== false;
  state.mobileKbdEnabled = onFlag;
  const btn = $('#mobile-kbd-enabled-toggle');
  if (btn) {
    btn.classList.toggle('active', onFlag);
    btn.setAttribute('aria-pressed', String(onFlag));
    btn.textContent = onFlag ? 'Ενσωματωμένο Πληκτρολόγιο: ΕΝΕΡΓΟ' : 'Ενσωματωμένο Πληκτρολόγιο: ΑΝΕΝΕΡΓΟ';
  }
  syncSoftKeyboardSuppression();
  if (!onFlag && isMobileMode() && kbdOpen) closeMobileKeyboard();
  syncReopenBarVisibility();
  if (shouldPersist) set(KEYS.mobileKbdEnabled, onFlag);
  else mirrorSet(KEYS.mobileKbdEnabled, onFlag);
  return onFlag;
}

export function applyMobileKeyboardPrefs() {
  applyKeyboardCssVars();
  syncSoftKeyboardSuppression();
  setMobileKeyboardEnabled(state.mobileKbdEnabled, false);
  setMobileKeyboardHeight(state.mobileKbdHeight, false);
  setMobileKeyboardKeyScale(state.mobileKbdKeyScale, false);
  setMobileKeyboardLayer(state.mobileKbdLayer, false);
  setMobileKeyboardHaptic(state.mobileKbdHaptic, false);
  syncReopenBarVisibility();
}

function buildBottomRow() {
  const row = document.createElement('div');
  row.className = 'mg-kbd-row is-row-bottom mg-kbd-row-bottom';
  row.dataset.rowLayout = 'bottom-fixed';

  // Col 1: ?123 / ABC numbers & symbols switcher (bottom far left)
  const symBtn = document.createElement('button');
  symBtn.type = 'button';
  symBtn.className = 'mg-kbd-key is-mod is-sym-switch';
  symBtn.dataset.kbdAction = 'layer';
  symBtn.dataset.kbdBottom = 'sym';
  symBtn.dataset.kbdTargetLayer = 'sym';
  symBtn.setAttribute('tabindex', '-1');
  symBtn.textContent = '?123';
  symBtn.title = 'Αριθμοί & Σύμβολα (?123)';
  symBtn.setAttribute('aria-label', 'Αριθμοί & Σύμβολα (?123)');

  // Col 2: Standalone dedicated TeX switcher key
  const latexBtn = document.createElement('button');
  latexBtn.type = 'button';
  latexBtn.className = 'mg-kbd-key is-mod is-latex-switch';
  latexBtn.dataset.kbdAction = 'layer';
  latexBtn.dataset.kbdBottom = 'latex';
  latexBtn.dataset.kbdTargetLayer = 'latex';
  latexBtn.setAttribute('tabindex', '-1');
  latexBtn.textContent = 'TeX';
  latexBtn.title = 'Πληκτρολόγιο LaTeX (TeX)';
  latexBtn.setAttribute('aria-label', 'Πληκτρολόγιο LaTeX (TeX)');

  // Col 3: Globe language switcher (ΕΛ ↔ EN)
  const globeBtn = document.createElement('button');
  globeBtn.type = 'button';
  globeBtn.className = 'mg-kbd-key is-mod is-globe';
  globeBtn.dataset.kbdAction = 'globe';
  globeBtn.dataset.kbdBottom = 'globe';
  globeBtn.setAttribute('tabindex', '-1');
  globeBtn.title = 'Εναλλαγή γλώσσας (ΕΛ ↔ EN)';
  globeBtn.setAttribute('aria-label', 'Εναλλαγή γλώσσας (ΕΛ ↔ EN)');
  globeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a14 14 0 0 1 0 18"></path><path d="M12 3a14 14 0 0 0 0 18"></path></svg>';

  // Col 4: Clean Integrated Spacebar Trackpad with double-direction arrows SVG
  const spaceBtn = document.createElement('button');
  spaceBtn.type = 'button';
  spaceBtn.className = 'mg-kbd-key is-space mg-spacebar-trackpad';
  spaceBtn.dataset.kbdAction = 'space';
  spaceBtn.dataset.kbdBottom = 'space';
  spaceBtn.setAttribute('tabindex', '-1');
  spaceBtn.setAttribute('aria-label', 'Spacebar: πάτημα για κενό ή οριζόντια ολίσθηση για κέρσορα');
  spaceBtn.title = 'Πάτημα για κενό · Σύρετε οριζόντια για κέρσορα';
  const spaceLabel = document.createElement('span');
  spaceLabel.className = 'mg-spacebar-label mg-spacebar-arrows';
  spaceLabel.setAttribute('aria-hidden', 'true');
  spaceLabel.innerHTML = '<svg viewBox="0 0 28 14" width="22" height="12" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3L2 7l5 4"></path><path d="M2 7h24"></path><path d="M21 3l5 4-5 4"></path></svg>';
  const spaceLangLabel = document.createElement('span');
  spaceLangLabel.className = 'mg-spacebar-lang';
  spaceLangLabel.setAttribute('aria-hidden', 'true');
  spaceLangLabel.textContent = lastLangLayer === 'en' ? 'QWERTY' : 'Ελληνικά';
  spaceBtn.appendChild(spaceLabel);
  spaceBtn.appendChild(spaceLangLabel);

  // Col 5: Comma (or '<' on =\\< page 2)
  const commaBtn = document.createElement('button');
  commaBtn.type = 'button';
  commaBtn.className = 'mg-kbd-key is-punct has-variants';
  commaBtn.dataset.kbdBottom = 'comma';
  commaBtn.dataset.kbdChar = ',';
  commaBtn.dataset.kbdVariants = ',';
  commaBtn.setAttribute('tabindex', '-1');
  commaBtn.textContent = ',';
  commaBtn.title = 'Κόμμα (παρατεταμένα ;, :)';
  commaBtn.setAttribute('aria-label', 'Κόμμα (παρατεταμένα ;, :)');

  // Col 6: Period (or '>' on =\\< page 2)
  const periodBtn = document.createElement('button');
  periodBtn.type = 'button';
  periodBtn.className = 'mg-kbd-key is-punct has-variants';
  periodBtn.dataset.kbdBottom = 'period';
  periodBtn.dataset.kbdChar = '.';
  periodBtn.dataset.kbdVariants = '.';
  periodBtn.setAttribute('tabindex', '-1');
  periodBtn.textContent = '.';
  periodBtn.title = 'Τελεία (παρατεταμένα , ? ! :)';
  periodBtn.setAttribute('aria-label', 'Τελεία (παρατεταμένα , ? ! :)');

  // Col 7: Enter
  const enterBtn = document.createElement('button');
  enterBtn.type = 'button';
  enterBtn.className = 'mg-kbd-key is-enter';
  enterBtn.dataset.kbdAction = 'enter';
  enterBtn.dataset.kbdBottom = 'enter';
  enterBtn.setAttribute('tabindex', '-1');
  enterBtn.textContent = '↵';
  enterBtn.title = 'Νέα γραμμή / Επιβεβαίωση';
  enterBtn.setAttribute('aria-label', 'Νέα γραμμή / Επιβεβαίωση');

  row.append(symBtn, latexBtn, globeBtn, spaceBtn, commaBtn, periodBtn, enterBtn);
  return { row, symBtn, latexBtn, commaBtn, globeBtn, spaceBtn, spaceLabel };
}

function buildKeyboardRoot() {
  const root = document.createElement('section');
  root.id = 'mg-mobile-keyboard';
  root.className = 'mg-mobile-keyboard';
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Προσαρμοσμένο πληκτρολόγιο MathGlass');
  root.setAttribute('aria-hidden', 'true');

  const sheet = document.createElement('div');
  sheet.className = 'mg-kbd-sheet';

  const dragHandle = document.createElement('div');
  dragHandle.className = 'mg-kbd-drag-handle';
  dragHandle.setAttribute('role', 'separator');
  dragHandle.setAttribute('aria-orientation', 'horizontal');
  dragHandle.setAttribute('aria-label', 'Σύρετε κάθετα για ρύθμιση ύψους ή απόκρυψη πληκτρολογίου');
  dragHandle.title = 'Σύρετε κάθετα (μαγνήτης στο 236px)';
  const dragPill = document.createElement('span');
  dragPill.className = 'mg-kbd-drag-pill';
  dragPill.setAttribute('aria-hidden', 'true');
  dragHandle.appendChild(dragPill);

  const top = document.createElement('div');
  top.className = 'mg-kbd-topbar';

  // Left slot: Conditional Undo / Redo (hidden unless active action exists)
  const topHistory = document.createElement('div');
  topHistory.className = 'mg-kbd-top-history';

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'mg-kbd-tool-btn mg-history-btn mg-history-undo';
  undoBtn.dataset.historyAction = 'undo';
  undoBtn.dataset.kbdTop = 'undo';
  undoBtn.setAttribute('tabindex', '-1');
  undoBtn.disabled = true;
  undoBtn.hidden = true;
  undoBtn.setAttribute('hidden', '');
  undoBtn.setAttribute('aria-hidden', 'true');
  undoBtn.title = 'Αναίρεση';
  undoBtn.setAttribute('aria-label', 'Αναίρεση');
  undoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"></path><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"></path></svg>';

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'mg-kbd-tool-btn mg-history-btn mg-history-redo';
  redoBtn.dataset.historyAction = 'redo';
  redoBtn.dataset.kbdTop = 'redo';
  redoBtn.setAttribute('tabindex', '-1');
  redoBtn.disabled = true;
  redoBtn.hidden = true;
  redoBtn.setAttribute('hidden', '');
  redoBtn.setAttribute('aria-hidden', 'true');
  redoBtn.title = 'Επανάληψη';
  redoBtn.setAttribute('aria-label', 'Επανάληψη');
  redoBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"></path><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"></path></svg>';

  topHistory.append(undoBtn, redoBtn);

  // Center slot: icon-only Clipboard button in the middle of the utility bar
  const clipboardBtn = document.createElement('button');
  clipboardBtn.type = 'button';
  clipboardBtn.className = 'mg-kbd-tool-btn mg-kbd-clipboard-btn';
  clipboardBtn.dataset.kbdTool = 'clipboard';
  clipboardBtn.dataset.kbdTop = 'clipboard';
  clipboardBtn.setAttribute('tabindex', '-1');
  clipboardBtn.setAttribute('aria-pressed', 'false');
  clipboardBtn.title = 'Πρόχειρο';
  clipboardBtn.setAttribute('aria-label', 'Πρόχειρο');
  clipboardBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><line x1="9" y1="11" x2="15" y2="11"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>';

  const tools = document.createElement('div');
  tools.className = 'mg-kbd-top-tools';

  const tabBtn = document.createElement('button');
  tabBtn.type = 'button';
  tabBtn.className = 'mg-kbd-tool-btn';
  tabBtn.dataset.kbdTool = 'tab';
  tabBtn.setAttribute('tabindex', '-1');
  tabBtn.title = 'Μετάβαση στο επόμενο πεδίο {…} / Αποδοχή πρότασης';
  tabBtn.textContent = '⇥';

  const hideBtn = document.createElement('button');
  hideBtn.type = 'button';
  hideBtn.className = 'mg-kbd-tool-btn mg-kbd-hide-btn';
  hideBtn.dataset.kbdTool = 'close';
  hideBtn.setAttribute('tabindex', '-1');
  hideBtn.title = 'Απόκρυψη πληκτρολογίου';
  hideBtn.setAttribute('aria-label', 'Απόκρυψη πληκτρολογίου');
  hideBtn.textContent = '▾';

  tools.append(tabBtn, hideBtn);

  // Dedicated Clipboard header bar (replaces normal topbar buttons when Clipboard is open)
  const clipboardHeader = document.createElement('div');
  clipboardHeader.className = 'mg-kbd-cb-header';
  clipboardHeader.hidden = true;
  clipboardHeader.setAttribute('hidden', '');
  clipboardHeader.setAttribute('aria-hidden', 'true');

  top.append(topHistory, clipboardBtn, tools, clipboardHeader);

  const keysHost = document.createElement('div');
  keysHost.className = 'mg-kbd-keys';

  const upperHost = document.createElement('div');
  upperHost.className = 'mg-kbd-rows-upper';

  const bottom = buildBottomRow();

  const clipboardPanel = document.createElement('div');
  clipboardPanel.className = 'mg-kbd-clipboard-panel';
  clipboardPanel.setAttribute('role', 'region');
  clipboardPanel.setAttribute('aria-label', 'Πρόχειρο');
  clipboardPanel.setAttribute('aria-hidden', 'true');
  clipboardPanel.hidden = true;
  clipboardPanel.setAttribute('hidden', '');

  keysHost.appendChild(upperHost);
  keysHost.appendChild(bottom.row);
  keysHost.appendChild(clipboardPanel);

  const previewPopup = document.createElement('div');
  previewPopup.className = 'mg-kbd-key-popup';
  previewPopup.setAttribute('aria-hidden', 'true');

  const longPressPopup = document.createElement('div');
  longPressPopup.className = 'mg-kbd-longpress-popup';
  longPressPopup.setAttribute('role', 'listbox');
  longPressPopup.setAttribute('aria-label', 'Παραλλαγές χαρακτήρα');

  sheet.appendChild(dragHandle);
  sheet.appendChild(top);
  sheet.appendChild(keysHost);
  root.appendChild(sheet);
  root.appendChild(previewPopup);
  root.appendChild(longPressPopup);

  // Slim reopen pill shown only when keyboard is closed on mobile/touch
  const reopenBar = document.createElement('button');
  reopenBar.type = 'button';
  reopenBar.className = 'mg-kbd-reopen-bar';
  reopenBar.setAttribute('aria-label', 'Άνοιγμα πληκτρολογίου MathGlass');
  reopenBar.title = 'Πατήστε ή σύρετε πάνω για το πληκτρολόγιο';
  const reopenPill = document.createElement('span');
  reopenPill.className = 'mg-kbd-reopen-pill';
  reopenPill.setAttribute('aria-hidden', 'true');
  const reopenLabel = document.createElement('span');
  reopenLabel.className = 'mg-kbd-reopen-label';
  reopenLabel.textContent = 'Πληκτρολόγιο ▴';
  reopenBar.append(reopenPill, reopenLabel);

  return {
    root,
    sheet,
    dragHandle,
    upperHost,
    bottom,
    clipboardBtn,
    clipboardHeader,
    clipboardPanel,
    previewPopup,
    longPressPopup,
    reopenBar,
  };
}

function pasteClipboardText(clipText) {
  const clean = typeof clipText === 'string' ? clipText.replace(/[\uFFF0-\uFFF5]/g, '').replace(/\r\n?/g, '\n') : '';
  if (!clean) return false;
  const target = getActiveEditable();
  if (!target) return false;
  focusTextareaNoScroll(target);
  const val = target.value || '';
  const s = Math.max(0, Math.min(val.length, target.selectionStart ?? val.length));
  const en = Math.max(s, Math.min(val.length, target.selectionEnd ?? s));
  replaceRangePreservingUndo(target, s, en, clean, s + clean.length, s + clean.length, 'paste');
  syncTargetAfterSimpleEdit(target);
  pulseHaptic(4);
  closeClipboardPanel();
  return true;
}

function closeClipboardPanel() {
  clipboardManager.close();
}

function openClipboardPanel() {
  clipboardManager.open();
}

function toggleClipboardPanel() {
  clipboardManager.toggle();
}

function wireKeyboardDragResize(dragHandle, reopenBar, sig) {
  let drag = null;
  const DRAG_SLOP = 5;

  if (dragHandle) {
    on(dragHandle, 'mousedown', e => e.preventDefault(), false, sig);
    on(dragHandle, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const target = getActiveEditable();
      if (target) focusTextareaNoScroll(target);
      drag = {
        mode: 'resize',
        pointerId: e.pointerId,
        startY: e.clientY,
        startVisibleH: kbdVisibleHeight || state.mobileKbdHeight || DEFAULT_KBD_HEIGHT_PX,
        dragging: false,
      };
      try { dragHandle.setPointerCapture(e.pointerId); } catch { }
    }, { passive: false }, sig);
  }

  if (reopenBar) {
    on(reopenBar, 'mousedown', e => e.preventDefault(), false, sig);
    on(reopenBar, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const target = getActiveEditable();
      if (target) focusTextareaNoScroll(target);
      drag = {
        mode: 'reopen',
        pointerId: e.pointerId,
        startY: e.clientY,
        startVisibleH: 0,
        dragging: false,
      };
      try { reopenBar.setPointerCapture(e.pointerId); } catch { }
    }, { passive: false }, sig);
  }

  const onMove = e => {
    if (!drag) return;
    if (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const dyUp = drag.startY - e.clientY;
    if (!drag.dragging) {
      if (Math.abs(dyUp) < DRAG_SLOP) return;
      drag.dragging = true;
      dragHandle?.classList?.add?.('is-dragging');
      document.body?.classList?.add?.('is-kbd-resizing');
      if (drag.mode === 'reopen' && dyUp > 0 && !kbdOpen) {
        openMobileKeyboard({ visibleHeightPx: Math.max(28, Math.round(dyUp)) });
      }
    }
    if (!kbdOpen) return;

    const rawH = drag.startVisibleH + dyUp;
    if (rawH < LIMITS.mobileKbdHeight.min) {
      // Smooth downward clip/slide without abrupt auto-hide!
      kbdVisibleHeight = clamp(Math.round(rawH), 0, LIMITS.mobileKbdHeight.min);
      applyKeyboardCssVars();
    } else {
      const snapped = snapKeyboardHeightPx(rawH);
      kbdVisibleHeight = snapped;
      setMobileKeyboardHeight(snapped, false);
    }
  };

  const endDrag = e => {
    if (!drag) return;
    if (e?.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const cur = drag;
    drag = null;
    dragHandle?.classList?.remove?.('is-dragging');
    document.body?.classList?.remove?.('is-kbd-resizing');
    try {
      (cur.mode === 'reopen' ? reopenBar : dragHandle)?.releasePointerCapture?.(e?.pointerId ?? cur.pointerId);
    } catch { }

    if (!cur.dragging) {
      if (cur.mode === 'reopen' && e?.type === 'pointerup') {
        openMobileKeyboard();
        pulseHaptic(4);
      }
      return;
    }

    if (cur.mode === 'reopen' && !kbdOpen) {
      return;
    }

    if (kbdVisibleHeight <= CLOSE_DRAG_THRESHOLD_PX) {
      closeMobileKeyboard();
    } else if (kbdVisibleHeight >= LIMITS.mobileKbdHeight.min) {
      setMobileKeyboardHeight(snapKeyboardHeightPx(kbdVisibleHeight), true);
    } else {
      // Remain cleanly open at user-released partial height (no abrupt jump!)
      applyKeyboardCssVars();
    }
  };

  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endDrag, false, sig);
  on(window, 'pointercancel', endDrag, false, sig);
  on(window, 'blur', endDrag, false, sig);
}

/**
 * Initializes the custom Gboard-style in-app mobile keyboard, long-press accents,
 * integrated Spacebar trackpad & Undo/Redo, smooth drag resize/clip, and OS keyboard suppression.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initMobileKeyboard(ac) {
  const sig = ac.signal;
  if (typeof document.createElement !== 'function') {
    applyMobileKeyboardPrefs();
    return;
  }

  let built = null;
  if (!$('#mg-mobile-keyboard')) {
    built = buildKeyboardRoot();
    kbdRoot = built.root;
    kbdSheet = built.sheet;
    kbdUpperHost = built.upperHost;
    kbdBottomRow = built.bottom.row;
    kbdClipboardBtn = built.clipboardBtn;
    kbdClipboardHeader = built.clipboardHeader;
    kbdClipboardPanel = built.clipboardPanel;
    kbdPreviewPopup = built.previewPopup;
    kbdLongPressPopup = built.longPressPopup;
    kbdReopenBar = built.reopenBar;

    const npView = $('#notepad-view');
    if (npView && npView.parentNode) {
      npView.parentNode.insertBefore(kbdRoot, npView.nextSibling);
      npView.parentNode.insertBefore(kbdReopenBar, kbdRoot.nextSibling);
    } else if (typeof document.body?.appendChild === 'function') {
      document.body.appendChild(kbdRoot);
      document.body.appendChild(kbdReopenBar);
    }
  } else {
    kbdRoot = $('#mg-mobile-keyboard');
    kbdSheet = kbdRoot.querySelector('.mg-kbd-sheet');
    kbdUpperHost = kbdRoot.querySelector('.mg-kbd-rows-upper');
    kbdBottomRow = kbdRoot.querySelector('.mg-kbd-row-bottom');
    kbdClipboardBtn = kbdRoot.querySelector('.mg-kbd-clipboard-btn');
    kbdClipboardHeader = kbdRoot.querySelector('.mg-kbd-cb-header');
    kbdClipboardPanel = kbdRoot.querySelector('.mg-kbd-clipboard-panel');
    kbdPreviewPopup = kbdRoot.querySelector('.mg-kbd-key-popup');
    kbdLongPressPopup = kbdRoot.querySelector('.mg-kbd-longpress-popup');
    kbdReopenBar = $('.mg-kbd-reopen-bar');
  }

  clipboardManager.bind({
    root: kbdRoot,
    clipboardBtn: kbdClipboardBtn,
    headerBar: kbdClipboardHeader,
    panel: kbdClipboardPanel,
    signal: sig,
  });

  if (typeof document.addEventListener === 'function') {
    const captureSelectionClip = e => {
      const target = e.target;
      let selected = '';
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        const s = target.selectionStart ?? 0;
        const en = target.selectionEnd ?? 0;
        if (en > s) selected = (target.value || '').slice(s, en);
      } else if (typeof window.getSelection === 'function') {
        selected = window.getSelection()?.toString?.() || '';
      }
      if (selected) recordClipboardClip(selected);
    };
    on(document, 'copy', captureSelectionClip, false, sig);
    on(document, 'cut', captureSelectionClip, false, sig);
  }

  applyMobileKeyboardPrefs();
  renderKeyboardKeys();

  const spaceBtn = kbdBottomRow?.querySelector?.('.mg-spacebar-trackpad');
  const spaceLabel = spaceBtn?.querySelector?.('.mg-spacebar-label');
  const undoBtn = kbdRoot.querySelector?.('.mg-history-undo');
  const redoBtn = kbdRoot.querySelector?.('.mg-history-redo');

  if (spaceBtn) {
    bindSpacebarTrackpad(spaceBtn, getActiveEditable, sig, {
      labelEl: spaceLabel,
      hasArrowIcon: true,
      getIdleLabel: () => '',
    });
  }
  if (undoBtn && redoBtn) {
    historyBridge = bindIntegratedHistory({ undoBtn, redoBtn }, getActiveEditable, sig);
  }

  if (kbdClipboardBtn) {
    let lastClipboardTapAt = 0;
    on(kbdClipboardBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(kbdClipboardBtn, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      lastClipboardTapAt = Date.now();
      pulseHaptic(3);
      toggleClipboardPanel();
    }, { passive: false }, sig);
    on(kbdClipboardBtn, 'click', e => {
      if ((Date.now() - lastClipboardTapAt) <= 350) {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        return;
      }
      e?.preventDefault?.();
      e?.stopPropagation?.();
      pulseHaptic(3);
      toggleClipboardPanel();
    }, false, sig);
  }

  wireKeyboardDragResize(built?.dragHandle || kbdRoot.querySelector?.('.mg-kbd-drag-handle'), kbdReopenBar, sig);

  on(kbdRoot, 'mousedown', e => {
    if (e.target?.closest?.('textarea, input, .mg-kbd-cb-modal-card')) return;
    e.preventDefault();
  }, false, sig);
  on(kbdRoot, 'contextmenu', e => e.preventDefault(), false, sig);
  on(kbdRoot, 'selectstart', e => {
    if (e.target?.closest?.('textarea, input')) return;
    e.preventDefault();
  }, false, sig);
  on(kbdRoot, 'touchmove', e => {
    if (activeKeyPress) e.preventDefault();
  }, { passive: false }, sig);

  on(kbdRoot, 'pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    // Ignore drag handle, spacebar, undo/redo, and clipboard button/header/panel (handled by their own controllers)
    if (e.target?.closest?.('.mg-kbd-drag-handle, .mg-spacebar-trackpad, .mg-history-btn, .mg-kbd-clipboard-btn, .mg-kbd-cb-header, .mg-kbd-clipboard-panel')) {
      return;
    }

    e.preventDefault();

    const toolBtn = e.target?.closest?.('.mg-kbd-tool-btn');
    if (toolBtn) {
      pulseHaptic(3);
      if (toolBtn.dataset.kbdTool === 'close') closeMobileKeyboard();
      else if (toolBtn.dataset.kbdTool === 'tab') performSlotJump();
      return;
    }

    const keyBtn = e.target?.closest?.('.mg-kbd-key');
    if (!keyBtn) return;

    if (handleImmediateActionKey(keyBtn)) {
      if (keyBtn.dataset.kbdAction === 'backspace') {
        stopBackspaceRepeat();
        backspaceRepeatTimer = setTimeout(() => {
          backspaceRepeatInterval = setInterval(() => {
            performBackspace();
          }, 65);
        }, 380);
      }
      return;
    }

    // Character / snippet key: support preview bubble + Gboard long-press popup
    cancelActiveKeyPress();
    keyBtn.classList?.add?.('is-pressed');
    showKeyPreviewBubble(keyBtn);

    const variants = getVariantsForButton(keyBtn);
    const press = {
      pointerId: e.pointerId,
      keyBtn,
      variants,
      popupOpen: false,
      popupReversed: false,
      hasSlidPastDeadzone: false,
      selectedIndex: 0,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      popupAnchorX: e.clientX,
      timer: null,
    };
    activeKeyPress = press;

    if (variants.length > 0) {
      press.timer = setTimeout(() => {
        if (activeKeyPress === press) {
          openLongPressMenu(press);
        }
      }, LONG_PRESS_DELAY_MS);
    }
    try { kbdRoot.setPointerCapture?.(e.pointerId); } catch { }
  }, { passive: false }, sig);

  on(window, 'pointermove', e => {
    if (!activeKeyPress) return;
    if (e.pointerId !== undefined && activeKeyPress.pointerId !== undefined && e.pointerId !== activeKeyPress.pointerId) return;
    if (Number.isFinite(e.clientX)) activeKeyPress.lastX = e.clientX;
    if (Number.isFinite(e.clientY)) activeKeyPress.lastY = e.clientY;
    if (!activeKeyPress.popupOpen) return;
    if (isOutsideLongPressZone(activeKeyPress, e.clientX, e.clientY)) {
      const pointerId = activeKeyPress.pointerId;
      cancelActiveKeyPress();
      try { kbdRoot?.releasePointerCapture?.(e?.pointerId ?? pointerId); } catch { }
      return;
    }
    updateLongPressSelection(activeKeyPress, e.clientX);
  }, false, sig);

  const finishKeyPointer = e => {
    stopBackspaceRepeat();
    if (!activeKeyPress) return;
    if (e?.pointerId !== undefined && activeKeyPress.pointerId !== undefined && e.pointerId !== activeKeyPress.pointerId) return;

    const press = activeKeyPress;
    clearTimeout(press.timer);
    press.keyBtn?.classList?.remove?.('is-pressed');
    activeKeyPress = null;
    try { kbdRoot?.releasePointerCapture?.(e?.pointerId ?? press.pointerId); } catch { }

    const committedPopup = press.popupOpen;
    const chosenVariant = committedPopup ? press.variants[press.selectedIndex] : null;
    hideKeyPopups();

    if (e?.type === 'pointerup') {
      if (committedPopup && chosenVariant) {
        commitVariant(chosenVariant);
      } else if (!committedPopup) {
        commitStandardKey(press.keyBtn);
      }
    }
  };

  on(window, 'pointerup', finishKeyPointer, false, sig);
  on(window, 'pointercancel', finishKeyPointer, false, sig);
  on(window, 'blur', finishKeyPointer, false, sig);

  // Open custom keyboard when user explicitly taps a managed field in mobile mode
  if (typeof document.addEventListener === 'function') {
    on(document, 'pointerdown', e => {
      const editable = e.target?.closest?.(getManagedInputSelectors());
      if (isManagedEditable(editable)) {
        lastEditableTarget = editable;
        lastPointerTapAt = performance.now();
      }
    }, true, sig);

    on(document, 'pointerup', e => {
      const editable = e.target?.closest?.(getManagedInputSelectors());
      if (!isManagedEditable(editable)) return;
      if (!isMobileMode() || state.mobileKbdEnabled === false || isMobileWebModeActive()) return;
      if (performance.now() < suppressAutoOpenUntil) return;
      syncSoftKeyboardSuppression();
      try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
      historyBridge?.sync?.();
      if (!kbdOpen) openMobileKeyboard();
    }, true, sig);

    on(document, 'focusin', e => {
      const editable = e.target;
      if (!isManagedEditable(editable)) return;
      lastEditableTarget = editable;
      historyBridge?.sync?.();
      if (!isMobileMode() || state.mobileKbdEnabled === false || isMobileWebModeActive()) return;
      syncSoftKeyboardSuppression();
      try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
      const tappedRecently = performance.now() - lastPointerTapAt < 600;
      if (tappedRecently && performance.now() >= suppressAutoOpenUntil && !kbdOpen) {
        openMobileKeyboard();
      }
    }, true, sig);
  }

  sig?.addEventListener('abort', () => {
    stopBackspaceRepeat();
    cancelActiveKeyPress();
    kbdOpen = false;
  }, { once: true });
}

if (typeof window !== 'undefined') {
  window.__isMobileKeyboardOpen = isMobileKeyboardOpen;
  window.__isMobileWebModeActive = isMobileWebModeActive;
  window.__setMobileWebModeActive = setMobileWebModeActive;
  window.__enterMobileWebMode = () => setMobileWebModeActive(true);
  window.__exitMobileWebMode = () => setMobileWebModeActive(false);
  window.__getMobileKeyboardVisibleHeight = getMobileKeyboardVisibleHeight;
  window.__openMobileKeyboard = openMobileKeyboard;
  window.__closeMobileKeyboard = closeMobileKeyboard;
  window.__toggleMobileKeyboard = toggleMobileKeyboard;
  window.__setMobileKeyboardHeight = setMobileKeyboardHeight;
  window.__setMobileKeyboardLayer = setMobileKeyboardLayer;
  window.__rebuildMobileKeyboard = renderKeyboardKeys;
  window.__recordClipboardClip = recordClipboardClip;
  window.__suppressNextMobileKeyboardAutoOpen = () => { suppressAutoOpenUntil = performance.now() + 350; };
}
