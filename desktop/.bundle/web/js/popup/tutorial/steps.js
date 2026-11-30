/**
 * Builds the step-by-step MathGlass v3.5.3 guided tutorial definitions.
 * @param {boolean | { isDesktop?: boolean, isMobile?: boolean }} [isDesktopOrOpts=false]
 * @param {boolean} [isMobileArg=false]
 * @returns {Array<object>}
 */
export function getAllStepDefinitions(isDesktopOrOpts = false, isMobileArg = false) {
  const opts = typeof isDesktopOrOpts === 'object' && isDesktopOrOpts !== null
    ? isDesktopOrOpts
    : { isDesktop: Boolean(isDesktopOrOpts), isMobile: Boolean(isMobileArg) };
  const isDesktop = Boolean(opts.isDesktop);
  const isMobile = Boolean(opts.isMobile);

  return [
    {
      id: 'welcome',
      mode: 'editor',
      title: 'Καλώς ήρθατε στο MathGlass',
      body:
        'Ο σύγχρονος επεξεργαστής μαθηματικών LaTeX με ζωντανή απόδοση KaTeX και ενσωματωμένο Σημειωματάριο phpBB. Ας δούμε γρήγορα τι κάνει κάθε κουμπί.',
      shortcuts: ['→ Επόμενο', '← Προηγούμενο', 'Esc Παράλειψη'],
      targets: null,
    },
    {
      id: 'toolbars',
      mode: 'editor',
      title: 'Μπάρες Συμβόλων KaTeX',
      body:
        'Κάντε κλικ σε οποιοδήποτε σύμβολο για άμεση εισαγωγή στον κώδικα. Ομάδες με ▾ ανοίγουν επιπλέον σύμβολα, ενώ το εικονίδιο πίνακα δημιουργεί προσαρμοσμένους πίνακες.',
      shortcuts: ['Alt+M Πίνακας'],
      targets: ['#toolbars-container'],
    },
    {
      id: 'symbol-search',
      mode: 'editor',
      title: 'Έξυπνη Αναζήτηση Συμβόλων',
      body:
        'Βρείτε γρήγορα σύμβολα από όλα τα σετ πληκτρολογώντας στα Ελληνικά (π.χ. κλάσμα, άπειρο, ολοκλήρωμα), στα Αγγλικά ή με εντολή LaTeX.',
      shortcuts: ['Alt+/', 'Ctrl+Shift+F'],
      targets: ['#toolbar-search-btn'],
    },
    {
      id: 'latex-editor',
      mode: 'editor',
      title: 'Επεξεργαστής Κώδικα, Συμπλήρωση & Μορφοποίηση',
      body:
        'Γράψτε LaTeX με χρωματισμό σύνταξης και μόνιμα αυτόματα άγκιστρα { }. Πληκτρολογήστε \\ (και στα Ελληνικά, π.χ. \\ριζα) για προτάσεις, πατήστε Shift+Alt+F για μορφοποίηση ή Ctrl+Ροδέλα πάνω στο κείμενο για αλλαγή μεγέθους.',
      shortcuts: ['\\ + Tab/Enter Συμπλήρωση', 'Shift+Alt+F Μορφοποίηση', 'Ctrl+Ροδέλα Μέγεθος'],
      targets: ['#latex-highlight-wrap'],
    },
    {
      id: 'preview-controls',
      mode: 'editor',
      title: 'Διάταξη, Παρακολούθηση (LED) & Στοίχιση',
      body:
        'Επιλέξτε πού προβάλλεται η Ζωντανή Προεπισκόπηση (Αριστερά, Δεξιά, Πάνω, Κάτω), εναλλάξτε στοίχιση ή πατήστε την ένδειξη LED (πράσινο: ενεργή παρακολούθηση, κόκκινο: σταθερή). Κάντε Ctrl+Ροδέλα πάνω στην προεπισκόπηση για ζωντανό zoom.',
      shortcuts: ['Alt+L Διάταξη', 'Alt+5 Παρακολούθηση (LED)', 'Alt+A Στοίχιση', 'Ctrl+Ροδέλα Zoom'],
      targets: ['.preview-controls'],
    },
    ...(isMobile
      ? [
          {
            id: 'utility-bar',
            mode: 'editor',
            title: 'Μπάρα Εργαλείων: Undo, Redo & Spacebar',
            body:
              'Ακριβώς πάνω από τη μπάρα δράσης (στον Editor και στο Σημειωματάριο) βρίσκονται τα κουμπιά Undo / Redo για αναίρεση και επανάληψη ενεργειών, καθώς και το ειδικό Spacebar: σύρετε οριζόντια επάνω του για ακριβή μετακίνηση του κέρσορα, πατήστε ◀ / ▶ για βήμα ανά χαρακτήρα ή πατήστε στο κέντρο για κενό. Αυτή η μπάρα παραμένει πάντα ορατή, ακόμη κι όταν αποκρύπτετε την κύρια μπάρα δράσης.',
            shortcuts: ['Undo / Redo', 'Spacebar ↔ Σύρσιμο κέρσορα', 'Πάντα ορατή'],
            targets: ['#editor-utility-bar'],
          },
        ]
      : []),
    {
      id: 'footer-controls',
      mode: 'editor',
      title: 'Μορφοποίηση Εξαγωγής & Κάτω Μπάρα',
      body:
        isMobile
          ? 'Ενεργοποιήστε περιτύλιξη $, \\textstyle ή \\displaystyle, καθαρίστε, αντιγράψτε ή εξάγετε (PNG, PDF, SVG, HTML, Markdown, MathML & BBCode). Αν αποκρύψετε αυτή τη μπάρα δράσης από την κορυφή για περισσότερο χώρο, η μπάρα Undo / Redo / Spacebar από πάνω της παραμένει πάντα ορατή.'
          : isDesktop
            ? 'Ενεργοποιήστε περιτύλιξη $, \\textstyle ή \\displaystyle, αντιγράψτε ή εξάγετε (PNG, PDF, SVG, HTML, Markdown, MathML & BBCode). Κρύψτε τη μπάρα με Alt+Shift+A.'
            : 'Ενεργοποιήστε περιτύλιξη $, \\textstyle ή \\displaystyle, αντιγράψτε, εξάγετε ή εισαγάγετε κατευθείαν στη σελίδα. Κρύψτε τη μπάρα με Alt+Shift+A.',
      shortcuts: isMobile
        ? ['Περιτύλιξη $', 'Εκκαθάριση', 'Αντιγραφή', 'Εξαγωγή']
        : isDesktop
          ? ['Alt+1/2/3 Διακόπτες', 'Alt+Shift+A Μπάρα', 'Alt+C Αντιγραφή', 'Alt+Z Εξαγωγή']
          : ['Alt+1/2/3', 'Alt+Shift+A Μπάρα', 'Alt+C Αντιγραφή', 'Ctrl+Enter Εισαγωγή'],
      targets: ['footer'],
    },
    {
      id: 'header-settings-recent',
      mode: 'editor',
      title: 'Ρυθμίσεις & Πρόσφατα / Ιστορικό',
      body:
        'Το γρανάζι ανοίγει τις Ρυθμίσεις (σετ συμβόλων, ενιαία μεγέθη Κειμένου & Προεπισκόπησης, γραμματοσειρές, χρωματισμός, ενημερώσεις). Το ρολόι εμφανίζει τα πρόσφατα σύμβολα, το ιστορικό και τις αγαπημένες εξισώσεις (★).',
      shortcuts: ['Alt+S Ρυθμίσεις', 'Alt+R Πρόσφατα'],
      targets: ['#settings-toggle', '#recent-toggle'],
    },
    {
      id: 'header-modes-view',
      mode: 'editor',
      title: 'Σημειωματάριο, Διαφάνεια & Εμφάνιση',
      body:
        'Από αριστερά: άνοιγμα Σημειωματάριου phpBB, διαφάνεια παραθύρου & εφέ θολώματος (Blur), απόκρυψη προεπισκόπησης, απόκρυψη εργαλειοθήκης συμβόλων και αλλαγή φωτεινού/σκοτεινού θέματος.',
      shortcuts: ['Alt+N Σημειωματάριο', 'Alt+O Διαφάνεια', 'Alt+B Θόλωμα', 'Alt+T Θέμα'],
      targets: ['#notepad-toggle', '#theme-toggle'],
    },
    ...(isDesktop
      ? [
          {
            id: 'header-desktop',
            mode: 'editor',
            title: 'Έλεγχος Παραθύρου Desktop',
            body:
              'Καρφιτσώστε το παράθυρο ώστε να μένει πάντα πάνω από άλλα προγράμματα (πινέζα), ελαχιστοποιήστε, μεγιστοποιήστε ή κλείστε το.',
            shortcuts: ['Alt+Shift+P Καρφίτσωμα', 'Alt+Shift+M / Q'],
            targets: ['#desktop-pin-btn', '#desktop-close-btn'],
          },
        ]
      : []),
    {
      id: 'phpbb-toolbar',
      mode: 'notepad',
      title: 'Εργαλειοθήκη BBCode (phpBB)',
      body:
        'Πλήρης μορφοποίηση φόρουμ: επικεφαλίδες H1–H7, Έντονα/Πλάγια/Υπογράμμιση, μέγεθος, χρώμα, λίστες, URL, IMG, Quote, Code, [tex], [ggb] και [hide].',
      shortcuts: ['Ctrl+B/I/U', 'Ctrl+K Σύνδεσμος', 'Alt+X [tex]', 'Alt+Y [hide]'],
      targets: ['#phpbb-toolbar'],
    },
    {
      id: 'notepad-preview-controls',
      mode: 'notepad',
      title: 'Παρακολούθηση (LED), Διάταξη & Ανάγνωση',
      body:
        'Αλλάξτε διάταξη Ζωντανής Προεπισκόπησης (Αριστερά, Δεξιά, Πάνω, Κάτω), εναλλάξτε την παρακολούθηση από το πράσινο/κόκκινο LED (Alt+5) ή ανοίξτε πλήρη Λειτουργία Ανάγνωσης (Alt+F). Κάντε Ctrl+Ροδέλα για zoom και κλικ στα σφάλματα LaTeX για μετάβαση.',
      shortcuts: ['Alt+L Διάταξη', 'Alt+5 LED Παρακολούθησης', 'Alt+F Ανάγνωση', 'Ctrl+Ροδέλα Zoom'],
      targets: ['.notepad-preview-header'],
    },
    {
      id: 'notepad-footer',
      mode: 'notepad',
      title: 'Μπάρα Δράσης: Εργαλεία, Εισαγωγή & Εξαγωγή',
      body:
        isMobile
          ? 'Εμφανίστε/κρύψτε την εργαλειοθήκη phpBB, τραβήξτε με ένα πάτημα την έκφραση από τον Editor (+ Έκφραση), καθαρίστε με ασφάλεια 2 πατημάτων, αντιγράψτε ή εξάγετε σε PNG, PDF, SVG, HTML, Markdown και BBCode — όλα σε μία γραμμή. Κι αν κρύψετε τη μπάρα δράσης, η μπάρα Undo / Redo / Spacebar από πάνω της παραμένει πάντα ορατή.'
          : 'Εμφανίστε/κρύψτε την εργαλειοθήκη phpBB, τραβήξτε με ένα κλικ την έκφραση από τον Editor (+ Έκφραση), καθαρίστε με ασφάλεια 2 κλικ, αντιγράψτε ή εξάγετε σε PNG, PDF, SVG, HTML, Markdown και BBCode. Κρύψτε τη μπάρα δράσης με Alt+Shift+A.',
      shortcuts: isMobile
        ? ['Εργαλειοθήκη ▾', '+ Έκφραση', 'Εκκαθάριση', 'Αντιγραφή', 'Εξαγωγή ▾']
        : ['Alt+G Εργαλειοθήκη', 'Alt+E + Έκφραση', 'Alt+Shift+A Μπάρα', 'Alt+Z Εξαγωγή'],
      targets: ['.notepad-footer'],
    },
    {
      id: 'finish',
      mode: 'editor',
      title: 'Είστε έτοιμοι!',
      body:
        'Μπορείτε να ανοίξετε ξανά αυτόν τον οδηγό ανά πάσα στιγμή από το κουμπί ? στην πάνω μπάρα (F1) ή μέσα από τις Ρυθμίσεις.',
      shortcuts: ['Alt+N Editor ↔ Σημειωματάριο', 'F1 Οδηγός'],
      targets: ['#tutorial-toggle'],
      optionalTargets: true,
    },
  ];
}
