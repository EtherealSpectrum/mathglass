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
    [/^Double subscripts\?:?\s*use braces to clarify$/i, 'Διπλός δείκτης (_). Χρησιμοποιήστε αγκύλες, π.χ. x_{i_1}.'],
    [/^Double superscript\.?$/i, 'Διπλός εκθέτης (^). Χρησιμοποιήστε αγκύλες, π.χ. x^{a^b}.'],
    [/^Double subscript\.?$/i, 'Διπλός δείκτης (_). Χρησιμοποιήστε αγκύλες, π.χ. x_{i_1}.'],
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
  if (typeof err === 'object' && typeof err.position === 'number' && !Number.isNaN(err.position) && err.position >= 0) {
    return err.position;
  }
  const raw = (typeof err === 'object' && typeof err.rawMessage === 'string' && err.rawMessage)
    ? err.rawMessage
    : (err instanceof Error ? err.message : String(err));
  const msg = raw.trim();
  if (!msg) return null;

  const posMatch = msg.match(/\b(?:at position|στη θέση)\s+(\d+)/i);
  if (posMatch) return parseInt(posMatch[1], 10);

  const src = typeof sourceStr === 'string' ? sourceStr : '';
  if (
    /\b(?:at end of input|στο τέλος της εισόδου)\b/i.test(msg) ||
    /Missing close brace|Λείπει κλείσιμο αγκίστρου/i.test(msg)
  ) {
    return src.length;
  }

  if (src) {
    const mismatch =
      msg.match(/Mismatched\s+\\begin\{[^}]+\}\s+matched by\s+(\\end\{[^}]+\})/i) ||
      msg.match(/\\begin\{[^}]+\}\s+(?:ended with|έκλεισε με)\s+(\\end\{[^}]+\})/i);
    if (mismatch) {
      const idx = src.indexOf(mismatch[1]);
      if (idx !== -1) return idx;
    }
    const undef =
      msg.match(/Undefined control sequence:?\s*(\\[A-Za-z@]+|\\.)/i) ||
      msg.match(/Άγνωστη εντολή LaTeX:\s*(\\[A-Za-z@]+|\\.)/);
    if (undef) {
      const idx = src.indexOf(undef[1]);
      if (idx !== -1) return idx;
    }
    const noEnv =
      msg.match(/(?:No such environment:|Unknown environment)\s*'?([^'\s]+)'?/i) ||
      msg.match(/Άγνωστο περιβάλλον LaTeX:\s*«([^»]+)»/);
    if (noEnv) {
      const idx = src.indexOf(`\\begin{${noEnv[1]}}`);
      if (idx !== -1) return idx;
    }
  }

  return 0;
}

if (typeof globalThis !== 'undefined') {
  globalThis.__mgTranslateLatexError = translateLatexErrorToGreek;
}
