/**
 * Builds the step-by-step MathGlass guided tutorial definitions.
 * @param {boolean | { isDesktop?: boolean, isMobile?: boolean, isExtension?: boolean, isInline?: boolean, isWebApp?: boolean }} [isDesktopOrOpts=false]
 * @param {boolean} [isMobileArg=false]
 * @returns {Array<object>}
 */
export function getAllStepDefinitions(isDesktopOrOpts = false, isMobileArg = false) {
  const opts = typeof isDesktopOrOpts === 'object' && isDesktopOrOpts !== null
    ? isDesktopOrOpts
    : { isDesktop: Boolean(isDesktopOrOpts), isMobile: Boolean(isMobileArg), isExtension: false, isInline: false };
  const isDesktop = Boolean(opts.isDesktop);
  const isMobile = Boolean(opts.isMobile);
  const isExtension = Boolean(opts.isExtension);
  const isInline = Boolean(opts.isInline);
  const isWebApp = opts.isWebApp !== undefined
    ? Boolean(opts.isWebApp)
    : (!isDesktop && !isMobile && !isExtension && !isInline);

  const hasWebMode = (isDesktop || isMobile || isWebApp) && !isExtension && !isInline;
  const hideWindowGlass = isMobile || isInline || isWebApp;
  const viewTargets = hideWindowGlass
    ? ['#notepad-toggle', '#preview-toggle', '#toolbar-toggle', '#actions-toggle', '#theme-toggle']
    : ['#notepad-toggle', '#transparency-toggle', '#blur-toggle', '#preview-toggle', '#toolbar-toggle', '#actions-toggle', '#theme-toggle'];

  return [
    {
      id: 'welcome',
      mode: 'editor',
      title: 'Καλώς ήρθατε στο MathGlass',
      body: isWebApp
        ? 'Ο σύγχρονος επεξεργαστής μαθηματικών LaTeX με 5 μηχανές απόδοσης (Computer Modern, MathJax, Classic TeX, KaTeX, BusyTeX pdfLaTeX), ενσωματωμένο Σημειωματάριο phpBB, ταπετσαρία, μουσική περιβάλλοντος και Μαγικό Σελιδοδείκτη για το mathematica.gr. Ας δούμε γρήγορα τι κάνει κάθε λειτουργία.'
        : hasWebMode
          ? 'Ο σύγχρονος επεξεργαστής μαθηματικών LaTeX με 5 μηχανές απόδοσης (Computer Modern, MathJax, Classic TeX, KaTeX, BusyTeX pdfLaTeX), ενσωματωμένο Σημειωματάριο phpBB, ταπετσαρία, μουσική περιβάλλοντος και Λειτουργία Web. Ας δούμε γρήγορα τι κάνει κάθε λειτουργία.'
          : 'Ο σύγχρονος επεξεργαστής μαθηματικών LaTeX με 5 μηχανές απόδοσης (Computer Modern, MathJax, Classic TeX, KaTeX, BusyTeX pdfLaTeX), ενσωματωμένο Σημειωματάριο phpBB, ταπετσαρία παρασκηνίου και μουσική περιβάλλοντος. Ας δούμε γρήγορα τι κάνει κάθε λειτουργία.',
      shortcuts: ['→ Επόμενο', '← Προηγούμενο', 'Esc Παράλειψη'],
      targets: null,
    },
    {
      id: 'toolbars',
      mode: 'editor',
      title: 'Μπάρες Συμβόλων, Πίνακες & Μονοτονία',
      body:
        'Κάντε κλικ σε οποιοδήποτε σύμβολο για άμεση εισαγωγή στον κώδικα — προσαρμόζονται αυτόματα στη μηχανή απόδοσης. Ομάδες με ▾ ανοίγουν επιπλέον σύμβολα, ενώ περιλαμβάνονται και έτοιμοι οδηγοί Πινάκων & Πίνακα Μονοτονίας / Ακροτάτων.',
      shortcuts: ['Alt+M Πίνακας', '▾ Περισσότερα σύμβολα'],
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
      title: 'Στοίχιση, Παρακολούθηση (LED), Ανάγνωση & Διάταξη',
      body:
        'Εναλλάξτε αριστερή στοίχιση (Alt+A), παρακολουθήστε από το πράσινο/κόκκινο LED (Alt+5), ανοίξτε πλήρη Λειτουργία Ανάγνωσης (Alt+F) ή αλλάξτε διάταξη (Αριστερά, Δεξιά, Πάνω, Κάτω). Με ενεργό το BusyTeX εμφανίζεται εδώ και η πρόοδος μεταγλώττισης.',
      shortcuts: ['Alt+A Στοίχιση', 'Alt+5 Παρακολούθηση (LED)', 'Alt+F Ανάγνωση', 'Alt+L Διάταξη'],
      targets: ['.preview-controls'],
    },
    ...(isMobile
      ? [
          {
            id: 'mobile-keyboard',
            mode: 'editor',
            title: 'Ενσωματωμένο Πληκτρολόγιο, Spacebar & Τόνοι',
            body:
              'Το ενσωματωμένο πληκτρολόγιο (στυλ Gboard) διαθέτει κάτω αριστερά τα [?123/ABC], [TeX] (LaTeX) και [Υδρόγειο] (ΕΛ ↔ Αγγλικά), καθαρό Spacebar (↔) για ολίσθηση κέρσορα, και Undo / Redo στο κέντρο της μεσαίας μπάρας (εμφανίζονται μόνο όταν υπάρχουν ενέργειες). Κρατήστε πατημένο οποιοδήποτε φωνήεν για τόνους ή διαλυτικά.',
            shortcuts: ['?123 · TeX · Υδρόγειος', 'Spacebar ↔ Κέρσορας', 'Παρατεταμένα φωνήεντα → Τόνος'],
            targets: ['#mg-mobile-keyboard', '.mg-kbd-reopen-bar'],
            optionalTargets: true,
          },
        ]
      : []),
    {
      id: 'footer-controls',
      mode: 'editor',
      title: 'Διακόπτες Μορφοποίησης (Alt+V) & Κάτω Μπάρα',
      body:
        isMobile
          ? 'Οι διακόπτες περιτύλιξης $, \\textstyle και \\displaystyle είναι αρχικά κρυμμένοι — πατήστε το βέλος στην κάτω μπάρα για εμφάνιση/απόκρυψη. Καθαρίστε, αντιγράψτε ή εξάγετε (PNG, PDF, SVG, LaTeX, HTML, Markdown, MathML & BBCode) ή αποκρύψτε τη μπάρα δράσης από την κορυφή.'
          : isDesktop
            ? 'Πατήστε Alt+V (ή το βέλος στην κάτω μπάρα) για εμφάνιση/απόκρυψη των διακοπτών περιτύλιξης $, \\textstyle και \\displaystyle (αρχικά κρυμμένοι). Αντιγράψτε ή εξάγετε (PNG, PDF, SVG, LaTeX, HTML, Markdown, MathML & BBCode) ή κρύψτε τη μπάρα με Alt+Shift+A.'
            : 'Πατήστε Alt+V (ή το βέλος στην κάτω μπάρα) για εμφάνιση/απόκρυψη των διακοπτών περιτύλιξης $, \\textstyle και \\displaystyle (αρχικά κρυμμένοι). Αντιγράψτε, εξάγετε ή εισαγάγετε κατευθείαν στη σελίδα, ή κρύψτε τη μπάρα με Alt+Shift+A.',
      shortcuts: isMobile
        ? ['Διακόπτες $, textstyle', 'Εκκαθάριση', 'Αντιγραφή', 'Εξαγωγή']
        : isDesktop
          ? ['Alt+V Διακόπτες', 'Alt+1/2/3', 'Alt+Shift+A Μπάρα', 'Alt+Z Εξαγωγή']
          : ['Alt+V Διακόπτες', 'Alt+1/2/3', 'Alt+Shift+A Μπάρα', 'Ctrl+Enter Εισαγωγή'],
      targets: ['footer'],
    },
    {
      id: 'header-settings-recent',
      mode: 'editor',
      title: 'Ρυθμίσεις & Πρόσφατα / Ιστορικό',
      body: hideWindowGlass
        ? 'Το γρανάζι ανοίγει τις Ρυθμίσεις (μηχανές απόδοσης, σετ συμβόλων, μεγέθη, γραμματοσειρές, εξαγωγή/εισαγωγή JSON). Το ρολόι εμφανίζει τα πρόσφατα σύμβολα, το ιστορικό εξισώσεων και τις αγαπημένες εξισώσεις (★).'
        : 'Το γρανάζι ανοίγει τις Ρυθμίσεις (μηχανές απόδοσης, σετ συμβόλων, μεγέθη, θόλωμα, γραμματοσειρές, εξαγωγή/εισαγωγή JSON). Το ρολόι εμφανίζει τα πρόσφατα σύμβολα, το ιστορικό εξισώσεων και τις αγαπημένες εξισώσεις (★).',
      shortcuts: ['Alt+S Ρυθμίσεις', 'Alt+R Πρόσφατα'],
      targets: ['#settings-toggle', '#recent-toggle'],
    },
    {
      id: 'settings-engines',
      mode: 'editor',
      openPopup: 'settings',
      title: 'Μηχανές Απόδοσης Μαθηματικών & Φόρουμ',
      body:
        'Επιλέξτε ανάμεσα σε Computer Modern (προεπιλογή), MathJax, Classic TeX, KaTeX ή BusyTeX (πραγματικός μεταγλωττιστής pdfLaTeX με επιλογή προσωρινής απόδοσης). Από εδώ ελέγχετε και την αυτόματη απόδοση μαθηματικών στο mathematica.gr.',
      shortcuts: ['Computer Modern · MathJax · KaTeX', 'BusyTeX pdfLaTeX', 'mathematica.gr'],
      targets: ['#math-engine-switch', '#forum-override-toggle'],
      optionalTargets: true,
    },
    {
      id: 'settings-transfer',
      mode: 'editor',
      openPopup: 'settings',
      title: 'Εξαγωγή & Εισαγωγή Ρυθμίσεων (JSON)',
      body:
        'Δημιουργήστε αντίγραφο ασφαλείας όλων των προτιμήσεών σας (μηχανή, μεγέθη, θέματα, γραμματοσειρές, ταπετσαρία & μουσική) σε αρχείο .json και επαναφέρετέ τες με ένα κλικ σε οποιαδήποτε συσκευή.',
      shortcuts: ['Εξαγωγή JSON', 'Εισαγωγή JSON'],
      targets: ['#settings-transfer-row'],
      optionalTargets: true,
    },
    ...(hasWebMode
      ? [
          {
            id: 'header-web-globe',
            mode: 'editor',
            title: isWebApp ? 'Μαγικός Σελιδοδείκτης — mathematica.gr' : 'Λειτουργία Web — mathematica.gr',
            body: isWebApp
              ? 'Το κουμπί του σελιδοδείκτη ανοίγει τον γρήγορο οδηγό προσθήκης του Μαγικού Σελιδοδείκτη MathGlass: σύρετέ τον μία φορά στη γραμμή σελιδοδεικτών (ή αντιγράψτε τον με 1 κλικ) και ενεργοποιήστε το αιωρούμενο MathGlass (με διαφάνεια & θόλωμα), την απόδοση εξισώσεων και το πλαίσιο απάντησης μέσα στο mathematica.gr.'
              : isDesktop
                ? 'Το εικονίδιο της υδρογείου ανοίγει τον ενσωματωμένο περιηγητή τύπου Chrome για το mathematica.gr με καρτέλες, γραμμή URL, πλοήγηση, αυτόματη επαναφορά και ανανέωση ενεργής καρτέλας με Ctrl+R.'
                : 'Το εικονίδιο της υδρογείου ανοίγει τον ενσωματωμένο περιηγητή για το mathematica.gr με καρτέλες, γραμμή URL, πλοήγηση και αυτόματη επαναφορά της τελευταίας σελίδας.',
            shortcuts: isWebApp
              ? ['Alt+W Μαγικός Σελιδοδείκτης', 'Σύρσιμο · Αντιγραφή 1 κλικ']
              : isDesktop
                ? ['Alt+W Λειτουργία Web', 'Ctrl+R Ανανέωση σελίδας Web', 'Καρτέλες · Ιστορικό']
                : ['Alt+W Λειτουργία Web', 'Καρτέλες · Ιστορικό'],
            targets: ['#forum-open-btn'],
            optionalTargets: true,
          },
        ]
      : []),
    {
      id: 'header-modes-view',
      mode: 'editor',
      title: hideWindowGlass ? 'Σημειωματάριο & Προβολή' : 'Σημειωματάριο, Διαφάνεια, Θόλωμα & Προβολή',
      body:
        hideWindowGlass
          ? 'Αλλάξτε γρήγορα σε Σημειωματάριο phpBB (Alt+N), αποκρύψτε προεπισκόπηση (Alt+P), εργαλειοθήκη (Alt+K) ή κάτω μπάρα (Alt+Shift+A), και εναλλάξτε φωτεινό/σκοτεινό θέμα (Alt+T) όταν δεν είναι ενεργή ταπετσαρία.'
          : 'Ανοίξτε το Σημειωματάριο phpBB (Alt+N), ρυθμίστε διαφάνεια παραθύρου (Alt+O) & θόλωμα τζαμαρίας (Alt+B), αποκρύψτε προεπισκόπηση/εργαλειοθήκη/μπάρα ενεργειών ή αλλάξτε φωτεινό/σκοτεινό θέμα (Alt+T).',
      shortcuts: hideWindowGlass
        ? ['Alt+N Σημειωματάριο', 'Alt+P Προεπισκόπηση', 'Alt+K Εργαλειοθήκη', 'Alt+T Θέμα']
        : ['Alt+N Σημειωματάριο', 'Alt+O Διαφάνεια', 'Alt+B Θόλωμα', 'Alt+T Θέμα'],
      targets: viewTargets,
    },
    {
      id: 'wallpaper-background',
      mode: 'editor',
      openPopup: 'wallpaper',
      title: 'Ταπετσαρία Παρασκηνίου & Προσαρμοστικό Μελάνι',
      body: hideWindowGlass
        ? 'Επιλέξτε από τις έτοιμες ταπετσαρίες ή ανεβάστε τη δική σας εικόνα (από αρχείο, σύρσιμο ή Ctrl+V). Ρυθμίστε κάλυψη, σκίαση και βαθμό θολώματος απευθείας από εδώ — το MathGlass προσαρμόζει αυτόματα το μελάνι και το θέμα για άψογη ανάγνωση.'
        : 'Επιλέξτε από τις έτοιμες ταπετσαρίες ή ανεβάστε τη δική σας εικόνα (από αρχείο, σύρσιμο ή Ctrl+V). Ρυθμίστε κάλυψη, σκίαση & θόλωμα — το MathGlass προσαρμόζει αυτόματα το μελάνι και την αντίθεση για άψογη ανάγνωση.',
      shortcuts: ['Alt+Shift+W Ταπετσαρία', 'Ctrl+V Επικόλληση εικόνας'],
      targets: ['#wallpaper-popup'],
      optionalTargets: true,
    },
    {
      id: 'ambient-music',
      mode: 'editor',
      openPopup: 'music',
      title: 'Μουσική Περιβάλλοντος',
      body: isInline
        ? 'Συνοδέψτε τη μελέτη και τη συγγραφή μαθηματικών με ενσωματωμένη ambient μουσική ή προσθέστε τα δικά σας ηχητικά αρχεία. Η αναπαραγωγή συγχρονίζεται σε όλα τα ανοιχτά παράθυρα του MathGlass.'
        : 'Συνοδέψτε τη μελέτη και τη συγγραφή μαθηματικών με ενσωματωμένη ambient μουσική ή προσθέστε τα δικά σας ηχητικά αρχεία. Υποστηρίζει τυχαία αναπαραγωγή, επανάληψη, σίγαση και έλεγχο έντασης.',
      shortcuts: ['Alt+J Παύση/Συνέχεια', 'Alt+Shift+J Επόμενο κομμάτι'],
      targets: ['#music-popup'],
      optionalTargets: true,
    },
    ...(isDesktop
      ? [
          {
            id: 'header-desktop',
            mode: 'editor',
            title: 'Έλεγχος Παραθύρου Desktop',
            body:
              'Καρφιτσώστε το παράθυρο ώστε να μένει πάντα πάνω από άλλα προγράμματα (πινέζα), ελαχιστοποιήστε, μεγιστοποιήστε σε διατάξεις παραθύρου ή κλείστε το.',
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
          ? 'Εμφανίστε/κρύψτε την εργαλειοθήκη phpBB, τραβήξτε με ένα πάτημα την έκφραση από τον Editor (+ Έκφραση), καθαρίστε με ασφάλεια 2 πατημάτων, αντιγράψτε ή εξάγετε σε PNG, PDF, SVG, HTML, Markdown και BBCode — όλα σε μία γραμμή.'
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
