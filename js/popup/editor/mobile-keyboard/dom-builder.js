import { DEFAULTS } from '../../../core/constants.js';
import { render as renderMath, isEngineReady, resolveItemForEngine } from '../../../core/math-engine.js';
import { state } from '../../settings/state.js';
import { MOBILE_KBD_LAYERS, LONG_PRESS_VARIANTS, getUpperRowsForLayer } from './constants.js';
import { kbdState } from './state.js';

function resolveKeyDisplayChar(keyDef) {
  let ch = keyDef.ch;
  if (!ch) return '';
  if (kbdState.shiftMode !== 'off') ch = ch.toUpperCase();
  return ch;
}

export function renderKeyTexVisual(host, tex, fallbackLabel) {
  if (tex && isEngineReady()) {
    const mathWrap = document.createElement('span');
    mathWrap.className = 'mg-kbd-katex';
    mathWrap.setAttribute('aria-hidden', 'true');
    try {
      renderMath(tex, mathWrap, { throwOnError: true, displayMode: false, symbolAtlas: true });
      host.replaceChildren?.(mathWrap);
      if (!host.replaceChildren) host.appendChild(mathWrap);
      return true;
    } catch { }
  }
  host.textContent = fallbackLabel;
  return false;
}

export function buildKeyButton(rawDef, layer) {
  const def = resolveItemForEngine(rawDef);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mg-kbd-key' + (def.cls ? ` ${def.cls}` : '');
  btn.setAttribute('tabindex', '-1');

  let variantLookup = def.variantKey || '';
  let fallbackLabel = def.label || '';
  if (def.action === 'shift') {
    btn.classList.toggle('active', kbdState.shiftMode !== 'off');
    btn.classList.toggle('is-caps', kbdState.shiftMode === 'caps');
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

export function renderKeyboardKeys() {
  if (!kbdState.root || !kbdState.upperHost || typeof document.createElement !== 'function') return;
  const layer = MOBILE_KBD_LAYERS.includes(state.mobileKbdLayer) ? state.mobileKbdLayer : DEFAULTS.mobileKbdLayer;
  kbdState.root.dataset.kbdLayer = layer;

  const returnLayer = kbdState.lastLangLayer === 'en' ? 'en' : 'el';

  const rows = getUpperRowsForLayer(layer, kbdState.symPage);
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
    kbdState.upperHost.replaceChildren?.(frag);
  } else {
    kbdState.upperHost.replaceChildren?.(...rowNodes);
  }

  // Sync bottom row controls: [?123/ABC] [TeX] [Globe] [Spacebar ↔] [,/ <] [./ >] [Enter]
  if (kbdState.bottomRow) {
    const isSym = layer === 'sym';
    const isSymPage2 = isSym && kbdState.symPage === 1;

    const symBtn = kbdState.bottomRow.querySelector('[data-kbd-bottom="sym"]');
    if (symBtn) {
      symBtn.classList?.toggle?.('active', isSym);
      symBtn.dataset.kbdTargetLayer = isSym ? returnLayer : 'sym';
      symBtn.textContent = isSym ? 'ABC' : '?123';
      symBtn.title = isSym ? 'Επιστροφή στα γράμματα (ABC)' : 'Αριθμοί & Σύμβολα (?123)';
      symBtn.setAttribute?.('aria-label', symBtn.title);
      symBtn.setAttribute?.('aria-pressed', String(isSym));
    }

    const latexBtn = kbdState.bottomRow.querySelector('[data-kbd-bottom="latex"]');
    if (latexBtn) {
      const isLatex = layer === 'latex';
      latexBtn.classList?.toggle?.('active', isLatex);
      latexBtn.setAttribute?.('aria-pressed', String(isLatex));
    }

    const globeBtn = kbdState.bottomRow.querySelector('[data-kbd-bottom="globe"]');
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

    const spaceLangLabel = kbdState.bottomRow.querySelector('.mg-spacebar-lang');
    if (spaceLangLabel) {
      spaceLangLabel.textContent = kbdState.lastLangLayer === 'en' ? 'QWERTY' : 'Ελληνικά';
    }

    const commaBtn = kbdState.bottomRow.querySelector('[data-kbd-bottom="comma"]');
    const periodBtn = kbdState.bottomRow.querySelector('[data-kbd-bottom="period"]');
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

export function buildBottomRow() {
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
  spaceLangLabel.textContent = kbdState.lastLangLayer === 'en' ? 'QWERTY' : 'Ελληνικά';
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

export function buildKeyboardRoot() {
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
