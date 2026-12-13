function translateArgRole(role) {
  const s = String(role || '').trim();
  const map = {
    'accent base': 'βάση διακριτικού',
    'color': 'χρώμα',
    'left arg': 'αριστερό όρισμα',
    'right arg': 'δεξιό όρισμα',
    'numerator': 'αριθμητής',
    'denominator': 'παρονομαστής',
    'sqrt argument': 'υπόρριζο',
    'subscript': 'δείκτης',
    'superscript': 'εκθέτης',
    'body': 'σώμα',
    'first argument': 'πρώτο όρισμα',
    'second argument': 'δεύτερο όρισμα',
  };
  if (map[s.toLowerCase()]) return map[s.toLowerCase()];
  const argTo = s.match(/^argument to '([^']+)'$/i);
  if (argTo) return `όρισμα για το ${argTo[1]}`;
  return s;
}

const ALREADY_GREEK_PREFIXES = [
  'Σφάλμα σύνταξης LaTeX:',
  'Σφάλμα σύνταξης KaTeX',
  'Σφάλμα μεταγλώττισης BusyTeX',
  'Η μηχανή απόδοσης ',
  'Η μετατροπή MathML ',
  'Μη έγκυρο διάγραμμα TikZ',
  'Μη έγκυρη σύνταξη LaTeX',
  'Χρονικό όριο εκτέλεσης BusyTeX',
  'Αποτυχία μεταγλώττισης BusyTeX',
  'Ο μεταγλωττιστής BusyTeX δεν είναι διαθέσιμος',
];

export function translateLatexErrorToGreek(err) {
  if (err && typeof err === 'object' && typeof err.greekMessage === 'string' && err.greekMessage.trim()) {
    return err.greekMessage.trim();
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  let msg = raw.trim();
  if (!msg) return 'Άγνωστο σφάλμα σύνταξης LaTeX.';

  for (const prefix of ALREADY_GREEK_PREFIXES) {
    if (msg.startsWith(prefix)) return msg;
  }

  msg = msg
    .replace(/^ParseError:\s*/i, '')
    .replace(/^KaTeX parse error:\s*/i, '')
    .replace(/^TeX input error:\s*/i, '')
    .replace(/^!\s*LaTeX Error:\s*/i, '')
    .replace(/^LaTeX Error:\s*/i, '')
    .replace(/^!\s*Package\s+([^\s]+)\s+Error:\s*/i, '[$1] ')
    .replace(/^!\s*/, '')
    .trim();

  // Εξαγωγή του τμήματος τοποθεσίας ("at position N: ..." ή "at end of input: ...")
  let locSuffix = '';
  const locPosMatch = msg.match(/\s+at position\s+(\d+)(?::\s*([\s\S]*))?$/i);
  const locEndMatch = !locPosMatch
    ? msg.match(/\s+at end of input(?::\s*([\s\S]*))?$/i)
    : null;

  if (locPosMatch && typeof locPosMatch.index === 'number') {
    msg = msg.slice(0, locPosMatch.index).trim();
    const pos = locPosMatch[1];
    const snippet = (locPosMatch[2] || '').trim();
    locSuffix = ` στη θέση ${pos}${snippet ? `: ${snippet}` : ''}`;
  } else if (locEndMatch && typeof locEndMatch.index === 'number') {
    msg = msg.slice(0, locEndMatch.index).trim();
    const snippet = (locEndMatch[1] || '').trim();
    locSuffix = ` στο τέλος της εισόδου${snippet ? `: ${snippet}` : ''}`;
  }

  const formatExpected = tok => (tok === 'EOF' ? 'τέλος εξίσωσης' : `«${tok}»`);

  const rules = [
    // --- Κοινά σφάλματα εντολών, αγκυλών & οριοθετών ---
    [/^Undefined control sequence:?\s*(.+)$/i, (_m, cmd) => `Άγνωστη εντολή LaTeX: ${cmd.replace(/\.$/, '')}`],
    [/^Undefined control sequence\.?$/i, 'Άγνωστη εντολή LaTeX'],
    [/^Missing close brace$/i, 'Λείπει κλείσιμο αγκίστρου «}»'],
    [/^Missing \} inserted\.?$/i, 'Λείπει κλείσιμο αγκίστρου «}»'],
    [/^Missing \{ inserted\.?$/i, 'Λείπει άνοιγμα αγκίστρου «{»'],
    [/^Extra \}, or forgotten \$\.?$/i, 'Περιττό κλείσιμο αγκίστρου «}» ή λείπει «$»'],
    [/^Too many \}'s\.?$/i, 'Πάρα πολλά κλεισίματα αγκίστρου «}»'],
    [/^Extra close brace or missing open brace$/i, 'Περιττό κλείσιμο αγκίστρου «}» ή λείπει άνοιγμα «{»'],
    [/^Extra open brace or missing close brace$/i, 'Λείπει κλείσιμο αγκίστρου «}» (ανοιχτό «{»)'],
    [/^Extra close brace while looking for (.+)$/i, (_m, tok) => `Περιττό κλείσιμο αγκίστρου «}» κατά την αναζήτηση του ${tok}`],
    [/^Extra close brace$/i, 'Περιττό κλείσιμο αγκίστρου «}»'],
    [/^Extra \}$/i, 'Περιττό κλείσιμο αγκίστρου «}»'],
    [/^Missing open brace for (subscript|superscript)$/i, (_m, kind) => `Αναμενόταν «{» μετά από ${kind === 'subscript' ? 'δείκτη (_)' : 'εκθέτη (^)'}`],
    [/^Missing argument for (.+)$/i, (_m, cmd) => `Λείπει όρισμα για την εντολή ${cmd}`],
    [/^Missing or unrecognized delimiter for (.+)$/i, (_m, cmd) => `Λείπει ή δεν αναγνωρίζεται ο οριοθέτης για ${cmd}`],
    [/^Misplaced (.+)$/i, (_m, tok) => `Λανθασμένη τοποθέτηση του «${tok}»`],
    [/^Extra \\left or missing \\right\.?$/i, 'Περιττό \\left ή λείπει το αντίστοιχο \\right'],
    [/^Missing \\left or extra \\right\.?$/i, 'Λείπει \\left ή υπάρχει περιττό \\right'],
    [/^Missing \\right\.?(?:\s+inserted)?$/i, 'Λείπει το αντίστοιχο \\right (π.χ. \\right) ή \\right.)'],
    [/^Missing \\left\.?$/i, 'Λείπει το αντίστοιχο \\left'],
    [/^Extra \\right\.?$/i, 'Περιττό \\right χωρίς αντίστοιχο \\left'],
    [/^Extra \\middle\.?$/i, 'Περιττή εντολή \\middle (εκτός ζεύγους \\left ... \\right)'],
    [/^\\middle without preceding \\left$/i, 'Η εντολή \\middle χρησιμοποιήθηκε χωρίς προηγούμενο \\left'],
    [/^Can't find closing delimiter for (.+)$/i, (_m, cmd) => `Δεν βρέθηκε οριοθέτης κλεισίματος για ${cmd}`],
    [/^Illegal delimiter:\s*'([^']+)'$/i, (_m, d) => `Μη έγκυρος οριοθέτης: «${d}»`],
    [/^Invalid delimiter\s*'([^']+)'\s*after\s*'([^']+)'$/i, (_m, d, fn) => `Μη έγκυρος οριοθέτης «${d}» μετά από ${fn}`],
    [/^Invalid delimiter type\s*'([^']+)'$/i, (_m, t) => `Μη έγκυρος τύπος οριοθέτη: «${t}»`],

    // --- Περιβάλλοντα ---
    [/^Unknown environment\s+'([^']+)'$/i, (_m, env) => `Άγνωστο περιβάλλον LaTeX: «${env}»`],
    [/^Invalid environment name(?::\s*'([^']+)')?$/i, (_m, env) => env ? `Μη έγκυρο όνομα περιβάλλοντος: «${env}»` : 'Μη έγκυρο όνομα περιβάλλοντος'],
    [/^No such environment:\s*([^\s]+)$/i, (_m, env) => `Άγνωστο περιβάλλον LaTeX: «${env}»`],
    [/^Environment\s+([^\s]+)\s+undefined\.?$/i, (_m, env) => `Άγνωστο περιβάλλον LaTeX: «${env}»`],
    [/^\\begin\{([^}]+)\}\s+(?:ended with|on input line \d+ ended by)\s+\\end\{([^}]+)\}\.?$/i, (_m, b, e) => `Αναντιστοιχία περιβάλλοντος: \\begin{${b}} έκλεισε με \\end{${e}}`],
    [/^Mismatch(?:ed)?:\s*\\begin\{([^}]+)\}\s+matched by\s+\\end\{([^}]+)\}$/i, (_m, b, e) => `Αναντιστοιχία περιβάλλοντος: \\begin{${b}} έκλεισε με \\end{${e}}`],
    [/^Mismatched\s+\\begin\{([^}]+)\}\s+matched by\s+\\end\{([^}]+)\}$/i, (_m, b, e) => `Αναντιστοιχία περιβάλλοντος: \\begin{${b}} έκλεισε με \\end{${e}}`],
    [/^Mismatched\s+(.+)$/i, (_m, tok) => `Αναντιστοιχία για ${tok}`],
    [/^Missing \\begin\{([^}]+)\}\s+or extra \\end\{([^}]+)\}$/i, (_m, b, e) => `Λείπει \\begin{${b}} ή υπάρχει περιττό \\end{${e}}`],
    [/^Missing \\begin\{document\}\.?$/i, 'Λείπει η έναρξη εγγράφου \\begin{document} (πιθανό σφάλμα στο προοίμιο)'],
    [/^Missing \\begingroup or extra \\endgroup$/i, 'Λείπει \\begingroup ή υπάρχει περιττό \\endgroup'],
    [/^Missing \\end\{([^}]+)\}$/i, (_m, env) => `Λείπει το κλείσιμο \\end{${env}}`],
    [/^Erroneous nesting of equation structures$/i, 'Λανθασμένη ένθετη χρήση δομών εξισώσεων'],
    [/^\{subarray\} can contain only one column$/i, 'Το περιβάλλον {subarray} μπορεί να περιέχει μόνο μία στήλη'],
    [/^\{([^}]+)\} can be used only in display mode\.?$/i, (_m, env) => `Το περιβάλλον {${env}} χρησιμοποιείται μόνο σε λειτουργία display.`],
    [/^(.+?) valid only within array environment$/i, (_m, fn) => `Η εντολή ${fn} επιτρέπεται μόνο μέσα σε περιβάλλον πίνακα (array)`],

    // --- Εκθέτες, δείκτες & προσδοκίες parser ---
    [/^Double exponent: use braces to clarify$/i, 'Διπλός εκθέτης (^). Χρησιμοποιήστε αγκύλες, π.χ. x^{a^b}.'],
    [/^Prime causes double exponent: use braces to clarify$/i, 'Ο τόνος (\') προκαλεί διπλό εκθέτη. Χρησιμοποιήστε αγκύλες, π.χ. {f\'}^2.'],
    [/^Double subscripts?:?\s*use braces to clarify$/i, 'Διπλός δείκτης (_). Χρησιμοποιήστε αγκύλες, π.χ. x_{i_1}.'],
    [/^Double superscript\.?$/i, 'Διπλός εκθέτης (^). Χρησιμοποιήστε αγκύλες, π.χ. x^{a^b}.'],
    [/^Double subscript\.?$/i, 'Διπλός δείκτης (_). Χρησιμοποιήστε αγκύλες, π.χ. x_{i_1}.'],
    [/^Missing superscript or subscript argument\.?$/i, 'Λείπει όρισμα εκθέτη (^) ή δείκτη (_)'],
    [/^Unexpected end of input in a macro argument,\s*expected '([^']+)'$/i, (_m, exp) => `Απρόσμενο τέλος εισόδου μέσα σε όρισμα εντολής — αναμενόταν «${exp}»`],
    [/^Expected 'EOF',\s*got '([^']+)'$/i, (_m, tok) => `Μη αναμενόμενο «${tok}» (πιθανό περιττό κλείσιμο ή σύμβολο)`],
    [/^Expected '([^']+)',\s*got 'EOF'$/i, (_m, exp) => `Αναμενόταν ${formatExpected(exp)} πριν το τέλος της εξίσωσης (ανοιχτό τμήμα που δεν έκλεισε)`],
    [/^Expected '([^']+)',\s*got '([^']+)'$/i, (_m, exp, got) => `Αναμενόταν ${formatExpected(exp)}, αλλά βρέθηκε «${got}»`],
    [/^Expected group after '([^']+)'$/i, (_m, tok) => `Αναμενόταν ομάδα ({...}) ή στοιχείο μετά από «${tok}»`],
    [/^Expected group as argument to '([^']+)'$/i, (_m, cmd) => `Αναμενόταν ομάδα ({...}) ως όρισμα για ${cmd}`],
    [/^Expected group as (.+)$/i, (_m, name) => `Αναμενόταν ομάδα ({...}) (${translateArgRole(name)})`],
    [/^Expected '([^']+)' after (.+)$/i, (_m, exp, after) => `Λείπει «${exp}» μετά από ${after}`],
    [/^Expected & or \\\\ or \\cr or \\end$/i, 'Αναμενόταν «&», «\\\\», «\\cr» ή «\\end»'],
    [/^Expected \\\\ or \\cr or \\end$/i, 'Αναμενόταν «\\\\», «\\cr» ή «\\end»'],
    [/^Expected l or c or r$/i, 'Αναμενόταν στοίχιση στήλης «l», «c» ή «r»'],
    [/^Expected one of "([^"]+)" after @$/i, (_m, chars) => `Αναμενόταν ένα από τα «${chars}» μετά το «@»`],
    [/^Expected a control sequence$/i, 'Αναμενόταν εντολή LaTeX (που αρχίζει με \\)'],
    [/^Expected a macro definition$/i, 'Αναμενόταν ορισμός μακροεντολής'],

    // --- Στοιχίσεις & Πίνακες ---
    [/^Extra alignment tab has been changed to \\cr\.?$/i, 'Πάρα πολλοί χαρακτήρες στοίχισης (&) στη σειρά'],
    [/^Misplaced alignment tab character\s*&\.?$/i, 'Λανθασμένη τοποθέτηση χαρακτήρα στοίχισης (&) εκτός πίνακα/στοίχισης'],
    [/^Extra alignment tab in \\cases text$/i, 'Πάρα πολλοί χαρακτήρες στοίχισης (&) μέσα στο \\cases'],
    [/^Extra alignment tab in text for numcase environment$/i, 'Πάρα πολλοί χαρακτήρες στοίχισης (&) στο περιβάλλον numcases'],
    [/^Too many tab characters:\s*expected (\d+), but got (\d+)$/i, (_m, exp, got) => `Πάρα πολλοί χαρακτήρες στοίχισης (&): έως ${exp}, βρέθηκαν ${got}`],
    [/^Too many tab characters:\s*&$/i, 'Πάρα πολλοί χαρακτήρες στοίχισης (&) στη σειρά'],
    [/^Too many alignment characters:\s*(.+)$/i, (_m, tok) => `Πάρα πολλοί χαρακτήρες στοίχισης: ${tok}`],
    [/^Too many math in a row:\s*expected (\d+), but got (\d+)$/i, (_m, exp, got) => `Πάρα πολλές μαθηματικές εκφράσεις στη σειρά (αναμένονταν ${exp}, βρέθηκαν ${got})`],
    [/^Extra (.+) in row of (.+)$/i, (_m, tok, env) => `Περιττό «${tok}» στη γραμμή του περιβάλλοντος ${env}`],
    [/^Illegal pream-token \(([^)]+)\)$/i, (_m, tok) => `Μη έγκυρος προσδιοριστής στήλης πίνακα («${tok}»)`],
    [/^Unknown column alignment:\s*(.+)$/i, (_m, ca) => `Άγνωστη στοίχιση στήλης: «${ca}»`],
    [/^Column specifier must be exactly one character:\s*(.+)$/i, (_m, tok) => `Ο προσδιοριστής στήλης πρέπει να είναι ακριβώς ένας χαρακτήρας: «${tok}»`],
    [/^Alignment must be one to three copies of l, c, or r$/i, 'Η στοίχιση πρέπει να αποτελείται από l, c ή r'],
    [/^Invalid alignment character:\s*(.+)$/i, (_m, ch) => `Μη έγκυρος χαρακτήρας στοίχισης: «${ch}»`],
    [/^Illegal alignment specified in (.+)$/i, (_m, cmd) => `Μη έγκυρη στοίχιση στην εντολή ${cmd}`],
    [/^Too many column specifiers.*$/i, 'Πάρα πολλοί προσδιοριστές στηλών'],
    [/^(.+?) must be on a row by itself$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται μόνη της σε ξεχωριστή γραμμή`],
    [/^(.+?) must be at the beginning of an alignment entry$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην αρχή κελιού στοίχισης`],
    [/^(.+?) must be at the beginning of an alignment row$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην αρχή γραμμής στοίχισης`],
    [/^(.+?) must be at the beginning of a row$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην αρχή της γραμμής`],
    [/^(.+?) must be at the beginning of an alignment$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην αρχή της στοίχισης`],
    [/^(.+?) must be in the top row.*$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην πρώτη γραμμή`],
    [/^(.+?) must come at the beginning of the line$/i, (_m, cmd) => `Η εντολή ${cmd} πρέπει να βρίσκεται στην αρχή της γραμμής`],
    [/^(.+?) can only be used in alig?nment environments$/i, (_m, cmd) => `Η εντολή ${cmd} επιτρέπεται μόνο σε περιβάλλοντα στοίχισης/πινάκων`],
    [/^(.+?) not allowed in (.+?) environment$/i, (_m, cmd, env) => `Η εντολή ${cmd} δεν επιτρέπεται στο περιβάλλον ${env}`],
    [/^(.+?) only allowed in (.+?) environment$/i, (_m, cmd, env) => `Η εντολή ${cmd} επιτρέπεται μόνο στο περιβάλλον ${env}`],
    [/^(.+?) can only appear within the multline or multlined environments$/i, (_m, cmd) => `Η εντολή ${cmd} επιτρέπεται μόνο στα περιβάλλοντα multline / multlined`],
    [/^The rows within the (.+?) environment must have exactly one column$/i, (_m, env) => `Οι γραμμές στο περιβάλλον ${env} πρέπει να έχουν ακριβώς μία στήλη`],

    // --- Λειτουργία math / text, συναρτήσεις, ορίσματα ---
    [/^Can't use function '([^']+)' in math mode$/i, (_m, fn) => `Η εντολή «${fn}» δεν επιτρέπεται σε μαθηματική λειτουργία.`],
    [/^Can't use function '([^']+)' in text mode$/i, (_m, fn) => `Η εντολή «${fn}» δεν επιτρέπεται σε λειτουργία κειμένου.`],
    [/^Got function '([^']+)' with no arguments(?:\s+as\s+(.+))?$/i, (_m, fn, name) => `Η εντολή «${fn}» χρειάζεται όρισμα${name ? ` (${translateArgRole(name)})` : ''}`],
    [/^Got group of unknown type:\s*'([^']+)'$/i, (_m, t) => `Μη αναγνωρισμένος τύπος ομάδας: «${t}»`],
    [/^Unknown group type as (.+)$/i, (_m, name) => `Μη αναγνωρισμένος τύπος ομάδας (${translateArgRole(name)})`],
    [/^([^{}]+?) can be used only in preamble$/i, (_m, fn) => `Η εντολή «${fn}» χρησιμοποιείται μόνο στο προοίμιο εγγράφου LaTeX.`],
    [/^Limit controls must follow a math operator$/i, 'Οι εντολές ορίων (\\limits / \\nolimits) πρέπει να ακολουθούν μαθηματικό τελεστή'],
    [/^only one infix operator per group$/i, 'Επιτρέπεται μόνο ένας ενθεματικός τελεστής (π.χ. \\over) ανά ομάδα'],
    [/^A primitive argument cannot be optional$/i, 'Ένα βασικό όρισμα δεν μπορεί να είναι προαιρετικό ([...])'],
    [/^The length of delimiters doesn't match the number of args!$/i, 'Το πλήθος των οριοθετών δεν ταιριάζει με τον αριθμό ορισμάτων'],
    [/^Multiple \\tag$/i, 'Πολλαπλή χρήση της εντολής \\tag'],
    [/^\\tag works only in display equations$/i, 'Η εντολή \\tag λειτουργεί μόνο σε εξισώσεις display'],
    [/^(.+?) is allowed only on operators$/i, (_m, cmd) => `Η εντολή ${cmd} επιτρέπεται μόνο σε μαθηματικούς τελεστές`],
    [/^(.+?) can appear only within a root$/i, (_m, cmd) => `Η εντολή ${cmd} επιτρέπεται μόνο μέσα σε ρίζα (\\sqrt)`],
    [/^Unicode text character "([^"]+)" used in math mode$/i, (_m, ch) => `Ο χαρακτήρας κειμένου «${ch}» δεν επιτρέπεται σε math mode. Τυλίξτε με \\text{...}.`],
    [/^Math mode is not properly terminated$/i, 'Η μαθηματική λειτουργία δεν έκλεισε σωστά (λείπει $)'],
    [/^Math not terminated in text box$/i, 'Η μαθηματική λειτουργία μέσα σε κείμενο δεν έκλεισε σωστά (λείπει $)'],
    [/^Missing \$ or math mode syntax error$/i, 'Λείπει «$» ή υπάρχει συντακτικό σφάλμα μαθηματικής λειτουργίας'],
    [/^Display math should end with \$\$\.?$/i, 'Η εξίσωση display πρέπει να κλείνει με $$'],
    [/^Bad math environment delimiter\.?$/i, 'Μη έγκυρος οριοθέτης μαθηματικού περιβάλλοντος'],
    [/^Missing \\endgroup inserted\.?$/i, 'Λείπει κλείσιμο ομάδας ή περιβάλλοντος'],

    // --- Διαστάσεις, χρώματα, αριθμοί, χαρακτήρες ---
    [/^Invalid size:\s*'([^']+)'(?:\s+in\s+(.+))?$/i, (_m, sz, ctx) => `Μη έγκυρο μέγεθος: «${sz}»${ctx ? ` στο ${ctx}` : ''}`],
    [/^Invalid color:\s*'([^']+)'$/i, (_m, col) => `Μη έγκυρο χρώμα: «${col}»`],
    [/^Invalid color value$/i, 'Μη έγκυρη τιμή χρώματος'],
    [/^Color model '([^']+)' not defined$/i, (_m, m) => `Άγνωστο μοντέλο χρώματος: «${m}»`],
    [/^Color values for the (.+?) model require 3 numbers$/i, (_m, m) => `Οι τιμές χρώματος για το μοντέλο ${m} απαιτούν 3 αριθμούς`],
    [/^Color values for the (.+?) model must be between (.+?) and (.+)$/i, (_m, m, a, b) => `Οι τιμές χρώματος για το μοντέλο ${m} πρέπει να είναι μεταξύ ${a} και ${b}`],
    [/^Invalid unit:\s*'([^']+)'(?:\s+in\s+(.+))?$/i, (_m, u, ctx) => `Μη έγκυρη μονάδα μέτρησης: «${u}»${ctx ? ` στο ${ctx}` : ''}`],
    [/^Illegal unit of measure.*$/i, 'Μη έγκυρη μονάδα μέτρησης (π.χ. χρησιμοποιήστε pt, cm, em)'],
    [/^Missing number,\s*treated as zero\.?$/i, 'Μη έγκυρος αριθμός (αναμενόταν αριθμητική τιμή)'],
    [/^Missing dimension or its units for (.+?)(?:\s+column declaration)?$/i, (_m, cmd) => `Λείπει διάσταση ή μονάδα μέτρησης για ${cmd}`],
    [/^Bracket argument to (.+?) must be a dimension$/i, (_m, cmd) => `Το όρισμα σε αγκύλες [ ] για ${cmd} πρέπει να είναι διάσταση (π.χ. 0.5cm)`],
    [/^Width for (.+?) must be a dimension$/i, (_m, cmd) => `Το πλάτος για ${cmd} πρέπει να είναι διάσταση`],
    [/^Missing numeric constant for (.+)$/i, (_m, cmd) => `Λείπει αριθμητική σταθερά για ${cmd}`],
    [/^Invalid (?:decimal )?number\.?$/i, 'Μη έγκυρος αριθμός'],
    [/^Invalid base-(\d+) digit (.+)$/i, (_m, b, d) => `Μη έγκυρο ψηφίο «${d}» για βάση ${b}`],
    [/^Argument to (.+?) must be a number$/i, (_m, cmd) => `Το όρισμα για ${cmd} πρέπει να είναι αριθμός`],
    [/^Argument to (.+?) must [mb]e a positive integer$/i, (_m, cmd) => `Το όρισμα για ${cmd} πρέπει να είναι θετικός ακέραιος`],
    [/^The argument to (.+?) must be an integer$/i, (_m, cmd) => `Το όρισμα για ${cmd} πρέπει να είναι ακέραιος`],
    [/^Argument to (.+?) must a hexadecimal number with 1 to 6 digits$/i, (_m, cmd) => `Το όρισμα για ${cmd} πρέπει να είναι δεκαεξαδικός αριθμός (1–6 ψηφία)`],
    [/^Unexpected character:\s*'([^']*)'$/i, (_m, ch) => `Μη αναμενόμενος χαρακτήρας: «${ch}»`],
    [/^Unsupported character:\s*(.+)$/i, (_m, ch) => `Μη υποστηριζόμενος χαρακτήρας: «${ch}»`],
    [/^Unknown accent\s*'([^']*)'$/i, (_m, acc) => `Άγνωστο διακριτικό: «${acc}»`],
    [/^Accent (.+?) unsupported in (\w+) mode$/i, (_m, acc, mode) => `Το διακριτικό «${acc}» δεν υποστηρίζεται σε λειτουργία ${mode === 'math' ? 'μαθηματικών' : 'κειμένου'}`],
    [/^Unknown type of space "([^"]+)"$/i, (_m, sp) => `Άγνωστος τύπος κενού «${sp}»`],
    [/^Invalid (\w+):\s*'([^']+)'$/i, (_m, _k, tok) => `Μη έγκυρη τιμή: «${tok}»`],
    [/^Invalid option:\s*(.+)$/i, (_m, opt) => `Μη έγκυρη επιλογή: «${opt}»`],

    // --- Μακροεντολές & Ορισμοί ---
    [/^(.+?) is already defined$/i, (_m, cmd) => `Η εντολή ${cmd} είναι ήδη ορισμένη`],
    [/^Command (.+?) already defined$/i, (_m, cmd) => `Η εντολή ${cmd} είναι ήδη ορισμένη`],
    [/^Command (.+?) already defined\.?$/i, (_m, cmd) => `Η εντολή ${cmd} είναι ήδη ορισμένη`],
    [/^The control sequence (.+?) can't be redefined$/i, (_m, cmd) => `Η εντολή ${cmd} είναι προστατευμένη και δεν μπορεί να επαναοριστεί`],
    [/^Illegal control sequence name for (.+)$/i, (_m, cmd) => `Μη έγκυρο όνομα εντολής για ${cmd}`],
    [/^Illegal number of parameters specified in (.+)$/i, (_m, cmd) => `Μη έγκυρος αριθμός παραμέτρων για ${cmd}`],
    [/^Parameters for (.+?) must be numbered sequentially$/i, (_m, cmd) => `Οι παράμετροι της εντολής ${cmd} πρέπει να αριθμούνται διαδοχικά (#1, #2, ...)`],
    [/^You can't use 'macro parameter character #' in math mode$/i, 'Ο χαρακτήρας παραμέτρου «#» δεν επιτρέπεται σε μαθηματική λειτουργία'],
    [/^Illegal macro parameter reference$/i, 'Μη έγκυρη αναφορά παραμέτρου μακροεντολής (#)'],
    [/^Use of (.+?) doesn'?t match its definition$/i, (_m, cmd) => `Η χρήση της εντολής ${cmd} δεν συμφωνεί με τον ορισμό της`],
    [/^Use of (.+?) does not match its definition$/i, (_m, cmd) => `Η χρήση της εντολής ${cmd} δεν συμφωνεί με τον ορισμό της`],
    [/^Use of the macro doesn't match its definition$/i, 'Η χρήση της μακροεντολής δεν συμφωνεί με τον ορισμό της'],
    [/^Incomplete placeholder at end of macro body$/i, 'Ημιτελής παράμετρος (#) στο τέλος της μακροεντολής'],
    [/^Ambiguous use of (.+)$/i, (_m, cmd) => `Ασαφής χρήση της εντολής ${cmd}`],
    [/^Missing box for (.+)$/i, (_m, cmd) => `Λείπει πλαίσιο/ομάδα ({...}) για ${cmd}`],
    [/^(.+?) must be followed by a control sequence$/i, (_m, cmd) => `Μετά από ${cmd} πρέπει να ακολουθεί εντολή LaTeX`],
    [/^Could not find closing '\]' for argument to (.+)$/i, (_m, cmd) => `Δεν βρέθηκε κλείσιμο «]» για το προαιρετικό όρισμα του ${cmd}`],
    [/^Could not find (.+?) for (.+)$/i, (_m, tok, cmd) => `Δεν βρέθηκε ${tok} για ${cmd}`],
    [/^Missing replacement string for definition of (.+)$/i, (_m, cmd) => `Λείπει το σώμα ορισμού για ${cmd}`],
    [/^Runaway argument for (.+?)\??$/i, (_m, cmd) => `Ανοιχτό όρισμα χωρίς κλείσιμο για ${cmd}`],
    [/^\\newcommand's first argument must be a macro name$/i, 'Το πρώτο όρισμα της \\newcommand πρέπει να είναι όνομα εντολής'],
    [/^\\newcommand\{([^}]+)\} attempting to redefine .+$/i, (_m, name) => `Η εντολή ${name} υπάρχει ήδη — χρησιμοποιήστε \\renewcommand`],
    [/^\\renewcommand\{([^}]+)\} when command .+ does not yet exist.+$/i, (_m, name) => `Η εντολή ${name} δεν υπάρχει — χρησιμοποιήστε \\newcommand`],
    [/^Invalid number of arguments:\s*(.+)$/i, (_m, n) => `Μη έγκυρος αριθμός ορισμάτων: ${n}`],
    [/^Invalid argument number "([^"]+)"$/i, (_m, n) => `Μη έγκυρος αριθμός ορίσματος «${n}»`],
    [/^Argument number "([^"]+)" out of order$/i, (_m, n) => `Ο αριθμός ορίσματος «${n}» είναι εκτός σειράς`],
    [/^Invalid token after macro prefix$/i, 'Μη έγκυρο στοιχείο μετά το πρόθεμα μακροεντολής'],
    [/^Too many expansions:.*$/i, 'Υπερβολικές αναπτύξεις μακροεντολών (πιθανός άπειρος βρόχος)'],
    [/^MathJax (?:internal buffer size|maximum (?:macro )?substitution count) exceeded.*$/i, 'Υπέρβαση ορίου αναπτύξεων μακροεντολών (πιθανός άπειρος βρόχος)'],
    [/^Maximum template substitutions exceeded.*$/i, 'Υπέρβαση ορίου επαναλήψεων προτύπου (ελέγξτε τα \\\\)'],

    // --- Λοιπά MathJax / KaTeX / pdfLaTeX ---
    [/^Bad math style for (.+)$/i, (_m, cmd) => `Μη έγκυρο στυλ μαθηματικών για ${cmd}`],
    [/^Unsupported use of (.+)$/i, (_m, cmd) => `Μη υποστηριζόμενη χρήση της εντολής ${cmd}`],
    [/^Multiple use of (.+)$/i, (_m, cmd) => `Πολλαπλή χρήση της εντολής ${cmd}`],
    [/^Multiple (.+)$/i, (_m, cmd) => `Πολλαπλή χρήση της εντολής ${cmd}`],
    [/^Label '([^']+)' multiply defined$/i, (_m, lbl) => `Η ετικέτα «${lbl}» έχει οριστεί πολλές φορές`],
    [/^No function handler for (.+)$/i, (_m, fn) => `Δεν υπάρχει χειριστής για τη συνάρτηση ${fn}`],
    [/^Missing a (.+?) character to complete a CD arrow\.?$/i, (_m, ch) => `Λείπει ο χαρακτήρας «${ch}» για την ολοκλήρωση του βέλους CD`],
    [/^\\verb ended by end of line instead of matching delimiter$/i, 'Η εντολή \\verb τελείωσε πρόωρα στο τέλος γραμμής χωρίς οριοθέτη κλεισίματος'],
    [/^\\char` missing argument$/i, 'Λείπει όρισμα για την εντολή \\char'],
    [/^\\@char has non-numeric argument (.+)$/i, (_m, n) => `Η εντολή \\@char έλαβε μη αριθμητικό όρισμα: ${n}`],
    [/^\\@char with invalid code point (.+)$/i, (_m, n) => `Μη έγκυρος κωδικός χαρακτήρα στην \\@char: ${n}`],
    [/^Proof tree badly specified\.?$/i, 'Λανθασμένη σύνταξη δέντρου απόδειξης'],
    [/^Proof commands only allowed in prooftree environment\.?$/i, 'Οι εντολές απόδειξης επιτρέπονται μόνο στο περιβάλλον prooftree'],
    [/^Missing (.+?) in (.+?)\.?$/i, (_m, tok, env) => `Λείπει ${tok} στο περιβάλλον ${env}`],
    [/^Paragraph ended before (.+?) was complete\.?$/i, (_m, cmd) => `Ανοιχτό όρισμα χωρίς κλείσιμο για ${cmd}`],
    [/^File ended while scanning (?:use|definition) of (.+?)\.?$/i, (_m, cmd) => `Το αρχείο τελείωσε με ανοιχτό όρισμα για ${cmd.trim()}`],
    [/^Forbidden control sequence found while scanning use of (.+?)\.?$/i, (_m, cmd) => `Απαγορευμένη εντολή μέσα σε όρισμα της ${cmd.trim()} (πιθανόν λείπει «}»)`],
    [/^Argument of (.+?) has an extra \}\.?$/i, (_m, cmd) => `Περιττό κλείσιμο αγκίστρου «}» στο όρισμα του ${cmd}`],
    [/^File `?'?([^'`\s]+)'?`? not found\.?$/i, (_m, file) => `Δεν βρέθηκε το αρχείο/πακέτο «${file}»`],
    [/^Emergency stop\.?$/i, 'Αναγκαστική διακοπή μεταγλώττισης TeX λόγω σφάλματος σύνταξης'],
    [/^Something's wrong--perhaps a missing \\item\.?$/i, 'Σφάλμα λίστας/περιβάλλοντος — πιθανόν λείπει \\item'],
    [/^Lonely \\item--perhaps a missing list environment\.?$/i, 'Η εντολή \\item χρησιμοποιήθηκε εκτός περιβάλλοντος λίστας'],
    [/^BusyTeX runner timeout$/i, 'Χρονικό όριο εκτέλεσης BusyTeX'],
    [/^BusyTeX runner unavailable$/i, 'Ο μεταγλωττιστής BusyTeX δεν είναι διαθέσιμος'],
    [/^BusyTeX compile failed$/i, 'Αποτυχία μεταγλώττισης BusyTeX'],
    [/^BusyTeX engine switched$/i, 'Αλλαγή μηχανής απόδοσης BusyTeX'],
  ];

  for (const [re, rep] of rules) {
    if (re.test(msg)) {
      return `Σφάλμα σύνταξης LaTeX: ${msg.replace(re, rep)}${locSuffix}`;
    }
  }

  msg = msg
    .replace(/\bat position\s+(\d+)/gi, 'στη θέση $1')
    .replace(/\bat end of input/gi, 'στο τέλος της εισόδου')
    .replace(/\bUnexpected end of input in a macro argument\b/gi, 'Απρόσμενο τέλος εισόδου σε όρισμα εντολής')
    .replace(/\bExpected group after\b/gi, 'Αναμενόταν ομάδα μετά από')
    .replace(/\bExpected group as argument to\b/gi, 'Αναμενόταν ομάδα ({...}) ως όρισμα για')
    .replace(/\bExpected\b/gi, 'Αναμενόταν')
    .replace(/\bgot\b/gi, 'βρέθηκε')
    .replace(/\bMissing\b/gi, 'Λείπει')
    .replace(/\bExtra\b/gi, 'Περιττό')
    .replace(/\bUnknown\b/gi, 'Άγνωστο')
    .replace(/\bUndefined\b/gi, 'Αόριστο')
    .replace(/\bInvalid\b/gi, 'Μη έγκυρο')
    .replace(/\bIllegal\b/gi, 'Μη έγκυρο')
    .replace(/\bUnexpected\b/gi, 'Μη αναμενόμενο')
    .replace(/\bUnsupported\b/gi, 'Μη υποστηριζόμενο')
    .replace(/\benvironment\b/gi, 'περιβάλλον')
    .replace(/\bargument\b/gi, 'όρισμα')
    .replace(/\bcontrol sequence\b/gi, 'εντολή LaTeX')
    .replace(/'EOF'/g, '«τέλος εξίσωσης»');

  return `Σφάλμα σύνταξης LaTeX: ${msg}${locSuffix}`;
}

export function translateAppErrorToGreek(err, fallback = 'Προέκυψε απρόσμενο σφάλμα.') {
  if (err && typeof err === 'object' && typeof err.greekMessage === 'string' && err.greekMessage.trim()) {
    return err.greekMessage;
  }
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (!raw.trim()) return fallback;
  if (/[\u0370-\u03FF\u1F00-\u1FFF]/.test(raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower.includes('parseerror') || lower.includes('katex') || lower.includes('mathjax') || lower.includes('undefined control sequence') || lower.includes('busytex')) return translateLatexErrorToGreek(raw);
  if (lower.includes('jspdf') || lower.includes('pdf')) return 'Αποτυχία δημιουργίας αρχείου PDF.';
  if (lower.includes('canvas') || lower.includes('toblob') || lower.includes('html2canvas')) return 'Αποτυχία δημιουργίας εικόνας PNG.';
  if (lower.includes('clipboard')) return 'Δεν ήταν δυνατή η πρόσβαση στο πρόχειρο.';
  return `${fallback} (${raw})`;
}

const TWO_ARG_COMMANDS = new Set([
  '\\frac', '\\dfrac', '\\tfrac', '\\cfrac', '\\binom', '\\dbinom', '\\tbinom',
  '\\overset', '\\underset', '\\stackrel', '\\textcolor', '\\colorbox', '\\class',
  '\\htmlClass', '\\rule',
]);

const THREE_ARG_COMMANDS = new Set(['\\fcolorbox']);

const OPTIONAL_BRACKET_COMMANDS = new Set([
  '\\sqrt', '\\xrightarrow', '\\xleftarrow', '\\xRightarrow', '\\xLeftarrow',
  '\\xleftrightarrow', '\\xLeftrightarrow',
]);

const ALIGNMENT_ENVS = new Set([
  'array', 'matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix', 'smallmatrix',
  'aligned', 'alignedat', 'align', 'align*', 'alignat', 'alignat*',
  'gather', 'gather*', 'gathered', 'split', 'cases', 'dcases', 'rcases',
  'subarray', 'eqnarray', 'eqnarray*', 'tabular',
]);

function skipCommentsAndSpaces(src, i) {
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      i = nl === -1 ? n : nl + 1;
      continue;
    }
    break;
  }
  return i;
}

function readTexCommand(src, start) {
  const n = src.length;
  if (start >= n || src[start] !== '\\') return { cmd: '', end: start };
  if (start + 1 >= n) return { cmd: '\\', end: n };
  if (/[A-Za-z@]/.test(src[start + 1])) {
    let j = start + 2;
    while (j < n && /[A-Za-z@]/.test(src[j])) j++;
    return { cmd: src.slice(start, j), end: j };
  }
  return { cmd: src.slice(start, start + 2), end: start + 2 };
}

function findMatchingGroupEnd(src, openIdx) {
  const n = src.length;
  if (openIdx >= n || src[openIdx] !== '{') return -1;
  let depth = 0;
  for (let i = openIdx; i < n; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) return -1;
      i = nl;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

function consumeSingleTexArg(src, pos) {
  const i = skipCommentsAndSpaces(src, pos);
  if (i >= src.length) return { ok: false, end: i };
  const ch = src[i];
  if (ch === '}' || ch === '&' || ch === '^' || ch === '_') return { ok: false, end: i };
  if (ch === '\\') {
    const { cmd, end } = readTexCommand(src, i);
    if (cmd === '\\\\' || cmd === '\\cr' || cmd === '\\end' || cmd === '\\right') {
      return { ok: false, end: i };
    }
    return { ok: true, end };
  }
  if (ch === '{') {
    const closeEnd = findMatchingGroupEnd(src, i);
    if (closeEnd === -1) return { ok: false, end: src.length };
    return { ok: true, end: closeEnd };
  }
  return { ok: true, end: i + 1 };
}

function findCommandOccurrences(src, cmdName) {
  const hits = [];
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '\\') {
      const { cmd, end } = readTexCommand(src, i);
      if (cmd === cmdName) hits.push({ start: i, end });
      i = Math.max(i, end - 1);
    }
  }
  return hits;
}

function findMissingArgumentCommandOffset(src, cmdName) {
  const hits = findCommandOccurrences(src, cmdName);
  if (!hits.length) return null;

  const argCount = THREE_ARG_COMMANDS.has(cmdName) ? 3 : (TWO_ARG_COMMANDS.has(cmdName) ? 2 : 1);
  const allowOpt = OPTIONAL_BRACKET_COMMANDS.has(cmdName);

  for (const hit of hits) {
    let cur = hit.end;
    if (allowOpt) {
      const afterWs = skipCommentsAndSpaces(src, cur);
      if (src[afterWs] === '[') {
        const closeBracket = src.indexOf(']', afterWs + 1);
        if (closeBracket === -1) return hit.start;
        cur = closeBracket + 1;
      }
    }
    let missing = false;
    for (let a = 0; a < argCount; a++) {
      const res = consumeSingleTexArg(src, cur);
      if (!res.ok) {
        missing = true;
        break;
      }
      cur = res.end;
    }
    if (missing) return hit.start;
  }

  return hits[hits.length - 1].start;
}

function findBraceMismatchOffset(src, targetKind) {
  const stack = [];
  let firstExtraClose = -1;
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '{') {
      stack.push(i);
    } else if (ch === '}') {
      if (stack.length > 0) stack.pop();
      else if (firstExtraClose === -1) firstExtraClose = i;
    }
  }
  if (targetKind === 'close') return firstExtraClose !== -1 ? firstExtraClose : null;
  if (targetKind === 'open') return stack.length > 0 ? stack[stack.length - 1] : null;
  return null;
}

function findLeftRightMismatchOffset(src, targetKind) {
  const stack = [];
  let firstExtraRight = -1;
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '\\') {
      const { cmd, end } = readTexCommand(src, i);
      if (cmd === '\\left') stack.push(i);
      else if (cmd === '\\right') {
        if (stack.length > 0) stack.pop();
        else if (firstExtraRight === -1) firstExtraRight = i;
      }
      i = Math.max(i, end - 1);
    }
  }
  if (targetKind === 'left') return stack.length > 0 ? stack[stack.length - 1] : null;
  if (targetKind === 'right') return firstExtraRight !== -1 ? firstExtraRight : null;
  return null;
}

function findEnvMismatchOffset(src, kind, envName = '') {
  const stack = [];
  const extraEnds = [];
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '\\') {
      const { cmd, end } = readTexCommand(src, i);
      if ((cmd === '\\begin' || cmd === '\\end') && src[end] === '{') {
        const closeIdx = src.indexOf('}', end + 1);
        if (closeIdx !== -1) {
          const name = src.slice(end + 1, closeIdx).trim();
          if (cmd === '\\begin') {
            stack.push({ name, index: i });
          } else {
            const matchIdx = stack.findLastIndex(item => item.name === name);
            if (matchIdx !== -1) stack.splice(matchIdx, 1);
            else extraEnds.push({ name, index: i });
          }
          i = closeIdx;
          continue;
        }
      }
      i = Math.max(i, end - 1);
    }
  }
  if (kind === 'missingEnd') {
    if (envName) {
      const hit = stack.findLast(item => item.name === envName);
      if (hit) return hit.index;
    }
    return stack.length > 0 ? stack[stack.length - 1].index : null;
  }
  if (kind === 'extraEnd') {
    if (envName) {
      const hit = extraEnds.find(item => item.name === envName);
      if (hit) return hit.index;
    }
    return extraEnds.length > 0 ? extraEnds[0].index : null;
  }
  return null;
}

function findDoubleScriptOffset(src, targetScript) {
  const n = src.length;
  const stack = [{ hasSup: false, hasSub: false, expectArg: false }];
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') continue;
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    const top = stack[stack.length - 1];

    if (ch === '{') {
      const wasArg = top.expectArg;
      top.expectArg = false;
      if (!wasArg) {
        top.hasSup = false;
        top.hasSub = false;
      }
      stack.push({ hasSup: false, hasSub: false, expectArg: false });
      continue;
    }
    if (ch === '}') {
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (ch === '^' || ch === '_') {
      if (ch === targetScript && ((ch === '^' && top.hasSup) || (ch === '_' && top.hasSub))) {
        return i;
      }
      if (ch === '^') top.hasSup = true;
      else top.hasSub = true;
      top.expectArg = true;
      continue;
    }
    if (ch === "'") {
      if (targetScript === '^' && top.hasSup && !top.expectArg) {
        return i;
      }
      top.hasSup = true;
      top.expectArg = false;
      continue;
    }
    if (ch === '\\') {
      const { cmd, end } = readTexCommand(src, i);
      if (top.expectArg) {
        top.expectArg = false;
      } else if (cmd !== '\\limits' && cmd !== '\\nolimits' && cmd !== '\\displaylimits') {
        top.hasSup = false;
        top.hasSub = false;
      }
      i = Math.max(i, end - 1);
      continue;
    }
    if (top.expectArg) {
      top.expectArg = false;
    } else {
      top.hasSup = false;
      top.hasSub = false;
    }
  }
  return null;
}

function findMissingSubSupBraceOffset(src, targetScript) {
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === targetScript) {
      const nextIdx = skipCommentsAndSpaces(src, i + 1);
      if (
        nextIdx >= n ||
        src[nextIdx] === '}' ||
        src[nextIdx] === '&' ||
        src[nextIdx] === '^' ||
        src[nextIdx] === '_' ||
        src.startsWith('\\\\', nextIdx) ||
        src.startsWith('\\end{', nextIdx) ||
        src.startsWith('\\right', nextIdx)
      ) {
        return i;
      }
    }
  }
  return null;
}

function findExtraAlignmentTabOffset(src) {
  const envStack = [];
  let firstAmpInside = -1;
  const n = src.length;
  for (let i = 0; i < n; i++) {
    const ch = src[i];
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) break;
      i = nl;
      continue;
    }
    if (ch === '\\') {
      const { cmd, end } = readTexCommand(src, i);
      if ((cmd === '\\begin' || cmd === '\\end') && src[end] === '{') {
        const closeIdx = src.indexOf('}', end + 1);
        if (closeIdx !== -1) {
          const name = src.slice(end + 1, closeIdx).trim();
          if (cmd === '\\begin') envStack.push(name);
          else {
            const idx = envStack.lastIndexOf(name);
            if (idx !== -1) envStack.splice(idx, 1);
          }
          i = closeIdx;
          continue;
        }
      }
      i = Math.max(i, end - 1);
      continue;
    }
    if (ch === '&') {
      const inAlign = envStack.some(name => ALIGNMENT_ENVS.has(name));
      if (!inAlign) return i;
      if (firstAmpInside === -1) firstAmpInside = i;
    }
  }
  return firstAmpInside !== -1 ? firstAmpInside : null;
}

function findTokenIndexInSrc(src, tok) {
  if (!src || !tok) return -1;
  if (tok.startsWith('\\')) {
    const hits = findCommandOccurrences(src, tok);
    if (hits.length > 0) return hits[0].start;
  }
  return src.indexOf(tok);
}

/**
 * Resolves a zero-based character offset inside `sourceStr` for a LaTeX syntax error
 * using explicit error metadata, structural scanning, or token heuristics.
 * Returns `null` when no position can be determined (rather than guessing `0`).
 *
 * @param {unknown} err
 * @param {string | null} [sourceStr=null]
 * @returns {number | null}
 */
export function locateLatexErrorOffset(err, sourceStr = null) {
  if (err == null) return null;
  const raw = (typeof err === 'object' && typeof err.rawMessage === 'string' && err.rawMessage)
    ? err.rawMessage
    : (err instanceof Error ? err.message : String(err));
  const msg = raw.trim();
  const id = typeof err === 'object' && typeof err.id === 'string' ? err.id : '';
  if (!msg && !id) return null;

  const posMatch = msg.match(/\b(?:at position|στη θέση)\s+(\d+)/i);
  if (posMatch) return parseInt(posMatch[1], 10);

  const src = typeof sourceStr === 'string' ? sourceStr : '';
  if (
    id === 'MissingCloseBrace' ||
    id === 'ExtraOpenMissingClose' ||
    /\b(?:at end of input|στο τέλος της εισόδου)\b/i.test(msg) ||
    /Missing close brace|Missing \} inserted|Extra open brace or missing close brace|Λείπει κλείσιμο αγκίστρου/i.test(msg)
  ) {
    return src.length;
  }

  if (/Display math should end with \$\$/i.test(msg)) {
    const dblIdx = src.indexOf('$$');
    return dblIdx !== -1 ? dblIdx : src.length;
  }

  if (!src) return null;

  const mismatch =
    msg.match(/Mismatched\s+\\begin\{([^}]+)\}\s+matched by\s+(\\end\{([^}]+)\})/i) ||
    msg.match(/\\begin\{([^}]+)\}\s+(?:ended with|on input line \d+ ended by|έκλεισε με)\s+(\\end\{([^}]+)\})/i);
  if (mismatch) {
    const beginEnv = mismatch[1];
    const endTag = mismatch[2];
    const endEnv = mismatch[3];
    if (endEnv === 'document') {
      const openPos = findEnvMismatchOffset(src, 'missingEnd', beginEnv);
      if (openPos !== null) return openPos;
      return src.length;
    }
    const exactPos = findEnvMismatchOffset(src, 'extraEnd', endEnv);
    if (exactPos !== null) return exactPos;
    const idx = src.indexOf(endTag);
    if (idx !== -1) return idx;
  }

  const undef =
    msg.match(/Undefined control sequence:?\s*(\\[A-Za-z@]+|\\.)/i) ||
    msg.match(/Άγνωστη εντολή LaTeX:\s*(\\[A-Za-z@]+|\\.)/);
  if (undef) {
    const idx = findTokenIndexInSrc(src, undef[1]);
    if (idx !== -1) return idx;
  }

  const noEnv =
    msg.match(/(?:No such environment:|Unknown environment)\s*'?([^'\s]+)'?/i) ||
    msg.match(/Environment\s+([^\s]+)\s+undefined/i) ||
    msg.match(/Άγνωστο περιβάλλον LaTeX:\s*«([^»]+)»/);
  if (noEnv) {
    const idx = src.indexOf(`\\begin{${noEnv[1]}}`);
    if (idx !== -1) return idx;
  }

  const missingEnd =
    msg.match(/Missing \\end\{([^}]+)\}/i) ||
    msg.match(/Λείπει το κλείσιμο \\end\{([^}]+)\}/);
  if (missingEnd || id === 'EnvMissingEnd') {
    const pos = findEnvMismatchOffset(src, 'missingEnd', missingEnd?.[1] || '');
    if (pos !== null) return pos;
  }

  const missingBegin =
    msg.match(/Missing \\begin\{([^}]+)\}\s+or extra \\end\{([^}]+)\}/i) ||
    msg.match(/Λείπει \\begin\{([^}]+)\} ή υπάρχει περιττό \\end\{([^}]+)\}/);
  if (missingBegin) {
    const pos = findEnvMismatchOffset(src, 'extraEnd', missingBegin[2]);
    if (pos !== null) return pos;
  }

  if (
    id === 'ExtraCloseMissingOpen' ||
    /Extra close brace|Too many \}'s|Extra \}|Extra \}, or forgotten \$|has an extra \}|Περιττό κλείσιμο αγκίστρου/i.test(msg)
  ) {
    const pos = findBraceMismatchOffset(src, 'close');
    if (pos !== null) return pos;
  }

  if (
    id === 'ExtraLeftMissingRight' ||
    /Extra \\left or missing \\right|Missing \\right|Λείπει το αντίστοιχο \\right/i.test(msg)
  ) {
    const pos = findLeftRightMismatchOffset(src, 'left');
    if (pos !== null) return pos;
  }

  if (/Missing \\left or extra \\right|Extra \\right|Περιττό \\right/i.test(msg)) {
    const pos = findLeftRightMismatchOffset(src, 'right');
    if (pos !== null) return pos;
  }

  if (
    id === 'DoubleExponent' ||
    id === 'PrimeCausesDoubleExponent' ||
    /Double exponent|Double superscript|Prime causes double exponent|Διπλός εκθέτης|διπλό εκθέτη/i.test(msg)
  ) {
    const pos = findDoubleScriptOffset(src, '^');
    if (pos !== null) return pos;
  }

  if (id === 'DoubleSubscripts' || /Double subscripts?|Διπλός δείκτης/i.test(msg)) {
    const pos = findDoubleScriptOffset(src, '_');
    if (pos !== null) return pos;
  }

  const missingSubSup = msg.match(/Missing open brace for (subscript|superscript)/i);
  if (missingSubSup || /Αναμενόταν «\{» μετά από (δείκτη|εκθέτη)/.test(msg)) {
    const kind = (missingSubSup?.[1]?.toLowerCase() === 'subscript' || /δείκτη/.test(msg)) ? '_' : '^';
    const pos = findMissingSubSupBraceOffset(src, kind);
    if (pos !== null) return pos;
  }

  if (
    id === 'MissingScript' ||
    /Missing superscript or subscript argument|Missing \{ inserted|Λείπει όρισμα εκθέτη \(?\^\)? ή δείκτη \(?_\)|Λείπει άνοιγμα αγκίστρου/i.test(msg)
  ) {
    const pos = findMissingSubSupBraceOffset(src, '^') ?? findMissingSubSupBraceOffset(src, '_');
    if (pos !== null) return pos;
  }

  const paraEnded =
    msg.match(/Paragraph ended before (\\[A-Za-z@]+|\\.)\s+was complete/i) ||
    msg.match(/File ended while scanning (?:use|definition) of (\\[A-Za-z@]+|\\.)/i) ||
    msg.match(/Forbidden control sequence found while scanning use of (\\[A-Za-z@]+|\\.)/i);
  if (paraEnded) {
    const pos = findMissingArgumentCommandOffset(src, paraEnded[1]) ?? findBraceMismatchOffset(src, 'open');
    if (pos !== null) return pos;
    return src.length;
  }

  const missingArg =
    msg.match(/Missing argument for (\\[A-Za-z@]+|\\.)/i) ||
    msg.match(/Λείπει όρισμα για την εντολή (\\[A-Za-z@]+|\\.)/) ||
    msg.match(/Got function '(\\[A-Za-z@]+|\\.)' with no arguments/i) ||
    msg.match(/Expected group as argument to '(\\[A-Za-z@]+|\\.)'/i) ||
    msg.match(/Αναμενόταν ομάδα \(\{\.\.\.\}\) ως όρισμα για (\\[A-Za-z@]+|\\.)/);
  if (missingArg) {
    const pos = findMissingArgumentCommandOffset(src, missingArg[1]);
    if (pos !== null) return pos;
  }

  const expGroupAfter =
    msg.match(/Expected group after '([^']+)'/i) ||
    msg.match(/Αναμενόταν ομάδα \(\{\.\.\.\}\) ή στοιχείο μετά από «([^»]+)»/);
  if (expGroupAfter) {
    const tok = expGroupAfter[1];
    if (tok === '^' || tok === '_') {
      const pos = findMissingSubSupBraceOffset(src, tok);
      if (pos !== null) return pos;
    }
    const idx = findTokenIndexInSrc(src, tok);
    if (idx !== -1) return idx;
  }

  if (
    id === 'ExtraAlignmentTab' ||
    /Extra alignment tab|Misplaced alignment tab|Too many tab characters|Too many alignment characters|χαρακτήρες στοίχισης/i.test(msg)
  ) {
    const pos = findExtraAlignmentTabOffset(src);
    if (pos !== null) return pos;
  }

  if (
    id === 'MisplacedLimits' ||
    /is allowed only on operators|επιτρέπεται μόνο σε μαθηματικούς τελεστές/i.test(msg)
  ) {
    const limMatch =
      msg.match(/^(\\[A-Za-z@]+)\s+is allowed only on operators/i) ||
      msg.match(/Η εντολή\s+(\\[A-Za-z@]+)\s+επιτρέπεται μόνο σε μαθηματικούς τελεστές/);
    const tok = limMatch?.[1] || '\\limits';
    const idx = findTokenIndexInSrc(src, tok);
    if (idx !== -1) return idx;
  }

  if (
    id === 'ExtraMiddle' ||
    /Extra \\middle|\\middle without preceding \\left|Περιττή εντολή \\middle|Η εντολή \\middle χρησιμοποιήθηκε χωρίς προηγούμενο \\left/i.test(msg)
  ) {
    const idx = findTokenIndexInSrc(src, '\\middle');
    if (idx !== -1) return idx;
  }

  const cmdArgMatch =
    msg.match(/(?:Missing dimension or its units|Bracket argument|Width|Missing numeric constant|Argument|The argument|Illegal control sequence name|Illegal number of parameters specified|Parameters|Missing replacement string for definition|Runaway argument|Missing box|Could not find [^\s]+|Bad math style|Unsupported use of|Multiple use of|No function handler)\s+(?:for|to|in)\s+(\\[A-Za-z@]+|\\.)/i) ||
    msg.match(/(?:Λείπει διάσταση ή μονάδα μέτρησης|Το όρισμα[^]*?|Το πλάτος|Λείπει αριθμητική σταθερά|Μη έγκυρο όνομα εντολής|Μη έγκυρος αριθμός παραμέτρων|Λείπει το σώμα ορισμού|Ανοιχτό όρισμα χωρίς κλείσιμο|Λείπει πλαίσιο\/ομάδα[^]*?|Μη έγκυρο στυλ μαθηματικών|Μη υποστηριζόμενη χρήση της εντολής|Πολλαπλή χρήση της εντολής|Δεν υπάρχει χειριστής για τη συνάρτηση)\s+(?:για|του|της)?\s*(\\[A-Za-z@]+|\\.)/);
  if (cmdArgMatch && cmdArgMatch[1]) {
    const idx = findTokenIndexInSrc(src, cmdArgMatch[1]);
    if (idx !== -1) return idx;
  }

  const preamMatch =
    msg.match(/Illegal pream-token \(([^)]+)\)/i) ||
    msg.match(/Μη έγκυρος προσδιοριστής στήλης πίνακα \(«([^»]+)»\)/);
  if ((preamMatch || id === 'BadPreamToken') && src) {
    const arrMatch = src.match(/\\begin\s*\{\s*(?:array|tabular\*?|tabularx)\s*\}\s*\{/);
    if (arrMatch && typeof arrMatch.index === 'number') {
      let braceStart = arrMatch.index + arrMatch[0].length - 1;
      if (/tabularx/.test(arrMatch[0])) {
        const widthEnd = findMatchingGroupEnd(src, braceStart);
        if (widthEnd !== -1) {
          const nextBrace = skipCommentsAndSpaces(src, widthEnd);
          if (src[nextBrace] === '{') braceStart = nextBrace;
        }
      }
      if (preamMatch?.[1]) {
        const innerClose = src.indexOf('}', braceStart + 1);
        const searchEnd = innerClose !== -1 ? innerClose : src.length;
        const tokIdx = src.indexOf(preamMatch[1], braceStart + 1);
        if (tokIdx !== -1 && tokIdx < searchEnd) return tokIdx;
      }
      return braceStart;
    }
  }

  if (/Missing \$|math mode syntax error|μαθηματική λειτουργία δεν έκλεισε|Λείπει «\$»/i.test(msg)) {
    for (let i = 0; i < src.length; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === '$') return i;
    }
    const textCmdRe = /\\(?:text|mbox|textrm|textbf|textit|textsf|texttt)\s*\{/g;
    let tm;
    while ((tm = textCmdRe.exec(src)) !== null) {
      const openIdx = src.indexOf('{', tm.index);
      const endIdx = findMatchingGroupEnd(src, openIdx);
      const bodyEnd = endIdx !== -1 ? endIdx - 1 : src.length;
      const body = src.slice(openIdx + 1, bodyEnd);
      for (let k = 0; k < body.length; k++) {
        if (body[k] === '\\') { k++; continue; }
        if (body[k] === '$') {
          const innerClose = body.indexOf('$', k + 1);
          if (innerClose === -1) return openIdx + 1 + k;
          k = innerClose;
          continue;
        }
        if (body[k] === '_' || body[k] === '^') return openIdx + 1 + k;
      }
    }
  }

  if (/macro parameter character #|παραμέτρου «#»/i.test(msg)) {
    for (let i = 0; i < src.length; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === '#') return i;
    }
  }

  if (/Illegal unit of measure|Missing number,\s*treated as zero|Μη έγκυρη μονάδα μέτρησης|Μη έγκυρος αριθμός/i.test(msg)) {
    const dimCmdRe = /\\(?:hspace|vspace|rule|raisebox|scalebox|resizebox|rotatebox|kern|mkern|mskip)\*?\s*\{/g;
    let dm;
    while ((dm = dimCmdRe.exec(src)) !== null) {
      const openIdx = src.indexOf('{', dm.index);
      const closeIdx = findMatchingGroupEnd(src, openIdx);
      const inner = src.slice(openIdx + 1, closeIdx !== -1 ? closeIdx - 1 : src.length).trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|pc|in|bp|cm|mm|dd|cc|sp|ex|em|mu|px)?$/.test(inner)) {
        return openIdx + 1;
      }
    }
    const optDimMatch = src.match(/\\\\\s*\[([^\]\n]*)\]/);
    if (optDimMatch && typeof optDimMatch.index === 'number') {
      const inner = optDimMatch[1].trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|pc|in|bp|cm|mm|dd|cc|sp|ex|em|mu|px)$/.test(inner)) {
        return optDimMatch.index + optDimMatch[0].indexOf('[') + 1;
      }
    }
  }

  const quotedTok =
    msg.match(/Can't use function '([^']+)'/i) ||
    msg.match(/Η εντολή «([^»]+)» δεν επιτρέπεται/) ||
    msg.match(/Illegal delimiter:\s*'([^']+)'/i) ||
    msg.match(/Invalid delimiter\s*'([^']+)'/i) ||
    msg.match(/Unexpected character:\s*'([^']+)'/i) ||
    msg.match(/Unicode text character "([^"]+)"/i) ||
    msg.match(/Unknown accent\s*'([^']+)'/i) ||
    msg.match(/Invalid (?:size|color|unit):\s*'([^']+)'/i) ||
    msg.match(/Misplaced (?!alignment\b)(\\[A-Za-z@]+|\\.|[^\s]+)/i) ||
    msg.match(/Λανθασμένη τοποθέτηση του «([^»]+)»/);
  if (quotedTok && quotedTok[1]) {
    const idx = findTokenIndexInSrc(src, quotedTok[1]);
    if (idx !== -1) return idx;
  }

  // General command mention fallback (e.g. "Command \foo invalid in math mode", "\tag not allowed here")
  const cmdMentions = msg.match(/\\[A-Za-z@]+/g);
  if (cmdMentions) {
    for (const cmd of cmdMentions) {
      if (cmd === '\\begin' || cmd === '\\end' || cmd === '\\document' || cmd === '\\LaTeX') continue;
      const idx = findTokenIndexInSrc(src, cmd);
      if (idx !== -1) return idx;
    }
  }

  return null;
}

/**
 * Extracts a zero-based character offset inside `sourceStr` for a LaTeX syntax error.
 * Supports both raw English messages and localized Greek messages / error metadata.
 *
 * @param {unknown} err
 * @param {string | null} [sourceStr=null]
 * @returns {number | null}
 */
export function extractLatexErrorPosition(err, sourceStr = null) {
  if (err == null) return null;
  const hasExplicitPos = typeof err === 'object' && typeof err.position === 'number' && !Number.isNaN(err.position) && err.position >= 0;
  if (hasExplicitPos && err.position > 0) {
    return err.position;
  }
  const located = locateLatexErrorOffset(err, sourceStr);
  if (located !== null) return located;
  if (hasExplicitPos) return err.position;

  const raw = (typeof err === 'object' && typeof err.rawMessage === 'string' && err.rawMessage)
    ? err.rawMessage
    : (err instanceof Error ? err.message : String(err));
  const msg = raw.trim();
  if (!msg) return null;
  if (/BusyTeX runner timeout|BusyTeX runner unavailable|BusyTeX compile failed|Χρονικό όριο εκτέλεσης BusyTeX|Ο μεταγλωττιστής BusyTeX δεν είναι διαθέσιμος|Αποτυχία μεταγλώττισης BusyTeX/i.test(msg)) {
    return null;
  }
  if (typeof err === 'object' && ('busytexLog' in err)) {
    return null;
  }

  return 0;
}

if (typeof globalThis !== 'undefined') {
  globalThis.__mgTranslateLatexError = translateLatexErrorToGreek;
}
