import { normalizeSearchStr, buildAliasList, extractPrimaryCommands } from '../../core/latex-search.js';
import { resolveItemForEngine } from '../../core/math-engine.js';

export const LATEX_AC_ITEMS = [
  { cmd: '\\frac', ins: '\\frac{}{}', back: 3, tex: '\\frac{a}{b}', desc: 'Κλάσμα' },
  { cmd: '\\dfrac', ins: '\\dfrac{}{}', back: 3, tex: '\\dfrac{a}{b}', desc: 'Κλάσμα (display)' },
  { cmd: '\\tfrac', ins: '\\tfrac{}{}', back: 3, tex: '\\tfrac{a}{b}', desc: 'Κλάσμα (inline)' },
  { cmd: '\\sqrt', ins: '\\sqrt{}', back: 1, tex: '\\sqrt{x}', desc: 'Τετραγωνική ρίζα' },
  { cmd: '\\sum', ins: '\\sum_{}^{}', back: 4, tex: '\\sum_{i=1}^n', desc: 'Άθροισμα' },
  { cmd: '\\prod', ins: '\\prod_{}^{}', back: 4, tex: '\\prod_{i=1}^n', desc: 'Γινόμενο' },
  { cmd: '\\int', ins: '\\int_{}^{}', back: 4, tex: '\\int_a^b', desc: 'Ολοκλήρωμα' },
  { cmd: '\\iint', ins: '\\iint', back: 0, tex: '\\iint', desc: 'Διπλό ολοκλήρωμα' },
  { cmd: '\\oint', ins: '\\oint', back: 0, tex: '\\oint', desc: 'Επικαμπύλιο ολοκλήρωμα' },
  { cmd: '\\lim', ins: '\\lim_{x \\to }', back: 1, tex: '\\lim_{x \\to 0}', desc: 'Όριο' },
  { cmd: '\\infty', ins: '\\infty', back: 0, tex: '\\infty', desc: 'Άπειρο' },
  { cmd: '\\to', ins: '\\to ', back: 0, tex: '\\to', desc: 'Βέλος' },
  { cmd: '\\rightarrow', ins: '\\rightarrow', back: 0, tex: '\\rightarrow', desc: 'Δεξί βέλος' },
  { cmd: '\\leftarrow', ins: '\\leftarrow', back: 0, tex: '\\leftarrow', desc: 'Αριστερό βέλος' },
  { cmd: '\\leftrightarrow', ins: '\\leftrightarrow', back: 0, tex: '\\leftrightarrow', desc: 'Αμφίδρομο βέλος' },
  { cmd: '\\Rightarrow', ins: '\\Rightarrow', back: 0, tex: '\\Rightarrow', desc: 'Διπλό δεξί βέλος' },
  { cmd: '\\Leftarrow', ins: '\\Leftarrow', back: 0, tex: '\\Leftarrow', desc: 'Διπλό αριστερό βέλος' },
  { cmd: '\\Leftrightarrow', ins: '\\Leftrightarrow', back: 0, tex: '\\Leftrightarrow', desc: 'Διπλό αμφίδρομο βέλος' },
  { cmd: '\\longrightarrow', ins: '\\longrightarrow', back: 0, tex: '\\longrightarrow', desc: 'Μακρύ δεξί βέλος' },
  { cmd: '\\longleftarrow', ins: '\\longleftarrow', back: 0, tex: '\\longleftarrow', desc: 'Μακρύ αριστερό βέλος' },
  { cmd: '\\longleftrightarrow', ins: '\\longleftrightarrow', back: 0, tex: '\\longleftrightarrow', desc: 'Μακρύ αμφίδρομο βέλος' },
  { cmd: '\\Longrightarrow', ins: '\\Longrightarrow', back: 0, tex: '\\Longrightarrow', desc: 'Μακρύ διπλό δεξί βέλος' },
  { cmd: '\\Longleftarrow', ins: '\\Longleftarrow', back: 0, tex: '\\Longleftarrow', desc: 'Μακρύ διπλό αριστερό βέλος' },
  { cmd: '\\Longleftrightarrow', ins: '\\Longleftrightarrow', back: 0, tex: '\\Longleftrightarrow', desc: 'Μακρύ διπλό αμφίδρομο βέλος' },
  { cmd: '\\uparrow', ins: '\\uparrow', back: 0, tex: '\\uparrow', desc: 'Πάνω βέλος' },
  { cmd: '\\downarrow', ins: '\\downarrow', back: 0, tex: '\\downarrow', desc: 'Κάτω βέλος' },
  { cmd: '\\updownarrow', ins: '\\updownarrow', back: 0, tex: '\\updownarrow', desc: 'Πάνω-κάτω βέλος' },
  { cmd: '\\Uparrow', ins: '\\Uparrow', back: 0, tex: '\\Uparrow', desc: 'Διπλό πάνω βέλος' },
  { cmd: '\\Downarrow', ins: '\\Downarrow', back: 0, tex: '\\Downarrow', desc: 'Διπλό κάτω βέλος' },
  { cmd: '\\Updownarrow', ins: '\\Updownarrow', back: 0, tex: '\\Updownarrow', desc: 'Διπλό πάνω-κάτω βέλος' },
  { cmd: '\\nLeftrightarrow', ins: '\\nLeftrightarrow', back: 0, tex: '\\nLeftrightarrow', desc: 'Όχι διπλό αμφίδρομο' },
  { cmd: '\\implies', ins: '\\implies ', back: 0, tex: '\\implies', desc: 'Συνεπάγεται' },
  { cmd: '\\iff', ins: '\\iff ', back: 0, tex: '\\iff', desc: 'Ισοδυναμία' },
  { cmd: '\\equiv', ins: '\\equiv ', back: 0, tex: '\\equiv', desc: 'Ισοδύναμο / mod' },
  { cmd: '\\approx', ins: '\\approx ', back: 0, tex: '\\approx', desc: 'Περίπου ίσο' },
  { cmd: '\\neq', ins: '\\neq ', back: 0, tex: '\\neq', desc: 'Διάφορο' },
  { cmd: '\\leq', ins: '\\leq ', back: 0, tex: '\\leq', desc: 'Μικρότερο ή ίσο' },
  { cmd: '\\geq', ins: '\\geq ', back: 0, tex: '\\geq', desc: 'Μεγαλύτερο ή ίσο' },
  { cmd: '\\pm', ins: '\\pm ', back: 0, tex: '\\pm', desc: 'Συν-πλην' },
  { cmd: '\\mp', ins: '\\mp ', back: 0, tex: '\\mp', desc: 'Πλην-συν' },
  { cmd: '\\cdot', ins: '\\cdot ', back: 0, tex: '\\cdot', desc: 'Τελεία γινομένου' },
  { cmd: '\\times', ins: '\\times ', back: 0, tex: '\\times', desc: 'Πολλαπλασιασμός' },
  { cmd: '\\div', ins: '\\div ', back: 0, tex: '\\div', desc: 'Διαίρεση' },
  { cmd: '\\partial', ins: '\\partial', back: 0, tex: '\\partial', desc: 'Μερική παράγωγος' },
  { cmd: '\\nabla', ins: '\\nabla', back: 0, tex: '\\nabla', desc: 'Ανάδελτα / Gradient' },
  { cmd: '\\forall', ins: '\\forall ', back: 0, tex: '\\forall', desc: 'Για κάθε' },
  { cmd: '\\exists', ins: '\\exists ', back: 0, tex: '\\exists', desc: 'Υπάρχει' },
  { cmd: '\\in', ins: '\\in ', back: 0, tex: '\\in', desc: 'Ανήκει στο σύνολο' },
  { cmd: '\\notin', ins: '\\notin ', back: 0, tex: '\\notin', desc: 'Δεν ανήκει' },
  { cmd: '\\subset', ins: '\\subset ', back: 0, tex: '\\subset', desc: 'Υποσύνολο' },
  { cmd: '\\subseteq', ins: '\\subseteq ', back: 0, tex: '\\subseteq', desc: 'Υποσύνολο (ή ίσο)' },
  { cmd: '\\cup', ins: '\\cup ', back: 0, tex: '\\cup', desc: 'Ένωση συνόλων' },
  { cmd: '\\cap', ins: '\\cap ', back: 0, tex: '\\cap', desc: 'Τομή συνόλων' },
  { cmd: '\\emptyset', ins: '\\emptyset', back: 0, tex: '\\emptyset', desc: 'Κενό σύνολο' },
  { cmd: '\\mathbb', ins: '\\mathbb{}', back: 1, tex: '\\mathbb{R}', desc: 'Σύνολο αριθμών' },
  { cmd: '\\mathcal', ins: '\\mathcal{}', back: 1, tex: '\\mathcal{F}', desc: 'Καλλιγραφικά' },
  { cmd: '\\mathrm', ins: '\\mathrm{}', back: 1, tex: '\\mathrm{d}x', desc: 'Ορθή γραφή' },
  { cmd: '\\mathbf', ins: '\\mathbf{}', back: 1, tex: '\\mathbf{v}', desc: 'Έντονα μαθηματικά' },
  { cmd: '\\text', ins: '\\text{}', back: 1, tex: '\\text{αν}', desc: 'Κείμενο εντός LaTeX' },
  { cmd: '\\vec', ins: '\\vec{}', back: 1, tex: '\\vec{u}', desc: 'Διάνυσμα' },
  { cmd: '\\hat', ins: '\\hat{}', back: 1, tex: '\\hat{x}', desc: 'Καπέλο / εκτιμητής' },
  { cmd: '\\bar', ins: '\\bar{}', back: 1, tex: '\\bar{x}', desc: 'Μέσος όρος / συζυγής' },
  { cmd: '\\overline', ins: '\\overline{}', back: 1, tex: '\\overline{AB}', desc: 'Άνω γραμμή / ευθ. τμήμα' },
  { cmd: '\\underline', ins: '\\underline{}', back: 1, tex: '\\underline{x}', desc: 'Υπογράμμιση' },
  { cmd: '\\binom', ins: '\\binom{}{}', back: 3, tex: '\\binom{n}{k}', desc: 'Διωνυμικός συντελεστής' },
  { cmd: '\\left(', ins: '\\left(\\right)', back: 7, tex: '\\left(x\\right)', desc: 'Προσαρμοζόμενες παρενθέσεις' },
  { cmd: '\\sin', ins: '\\sin ', back: 0, tex: '\\sin', desc: 'Ημίτονο' },
  { cmd: '\\cos', ins: '\\cos ', back: 0, tex: '\\cos', desc: 'Συνημίτονο' },
  { cmd: '\\tan', ins: '\\tan ', back: 0, tex: '\\tan', desc: 'Εφαπτομένη' },
  { cmd: '\\cot', ins: '\\cot ', back: 0, tex: '\\cot', desc: 'Συνεφαπτομένη' },
  { cmd: '\\ln', ins: '\\ln ', back: 0, tex: '\\ln', desc: 'Φυσικός λογάριθμος' },
  { cmd: '\\log', ins: '\\log_{}', back: 1, tex: '\\log_{10}', desc: 'Λογάριθμος' },
  { cmd: '\\exp', ins: '\\exp ', back: 0, tex: '\\exp', desc: 'Εκθετική' },
  { cmd: '\\alpha', ins: '\\alpha', back: 0, tex: '\\alpha', desc: 'Ελληνικό α' },
  { cmd: '\\beta', ins: '\\beta', back: 0, tex: '\\beta', desc: 'Ελληνικό β' },
  { cmd: '\\gamma', ins: '\\gamma', back: 0, tex: '\\gamma', desc: 'Ελληνικό γ' },
  { cmd: '\\delta', ins: '\\delta', back: 0, tex: '\\delta', desc: 'Ελληνικό δ' },
  { cmd: '\\epsilon', ins: '\\epsilon', back: 0, tex: '\\epsilon', desc: 'Ελληνικό ε' },
  { cmd: '\\varepsilon', ins: '\\varepsilon', back: 0, tex: '\\varepsilon', desc: 'Ελληνικό ε (καμπύλο)' },
  { cmd: '\\zeta', ins: '\\zeta', back: 0, tex: '\\zeta', desc: 'Ελληνικό ζ' },
  { cmd: '\\eta', ins: '\\eta', back: 0, tex: '\\eta', desc: 'Ελληνικό η' },
  { cmd: '\\theta', ins: '\\theta', back: 0, tex: '\\theta', desc: 'Ελληνικό θ' },
  { cmd: '\\vartheta', ins: '\\vartheta', back: 0, tex: '\\vartheta', desc: 'Ελληνικό θ (παραλλαγή)' },
  { cmd: '\\lambda', ins: '\\lambda', back: 0, tex: '\\lambda', desc: 'Ελληνικό λ' },
  { cmd: '\\mu', ins: '\\mu', back: 0, tex: '\\mu', desc: 'Ελληνικό μ' },
  { cmd: '\\nu', ins: '\\nu', back: 0, tex: '\\nu', desc: 'Ελληνικό ν' },
  { cmd: '\\xi', ins: '\\xi', back: 0, tex: '\\xi', desc: 'Ελληνικό ξ' },
  { cmd: '\\pi', ins: '\\pi', back: 0, tex: '\\pi', desc: 'Ελληνικό π' },
  { cmd: '\\rho', ins: '\\rho', back: 0, tex: '\\rho', desc: 'Ελληνικό ρ' },
  { cmd: '\\sigma', ins: '\\sigma', back: 0, tex: '\\sigma', desc: 'Ελληνικό σ' },
  { cmd: '\\tau', ins: '\\tau', back: 0, tex: '\\tau', desc: 'Ελληνικό τ' },
  { cmd: '\\upsilon', ins: '\\upsilon', back: 0, tex: '\\upsilon', desc: 'Ελληνικό υ' },
  { cmd: '\\phi', ins: '\\phi', back: 0, tex: '\\phi', desc: 'Ελληνικό φ' },
  { cmd: '\\varphi', ins: '\\varphi', back: 0, tex: '\\varphi', desc: 'Ελληνικό φ (καμπύλο)' },
  { cmd: '\\chi', ins: '\\chi', back: 0, tex: '\\chi', desc: 'Ελληνικό χ' },
  { cmd: '\\psi', ins: '\\psi', back: 0, tex: '\\psi', desc: 'Ελληνικό ψ' },
  { cmd: '\\omega', ins: '\\omega', back: 0, tex: '\\omega', desc: 'Ελληνικό ω' },
  { cmd: '\\Gamma', ins: '\\Gamma', back: 0, tex: '\\Gamma', desc: 'Κεφαλαίο Γ' },
  { cmd: '\\Delta', ins: '\\Delta', back: 0, tex: '\\Delta', desc: 'Κεφαλαίο Δ' },
  { cmd: '\\Theta', ins: '\\Theta', back: 0, tex: '\\Theta', desc: 'Κεφαλαίο Θ' },
  { cmd: '\\Lambda', ins: '\\Lambda', back: 0, tex: '\\Lambda', desc: 'Κεφαλαίο Λ' },
  { cmd: '\\Xi', ins: '\\Xi', back: 0, tex: '\\Xi', desc: 'Κεφαλαίο Ξ' },
  { cmd: '\\Pi', ins: '\\Pi', back: 0, tex: '\\Pi', desc: 'Κεφαλαίο Π' },
  { cmd: '\\Sigma', ins: '\\Sigma', back: 0, tex: '\\Sigma', desc: 'Κεφαλαίο Σ' },
  { cmd: '\\Upsilon', ins: '\\Upsilon', back: 0, tex: '\\Upsilon', desc: 'Κεφαλαίο Υ' },
  { cmd: '\\Phi', ins: '\\Phi', back: 0, tex: '\\Phi', desc: 'Κεφαλαίο Φ' },
  { cmd: '\\Psi', ins: '\\Psi', back: 0, tex: '\\Psi', desc: 'Κεφαλαίο Ψ' },
  { cmd: '\\Omega', ins: '\\Omega', back: 0, tex: '\\Omega', desc: 'Κεφαλαίο Ω' },
  { cmd: '\\Re', ins: '\\Re', back: 0, tex: '\\Re', desc: 'Πραγματικό μέρος' },
  { cmd: '\\Im', ins: '\\Im', back: 0, tex: '\\Im', desc: 'Φανταστικό μέρος' },
  { cmd: '\\S', ins: '\\S', back: 0, tex: '\\S', desc: 'Παράγραφος (§)' },
  { cmd: '\\text{¶}', latexCmd: '\\text{¶}', katexCmd: '\\P', ins: '\\text{¶}', katexIns: '\\P', back: 0, tex: '\\text{¶}', katexTex: '\\P', desc: 'Σύμβολο παραγράφου (¶)' },
  { cmd: '\\text{£}', latexCmd: '\\text{£}', katexCmd: '\\pounds', ins: '\\text{£}', katexIns: '\\pounds', back: 0, tex: '\\text{£}', katexTex: '\\pounds', desc: 'Λίρα (£)' },
  { cmd: '\\text{©}', latexCmd: '\\text{©}', katexCmd: '\\copyright', ins: '\\text{©}', katexIns: '\\copyright', back: 0, tex: '\\text{©}', katexTex: '\\copyright', desc: 'Πνευματικά δικαιώματα (©)' },
  { cmd: '\\text{ß}', latexCmd: '\\text{ß}', katexCmd: '\\text{\\ss}', ins: '\\text{ß}', katexIns: '\\text{\\ss}', back: 0, tex: '\\text{ß}', katexTex: '\\text{\\ss}', desc: 'Γερμανικό Eszett (ß)' },
  { cmd: '\\text{ø}', latexCmd: '\\text{ø}', katexCmd: '\\text{\\o}', ins: '\\text{ø}', katexIns: '\\text{\\o}', back: 0, tex: '\\text{ø}', katexTex: '\\text{\\o}', desc: 'Δανικό ø' },
  { cmd: '\\text{Ø}', latexCmd: '\\text{Ø}', katexCmd: '\\text{\\O}', ins: '\\text{Ø}', katexIns: '\\text{\\O}', back: 0, tex: '\\text{Ø}', katexTex: '\\text{\\O}', desc: 'Δανικό κεφαλαίο Ø' },
  { cmd: '\\Pr', ins: '\\Pr', back: 0, tex: '\\Pr', desc: 'Πιθανότητα' },
  { cmd: '\\begin{cases}', ins: '\\begin{cases}\n & \\\\\n & \n\\end{cases}', back: 12, tex: '\\begin{cases} a \\\\ b \\end{cases}', desc: 'Σύστημα / κλαδική' },
  { cmd: '\\begin{aligned}', ins: '\\begin{aligned}\n &= \n\\end{aligned}', back: 14, tex: '\\begin{aligned} x &= 1 \\end{aligned}', desc: 'Στοίχιση εξισώσεων' },
  { cmd: '\\begin{pmatrix}', ins: '\\begin{pmatrix}\n & \\\\\n & \n\\end{pmatrix}', back: 14, tex: '\\begin{pmatrix} a & b \\end{pmatrix}', desc: 'Μήτρα (...)' },
  { cmd: '\\begin{bmatrix}', ins: '\\begin{bmatrix}\n & \\\\\n & \n\\end{bmatrix}', back: 14, tex: '\\begin{bmatrix} a & b \\end{bmatrix}', desc: 'Μήτρα [...]' },
  { cmd: '\\begin{vmatrix}', ins: '\\begin{vmatrix}\n & \\\\\n & \n\\end{vmatrix}', back: 14, tex: '\\begin{vmatrix} a & b \\end{vmatrix}', desc: 'Ορίζουσα |...|' },
  { cmd: '\\begin{Bmatrix}', ins: '\\begin{Bmatrix}\n & \\\\\n & \n\\end{Bmatrix}', back: 14, tex: '\\begin{Bmatrix} a & b \\end{Bmatrix}', desc: 'Μήτρα {...}' },
  { cmd: '\\begin{Vmatrix}', ins: '\\begin{Vmatrix}\n & \\\\\n & \n\\end{Vmatrix}', back: 14, tex: '\\begin{Vmatrix} a & b \\end{Vmatrix}', desc: 'Νόρμα ||...||' },
  { cmd: '\\begin{matrix}', ins: '\\begin{matrix}\n & \\\\\n & \n\\end{matrix}', back: 13, tex: '\\begin{matrix} a & b \\end{matrix}', desc: 'Απλός πίνακας' },
  { cmd: '\\color', ins: '{\\color{}}', back: 2, tex: '{\\color{red}x}', desc: 'Χρώμα κειμένου' },
  { cmd: '\\operatorname', ins: '\\operatorname{}', back: 1, tex: '\\operatorname{sgn}(x)', desc: 'Προσαρμοσμένος τελεστής' },
  { cmd: '\\overset', ins: '\\overset{}{}', back: 3, tex: '\\overset{a}{b}', desc: 'Σύμβολο από πάνω' },
  { cmd: '\\underset', ins: '\\underset{}{}', back: 3, tex: '\\underset{a}{b}', desc: 'Σύμβολο από κάτω' },
  { cmd: '\\overbrace', ins: '\\overbrace{}', back: 1, tex: '\\overbrace{abc}', desc: 'Πάνω αγκύλη' },
  { cmd: '\\underbrace', ins: '\\underbrace{}', back: 1, tex: '\\underbrace{abc}', desc: 'Κάτω αγκύλη' },
  { cmd: '\\widehat', ins: '\\widehat{}', back: 1, tex: '\\widehat{abc}', desc: 'Μεγάλο καπέλο' },
  { cmd: '\\widetilde', ins: '\\widetilde{}', back: 1, tex: '\\widetilde{abc}', desc: 'Μεγάλη περισπωμένη' },
  { cmd: '\\overrightarrow', ins: '\\overrightarrow{}', back: 1, tex: '\\overrightarrow{AB}', desc: 'Διάνυσμα (βέλος)' },
  { cmd: '\\xrightarrow', ins: '\\xrightarrow[]{}', back: 3, tex: '\\xrightarrow[n]{m}', desc: 'Εκτεταμένο δεξί βέλος' },
  { cmd: '\\xleftarrow', ins: '\\xleftarrow[]{}', back: 3, tex: '\\xleftarrow[n]{m}', desc: 'Εκτεταμένο αριστερό βέλος' },
];

const AC_RECENT_KEY = 'latex_ac_recent';
let acCatalogCache = null;
let acRecentList = null;

/**
 * Returns the cached MRU list of recently accepted LaTeX commands.
 * @returns {string[]}
 */
export function getAcRecentList() {
  if (acRecentList) return acRecentList;
  try {
    const raw = localStorage.getItem(AC_RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    acRecentList = Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : [];
  } catch {
    acRecentList = [];
  }
  return acRecentList;
}

/**
 * Records a command in the MRU autocomplete list.
 * @param {string} cmd
 * @returns {void}
 */
export function recordAcRecent(cmd) {
  if (!cmd) return;
  const list = getAcRecentList().filter(c => c !== cmd);
  list.unshift(cmd);
  if (list.length > 24) list.length = 24;
  acRecentList = list;
  try { localStorage.setItem(AC_RECENT_KEY, JSON.stringify(list)); } catch { }
}

function deriveAcEntryFromItem(item) {
  if (!item) return null;
  if (item.action === 'matrix-builder' && item.matrixType) {
    const env = item.matrixType;
    const cmd = `\\begin{${env}}`;
    return {
      cmd,
      ins: `\\begin{${env}}\n & \\\\\n & \n\\end{${env}}`,
      back: env.length + 7,
      tex: item.render || cmd,
      desc: item.title || env,
    };
  }
  if (item.action === 'monotonicity-builder') {
    return {
      cmd: '\\begin{array}{c|ccccc}',
      ins: "\\begin{array}{c|ccccc}\n  x & -\\infty & & x_1 & & +\\infty \\\\\n  \\hline\n  f'(x) & & + & 0 & - & \\\\\n  \\hline\n  f(x) & & \\nearrow & \\text{Τ.Μ.} & \\searrow & \n\\end{array}",
      back: 0,
      tex: item.render || '\\begin{array}{c|cc}+&-\\\\\\nearrow&\\searrow\\end{array}',
      desc: item.title || 'Πίνακας Μονοτονίας',
    };
  }
  const before = typeof item.before === 'string' ? item.before : '';
  const after = typeof item.after === 'string' ? item.after : '';
  const scopedColor = before.match(/^\{(\\color\{[a-zA-Z]+\})$/);
  if (scopedColor) {
    return { cmd: scopedColor[1], ins: before + after, back: after.length, tex: item.render || `${before}x${after}`, desc: item.title || scopedColor[1] };
  }
  if (!before.startsWith('\\')) return null;

  const opStar = before.match(/^\\operatorname\*?\{([a-zA-Z]+)\}(.*)$/);
  if (opStar) {
    return { cmd: `\\${opStar[1]}`, ins: before + after, back: after.length, tex: item.render || before + after, desc: item.title || opStar[1] };
  }
  const texCmd = before.match(/^\\(?:mathbb|mathbf|mathrm|mathcal|mathfrak|mathit|mathsf|mathtt|textcolor|color|text)\{(?:\\[a-zA-Z]+|[^\s{}]+)\}$/);
  if (texCmd && !after) return { cmd: before, ins: before, back: 0, tex: item.render || before, desc: item.title || before };

  const colTemplate = before.match(/^(\\(?:textcolor|color)\{[a-zA-Z]+\})\{$/);
  if (colTemplate) return { cmd: colTemplate[1], ins: before + after, back: after.length, tex: item.render || `${colTemplate[1]}{x}`, desc: item.title || colTemplate[1] };

  const leftDelim = before.match(/^(\\left\\?[a-zA-Z(.|\[]+)/);
  if (leftDelim && before.startsWith('\\left')) {
    const cleanCmd = leftDelim[1].trim();
    return { cmd: cleanCmd, ins: before + after, back: after.length, tex: item.render || `${before}x${after}`, desc: item.title || cleanCmd };
  }

  const baseMatch = before.match(/^(\\[a-zA-Z]+)/);
  if (!baseMatch || baseMatch[1].length < 2) return null;
  const cmd = baseMatch[1];
  const zeroArg = !after && before === cmd && !before.endsWith(' ');
  return {
    cmd,
    ins: zeroArg ? before : before + after,
    back: zeroArg ? 0 : after.length,
    tex: item.render || (after ? `${before}x${after}` : cmd),
    desc: item.title || cmd,
  };
}

/**
 * Invalidates the cached autocomplete catalog.
 * @returns {void}
 */
export function invalidateAutocompleteCatalog() {
  acCatalogCache = null;
}

/**
 * Builds or returns the searchable LaTeX command autocomplete catalog.
 * @returns {Array<object>}
 */
export function getAutocompleteCatalog() {
  if (acCatalogCache) return acCatalogCache;
  const map = new Map();

  const registerItem = (rawEntry, aliasesStr = '') => {
    if (!rawEntry || !rawEntry.cmd) return;
    // Preserve exact case because KaTeX commands are strictly case-sensitive
    // (e.g. \Leftrightarrow vs \leftrightarrow, \Rightarrow vs \rightarrow, \Delta vs \delta)
    const key = rawEntry.cmd;
    const existing = map.get(key);
    if (existing) {
      if (aliasesStr) {
        existing.aliasesNorm = `${existing.aliasesNorm} ${aliasesStr}`.trim();
        existing.aliasWords = existing.aliasesNorm.split(/\s+/).filter(Boolean);
      }
      return;
    }
    const cmdExact = rawEntry.cmd;
    const cmdExactNoSlash = cmdExact.startsWith('\\') ? cmdExact.slice(1) : cmdExact;
    const cmdNorm = normalizeSearchStr(cmdExact);
    const descNorm = normalizeSearchStr(rawEntry.desc || '');
    const combinedAlias = normalizeSearchStr(`${rawEntry.desc || ''} ${aliasesStr || ''}`);
    map.set(key, {
      ...rawEntry,
      cmdExact,
      cmdExactNoSlash,
      cmdNorm,
      cmdNoSlash: cmdNorm.startsWith('\\') ? cmdNorm.slice(1) : cmdNorm,
      descNorm,
      aliasesNorm: combinedAlias,
      aliasWords: combinedAlias.split(/[\s/(),]+/).filter(Boolean),
    });
  };

  for (const rawSeed of LATEX_AC_ITEMS) {
    const seed = resolveItemForEngine(rawSeed);
    const seedCmds = extractPrimaryCommands({ before: seed.cmd, render: seed.tex });
    const seedAliases = seedCmds.map(c => buildAliasList({ before: c, render: seed.tex, title: seed.desc }, '', '')).join(' ');
    registerItem(seed, seedAliases);
  }

  const toolbars = typeof window !== 'undefined'
    ? [window.TOOLBARS_ADVANCED_MATH, window.TOOLBARS_BASIC_MATH, window.TOOLBARS_STEM_SCIENCE]
    : [];
  for (const tbList of toolbars) {
    if (!Array.isArray(tbList)) continue;
    for (const tb of tbList) {
      for (const grp of tb.groups || []) {
        for (const rawItem of grp.items || []) {
          const item = resolveItemForEngine(rawItem);
          const derived = deriveAcEntryFromItem(item);
          if (!derived) continue;
          registerItem(derived, buildAliasList(item, grp.id, grp.title));
        }
      }
    }
  }

  acCatalogCache = Array.from(map.values());
  return acCatalogCache;
}

function countCaseOverlap(cmdNoSlash, qClean) {
  const idx = cmdNoSlash.toLowerCase().indexOf(qClean.toLowerCase());
  if (idx === -1) return 0;
  let hits = 0;
  for (let i = 0; i < qClean.length; i++) {
    if (cmdNoSlash[idx + i] === qClean[i]) hits++;
  }
  return hits;
}

/**
 * Ranks and filters LaTeX autocomplete commands for a Greek/Latin query string.
 * Includes both case-sensitive and case-insensitive matches, prioritizes
 * case-sensitive hits, groups identical commands differing only by case
 * side-by-side (e.g. `\rightarrow` next to `\Rightarrow`), and returns all
 * matching options unless an explicit finite `limit` is provided.
 *
 * @param {string} query - Query without leading backslash.
 * @param {Array<object>} [catalog] - Optional catalog override.
 * @param {string[]} [recentList] - Optional MRU command names.
 * @param {number} [limit=Infinity] - Optional max results limit.
 * @returns {Array<object>} Ranked autocomplete entries.
 */
export function filterAutocompleteCommands(query, catalog = getAutocompleteCatalog(), recentList = getAcRecentList(), limit = Infinity) {
  const qClean = String(query ?? '').replace(/^\\+/, '').trim();
  if (!qClean) return [];
  const qLower = qClean.toLowerCase();
  const hasLatin = /[a-zA-Z]/.test(qClean);
  const qNorm = normalizeSearchStr(qClean);
  const recentRank = new Map((recentList || []).map((c, idx) => [c, idx]));

  const groups = new Map();

  for (const item of catalog) {
    const cmdExact = item.cmdExact || item.cmd;
    const cmdExactNoSlash = item.cmdExactNoSlash || (cmdExact.startsWith('\\') ? cmdExact.slice(1) : cmdExact);
    const cmdLowerNoSlash = cmdExactNoSlash.toLowerCase();

    let csTier = 0;
    let ciTier = 0;
    let baseScore = 0;
    let caseOverlap = 0;

    if (hasLatin) {
      if (cmdExactNoSlash === qClean) csTier = 5;
      else if (cmdExactNoSlash.startsWith(qClean)) csTier = 4;
      else if (cmdExactNoSlash.startsWith('begin{' + qClean) || cmdExactNoSlash.startsWith('mathbb{' + qClean)) csTier = 3;
      else if (cmdExactNoSlash.includes(qClean)) csTier = 2;

      if (cmdLowerNoSlash === qLower) ciTier = 5;
      else if (cmdLowerNoSlash.startsWith(qLower)) ciTier = 4;
      else if (cmdLowerNoSlash.startsWith('begin{' + qLower) || cmdLowerNoSlash.startsWith('mathbb{' + qLower)) ciTier = 3;
      else if (cmdLowerNoSlash.includes(qLower)) ciTier = 2;

      if (csTier === 5) baseScore = 55000;
      else if (csTier === 4) baseScore = 45000;
      else if (ciTier === 5) baseScore = 42000;
      else if (ciTier === 4) baseScore = 40000;
      else if (csTier === 3) baseScore = 35000;
      else if (ciTier === 3) baseScore = 30000;
      else if (csTier === 2) baseScore = 25000;
      else if (ciTier === 2) baseScore = 20000;
      else if (qClean.length >= 3) {
        if (item.aliasWords.some(w => w.startsWith(qNorm))) baseScore = 5000;
        else if (item.aliasesNorm.includes(qNorm)) baseScore = 2000;
      }

      if (baseScore <= 0) continue;
      caseOverlap = countCaseOverlap(cmdExactNoSlash, qClean);
      baseScore += caseOverlap * 50;
    } else if (qNorm) {
      if (item.aliasWords.some(w => w.startsWith(qNorm))) baseScore = 34000;
      else if (item.aliasesNorm.includes(qNorm)) baseScore = 20000;
      if (baseScore <= 0) continue;
    } else {
      continue;
    }

    const recentBoost = recentRank.has(item.cmd) ? Math.max(30, 150 - recentRank.get(item.cmd) * 8) : 0;
    const lenPenalty = Math.min(500, cmdExactNoSlash.length * 10);
    const score = baseScore + recentBoost - lenPenalty;

    const groupKey = cmdLowerNoSlash;
    let grp = groups.get(groupKey);
    if (!grp) {
      grp = { key: groupKey, items: [], maxScore: -Infinity, minLen: Infinity };
      groups.set(groupKey, grp);
    }
    grp.items.push({ item, score, csTier, ciTier, caseOverlap, len: cmdExactNoSlash.length });
    if (score > grp.maxScore) grp.maxScore = score;
    if (cmdExactNoSlash.length < grp.minLen) grp.minLen = cmdExactNoSlash.length;
  }

  const sortedGroups = Array.from(groups.values());
  for (const grp of sortedGroups) {
    grp.items.sort((a, b) =>
      b.score - a.score
      || b.csTier - a.csTier
      || b.caseOverlap - a.caseOverlap
      || a.item.cmd.length - b.item.cmd.length
      || a.item.cmd.localeCompare(b.item.cmd)
    );
  }
  sortedGroups.sort((a, b) =>
    b.maxScore - a.maxScore
    || a.minLen - b.minLen
    || a.key.localeCompare(b.key)
  );

  const flat = [];
  for (const grp of sortedGroups) {
    for (const entry of grp.items) flat.push(entry.item);
  }
  return (Number.isFinite(limit) && limit > 0) ? flat.slice(0, limit) : flat;
}
