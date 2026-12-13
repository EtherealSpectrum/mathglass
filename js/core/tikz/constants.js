// Unit conversion factors, named TikZ colors/line-widths, TeX Unicode label map, and environment patterns.

export const CM_TO_PX = 96 / 2.54; // 37.7952755906
export const PT_TO_PX = 96 / 72;   // 1.3333333333
export const MM_TO_PX = CM_TO_PX / 10;
export const IN_TO_PX = 96;
export const EM_TO_PX = 16;

export const NAMED_COLORS = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008800',
  blue: '#0000ff',
  cyan: '#06b6d4',
  magenta: '#d946ef',
  yellow: '#eab308',
  orange: '#f97316',
  violet: '#7c3aed',
  purple: '#9333ea',
  pink: '#ec4899',
  brown: '#92400e',
  lime: '#84cc16',
  olive: '#65a30d',
  teal: '#0d9488',
  gray: '#6b7280',
  grey: '#6b7280',
  darkgray: '#374151',
  darkgrey: '#374151',
  lightgray: '#d1d5db',
  lightgrey: '#d1d5db',
  none: 'none',
};

export const NAMED_WIDTHS_PT = {
  'ultra thin': 0.1,
  'very thin': 0.2,
  thin: 0.4,
  semithick: 0.6,
  thick: 0.8,
  'very thick': 1.2,
  'ultra thick': 1.6,
};

export const TEX_UNICODE_SYMBOLS = [
  ['\\alpha', 'α'], ['\\beta', 'β'], ['\\gamma', 'γ'], ['\\delta', 'δ'],
  ['\\varepsilon', 'ε'], ['\\epsilon', 'ϵ'], ['\\zeta', 'ζ'], ['\\eta', 'η'],
  ['\\theta', 'θ'], ['\\vartheta', 'ϑ'], ['\\iota', 'ι'], ['\\kappa', 'κ'],
  ['\\lambda', 'λ'], ['\\mu', 'μ'], ['\\nu', 'ν'], ['\\xi', 'ξ'],
  ['\\pi', 'π'], ['\\varpi', 'ϖ'], ['\\rho', 'ρ'], ['\\varrho', 'ϱ'],
  ['\\sigma', 'σ'], ['\\varsigma', 'ς'], ['\\tau', 'τ'], ['\\upsilon', 'υ'],
  ['\\varphi', 'φ'], ['\\phi', 'ϕ'], ['\\chi', 'χ'], ['\\psi', 'ψ'], ['\\omega', 'ω'],
  ['\\Gamma', 'Γ'], ['\\Delta', 'Δ'], ['\\Theta', 'Θ'], ['\\Lambda', 'Λ'],
  ['\\Xi', 'Ξ'], ['\\Pi', 'Π'], ['\\Sigma', 'Σ'], ['\\Upsilon', 'Υ'],
  ['\\Phi', 'Φ'], ['\\Psi', 'Ψ'], ['\\Omega', 'Ω'],
  ['\\infty', '∞'], ['\\pm', '±'], ['\\mp', '∓'], ['\\times', '×'],
  ['\\cdot', '·'], ['\\div', '÷'], ['\\leq', '≤'], ['\\le', '≤'],
  ['\\geq', '≥'], ['\\ge', '≥'], ['\\neq', '≠'], ['\\ne', '≠'],
  ['\\approx', '≈'], ['\\equiv', '≡'], ['\\sim', '∼'], ['\\cong', '≅'],
  ['\\to', '→'], ['\\rightarrow', '→'], ['\\leftarrow', '←'], ['\\leftrightarrow', '↔'],
  ['\\Rightarrow', '⇒'], ['\\Leftarrow', '⇐'], ['\\Leftrightarrow', '⇔'],
  ['\\forall', '∀'], ['\\exists', '∃'], ['\\in', '∈'], ['\\notin', '∉'],
  ['\\subset', '⊂'], ['\\subseteq', '⊆'], ['\\cup', '∪'], ['\\cap', '∩'],
  ['\\emptyset', '∅'], ['\\varnothing', '∅'], ['\\partial', '∂'], ['\\nabla', '∇'],
  ['\\angle', '∠'], ['\\perp', '⊥'], ['\\parallel', '∥'], ['\\degree', '°'],
  ['\\circ', '°'], ['\\ldots', '…'], ['\\cdots', '⋯'], ['\\dots', '…'],
  ['\\prime', '′'], ['\\mathbb{R}', 'ℝ'], ['\\mathbb{N}', 'ℕ'], ['\\mathbb{Z}', 'ℤ'],
  ['\\mathbb{Q}', 'ℚ'], ['\\mathbb{C}', 'ℂ'],
];

export const TIKZ_ENV_RE = /\\begin\s*\{\s*tikzpicture\s*\}(?:\s*\[([\s\S]*?)\])?([\s\S]*?)\\end\s*\{\s*tikzpicture\s*\}/;
export const TIKZ_ENV_GLOBAL_RE = /\\begin\s*\{\s*tikzpicture\s*\}(?:\s*\[([\s\S]*?)\])?([\s\S]*?)\\end\s*\{\s*tikzpicture\s*\}/g;
