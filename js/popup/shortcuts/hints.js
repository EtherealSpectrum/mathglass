import { $ } from '../../core/dom.js';

/**
 * Tooltip shortcut hint definitions for toolbar and action buttons.
 * @type {Array<[string, string, string]>}
 */
export const SHORTCUT_HINTS = [
  ['#insert-btn', 'Ctrl+Enter', 'Εισαγωγή εξίσωσης στη σελίδα'],
  ['#notepad-insert-btn', 'Ctrl+Enter', 'Εισαγωγή κειμένου σημειωματάριου στη σελίδα'],
  ['#copy-btn', 'Alt+C', 'Αντιγραφή εξίσωσης στο πρόχειρο'],
  ['#notepad-copy-btn', 'Alt+C', 'Αντιγραφή κειμένου σημειωματάριου'],
  ['#export-more-btn', 'Alt+Z', 'Επιλογές εξαγωγής'],
  ['#notepad-export-btn', 'Alt+Z', 'Επιλογές εξαγωγής σημειωματάριου'],
  ['#notepad-toggle', 'Alt+N', 'Σημειωματάριο phpBB ↔ Editor'],
  ['#notepad-toolbar-toggle-btn', 'Alt+G', 'Εμφάνιση/Απόκρυψη εργαλειοθήκης σημειωματάριου phpBB'],
  ['#notepad-reader-btn', 'Alt+F', 'Ανάγνωση'],
  ['#editor-reader-btn', 'Alt+F', 'Ανάγνωση'],
  ['#theme-toggle', 'Alt+T', 'Εναλλαγή θέματος'],
  ['#wallpaper-toggle', 'Alt+Shift+W', 'Ταπετσαρία παρασκηνίου'],
  ['#music-toggle', 'Alt+J', 'Μουσική περιβάλλοντος (Παύση/Συνέχεια)'],
  ['#forum-open-btn', 'Alt+W', 'Λειτουργία Web — mathematica.gr (Desktop & Android)'],
  ['#tutorial-toggle', 'F1', 'Οδηγός χρήσης'],
  ['#transparency-toggle', 'Alt+O', 'Διαφάνεια / Αδιαφάνεια'],
  ['#blur-toggle', 'Alt+B', 'Θόλωμα (Τζαμαρία)'],
  ['#toolbar-toggle', 'Alt+K', 'Εμφάνιση/Απόκρυψη εργαλειοθήκης'],
  ['#actions-toggle', 'Alt+Shift+A', 'Απόκρυψη/Εμφάνιση μπάρας ενεργειών'],
  ['#preview-toggle', 'Alt+P', 'Εμφάνιση/Απόκρυψη ζωντανής προεπισκόπησης'],
  ['#desktop-pin-btn', 'Alt+Shift+P', 'Πάντα σε πρώτο πλάνο'],
  ['#desktop-min-btn', 'Alt+Shift+M', 'Ελαχιστοποίηση παραθύρου'],
  ['#desktop-max-btn', 'Alt / AltGr+Enter · F11', 'Μεγιστοποίηση / Πλήρης οθόνη'],
  ['#desktop-close-btn', 'Alt+Shift+Q', 'Κλείσιμο παραθύρου'],
  ['#layout-picker .layout-trigger', 'Alt+L', 'Διάταξη προεπισκόπησης'],
  ['#notepad-layout-picker .layout-trigger', 'Alt+L', 'Διάταξη προεπισκόπησης'],
  ['#preview-inline-btn', 'Alt+A', 'Αριστερή στοίχιση προεπισκόπησης'],
  ['#preview-size-auto-badge', 'Alt+0', 'Αυτόματο μέγεθος προεπισκόπησης'],
  ['#preview-size-down', 'Alt+-', 'Σμίκρυνση προεπισκόπησης'],
  ['#preview-size-up', 'Alt+=', 'Μεγέθυνση προεπισκόπησης'],
  ['#text-size-auto-badge', 'Alt+Shift+0', 'Αυτόματο μέγεθος κειμένου'],
  ['#text-size-down', 'Alt+Shift+-', 'Μικρότερο κείμενο'],
  ['#text-size-up', 'Alt+Shift+=', 'Μεγαλύτερο κείμενο'],
  ['#settings-btn', 'Alt+V', 'Εμφάνιση/Απόκρυψη διακοπτών μορφοποίησης'],
  ['#settings-toggle', 'Alt+S', 'Ρυθμίσεις'],
  ['#recent-toggle', 'Alt+R', 'Πρόσφατα σύμβολα'],
  ['#syntax-highlight-toggle', 'Alt+H', 'Χρωματισμός Σύνταξης'],
  ['#follow-led-btn', 'Alt+5', 'Παρακολούθηση προεπισκόπησης (Ακολούθηση / Σταθερή)'],
  ['#notepad-follow-led-btn', 'Alt+5', 'Παρακολούθηση προεπισκόπησης (Ακολούθηση / Σταθερή)'],
  ['#preview-caret-toggle', 'Alt+9', 'Κέρσορας Προεπισκόπησης'],
  ['#notepad-pull-btn', 'Alt+E', 'Επικόλληση της τρέχουσας έκφρασης από τον Editor'],
  ['#phpbb-headings-btn', 'Alt+Shift+H', 'Επικεφαλίδες H1–H7 ([size][b])'],
  ['#phpbb-size-btn', 'Alt+Shift+S', 'Μέγεθος ([size])'],
  ['#phpbb-color-btn', 'Alt+Shift+C', 'Χρώμα ([color])'],
  ['[data-bb-wrap="[*] ||στοιχείο"]', 'Alt+8', 'Στοιχείο λίστας ([*])'],
  ['#phpbb-img-btn', 'Alt+Shift+I', 'Εικόνα ([img])'],
  ['#phpbb-ggb-btn', 'Alt+Shift+G', 'GeoGebra ([ggb])'],
  ['#toolbar-search-btn', 'Alt+/', 'Αναζήτηση συμβόλων KaTeX (Alt+/ ή Ctrl+Shift+F)'],
  ['[data-bb-wrap="[b]|[/b]|έντονο"]', 'Ctrl+B', 'Έντονα ([b]...[/b])'],
  ['[data-bb-wrap="[i]|[/i]|πλάγιο"]', 'Ctrl+I', 'Πλάγια ([i]...[/i])'],
  ['[data-bb-wrap="[u]|[/u]|υπογράμμιση"]', 'Ctrl+U', 'Υπογράμμιση ([u]...[/u])'],
  ['[data-bb-wrap="[s]|[/s]|διαγραφή"]', 'Ctrl+Shift+X', 'Διακριτή Διαγραφή ([s]...[/s])'],
  ['#phpbb-list-ul', 'Ctrl+Shift+8', 'Λίστα με κουκκίδες ([list])'],
  ['#phpbb-list-ol', 'Ctrl+Shift+7', 'Αριθμημένη λίστα ([list=1])'],
  ['#phpbb-url-btn', 'Ctrl+K', 'Σύνδεσμος ([url])'],
  ['[data-bb-wrap="[quote]|[/quote]|Παράθεση..."]', 'Alt+Q', 'Παράθεση ([quote])'],
  ['[data-bb-wrap="[code]|[/code]|κώδικας"]', 'Alt+U', 'Κώδικας ([code])'],
  ['[data-bb-wrap="[tex]|[/tex]|x^2+y^2=r^2"]', 'Alt+X', 'Εξίσωση phpBB ([tex])'],
  ['[data-bb-wrap="[hide]|[/hide]|Κρυφή λύση..."]', 'Alt+Y', 'Απόκρυψη / Spoiler ([hide])'],
  ['#close-matrix', 'Esc', 'Κλείσιμο παραθύρου'],
  ['#cancel-matrix', 'Esc', 'Κλείσιμο παραθύρου'],
  ['#close-monotonicity', 'Esc', 'Κλείσιμο παραθύρου'],
  ['#cancel-monotonicity', 'Esc', 'Ακύρωση'],
  ['#close-phpbb-media', 'Esc', 'Κλείσιμο παραθύρου'],
  ['#cancel-phpbb-media', 'Esc', 'Ακύρωση'],
];

/**
 * Applies shortcut hints onto matching DOM controls' title attributes.
 * @returns {void}
 */
export function applyShortcutTooltips() {
  for (const [sel, hint, fallbackDesc] of SHORTCUT_HINTS) {
    const el = $(sel);
    if (!el) continue;
    const base = (el.getAttribute('title') || fallbackDesc || '').trim();
    if (base && !base.includes(hint)) {
      el.setAttribute('title', `${base} (${hint})`);
    } else if (!base) {
      el.setAttribute('title', hint);
    }
  }
}
