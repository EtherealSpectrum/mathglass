import { DEFAULTS } from '../../../core/constants.js';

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
export const LATEX_UPPER_ROWS = [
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

export const SYM_PAGE_1_ROWS = [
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

export const SYM_PAGE_2_ROWS = [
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

export const EN_UPPER_ROWS = [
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
export const EL_UPPER_ROWS = [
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

export function getUpperRowsForLayer(layer, curSymPage = 0) {
  if (layer === 'el') return EL_UPPER_ROWS;
  if (layer === 'en') return EN_UPPER_ROWS;
  if (layer === 'sym') return curSymPage === 1 ? SYM_PAGE_2_ROWS : SYM_PAGE_1_ROWS;
  return LATEX_UPPER_ROWS;
}
