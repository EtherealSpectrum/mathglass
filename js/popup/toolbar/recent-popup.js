import { KEYS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { render as renderMath } from '../../core/math-engine.js';
import { set } from '../../core/storage.js';
import { state, toggleFavoriteEquation, removeEquationFromHistory, clearEquationHistory } from '../settings/index.js';
import { makeCell, closePopup } from './builder.js';
import { positionPopup, notifyPopupState, requestHostAnchors, resolveAnchor } from './position.js';

let recentActiveTab = 'symbols';
let lastRecentAnchor = null;

export function setLastRecentAnchor(anchorVal) {
  lastRecentAnchor = anchorVal;
}

export function getLastRecentAnchor() {
  return lastRecentAnchor;
}

function loadOrInsertEquation(latex) {
  if (document.body.classList.contains('notepad-open')) {
    window.__insertSnippet(latex, '');
    return;
  }
  if (state.ta) {
    try { state.ta.focus({ preventScroll: true }); } catch { state.ta.focus(); }
    state.ta.value = latex;
    state.ta.setSelectionRange(latex.length, latex.length);
    window.__draftUserEdited = true;
    window.__renderPreview?.(true);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, latex);
  }
}

function renderEquationListSection(popup, title, items, favSet, allowDeleteHistory, resolvedAnchor, onReopen) {
  const label = document.createElement('div');
  label.className = 'equation-section-title';
  label.textContent = title;
  popup.appendChild(label);

  const listEl = document.createElement('div');
  listEl.className = 'equation-list';

  for (const eq of items) {
    const row = document.createElement('div');
    row.className = 'equation-item';

    const mainBtn = document.createElement('button');
    mainBtn.type = 'button';
    mainBtn.className = 'equation-item-preview';
    mainBtn.title = eq;
    try { renderMath(eq, mainBtn, { throwOnError: false, displayMode: false }); } catch { mainBtn.textContent = eq; }
    on(mainBtn, 'mousedown', e => e.preventDefault());
    on(mainBtn, 'click', e => {
      e.stopPropagation();
      loadOrInsertEquation(eq);
      $('#recent-popup')?.classList.remove('active');
      notifyPopupState();
    });

    const isFav = favSet.has(eq);
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'equation-act-btn' + (isFav ? ' is-fav' : '');
    favBtn.textContent = isFav ? '★' : '☆';
    favBtn.title = isFav ? 'Αφαίρεση από αγαπημένες' : 'Προσθήκη στις αγαπημένες';
    on(favBtn, 'mousedown', e => e.preventDefault());
    on(favBtn, 'click', e => { e.stopPropagation(); toggleFavoriteEquation(eq); onReopen(resolvedAnchor); });

    row.append(mainBtn, favBtn);
    if (allowDeleteHistory) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'equation-act-btn is-del';
      delBtn.textContent = '×';
      delBtn.title = 'Αφαίρεση';
      on(delBtn, 'mousedown', e => e.preventDefault());
      on(delBtn, 'click', e => { e.stopPropagation(); removeEquationFromHistory(eq); onReopen(resolvedAnchor); });
      row.appendChild(delBtn);
    }
    listEl.appendChild(row);
  }
  popup.appendChild(listEl);
}

/**
 * Renders and opens the Recent Symbols & Equation History popup.
 * @param {HTMLElement | { left: number } | null} [anchorOrPos]
 * @param {{ recentLeft: number | null, onPendingSyncChange?: (pending: boolean) => void }} [ctx]
 * @returns {void}
 */
export function openRecentPopup(anchorOrPos, ctx = {}) {
  const popup = $('#recent-popup');
  if (!popup) return;
  closePopup();

  const resolvedAnchor = resolveAnchor(
    anchorOrPos,
    lastRecentAnchor,
    $('#recent-toggle'),
    typeof ctx.recentLeft === 'number' ? ctx.recentLeft : Math.max(40, innerWidth - 410)
  );
  lastRecentAnchor = resolvedAnchor;
  if (window.parent !== window && typeof ctx.recentLeft !== 'number' && !anchorOrPos) {
    ctx.onPendingSyncChange?.(true);
    requestHostAnchors();
  } else {
    ctx.onPendingSyncChange?.(false);
  }

  popup.innerHTML = '';
  const header = document.createElement('div');
  header.className = 'recent-header';
  const tabs = document.createElement('div');
  tabs.className = 'recent-tabs';

  const reopen = a => openRecentPopup(a, ctx);

  const tabSym = document.createElement('button');
  tabSym.type = 'button';
  tabSym.className = 'recent-tab-btn' + (recentActiveTab === 'symbols' ? ' active' : '');
  tabSym.textContent = 'Σύμβολα';
  on(tabSym, 'mousedown', e => e.preventDefault());
  on(tabSym, 'click', e => { e.stopPropagation(); recentActiveTab = 'symbols'; reopen(resolvedAnchor); });

  const tabEq = document.createElement('button');
  tabEq.type = 'button';
  tabEq.className = 'recent-tab-btn' + (recentActiveTab === 'equations' ? ' active' : '');
  tabEq.textContent = 'Εξισώσεις';
  on(tabEq, 'mousedown', e => e.preventDefault());
  on(tabEq, 'click', e => { e.stopPropagation(); recentActiveTab = 'equations'; reopen(resolvedAnchor); });

  tabs.append(tabSym, tabEq);
  header.appendChild(tabs);

  const hasClearable = recentActiveTab === 'symbols' ? state.recent.length > 0 : state.equationHistory.length > 0;
  if (hasClearable) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'recent-clear-btn';
    clr.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
    clr.title = recentActiveTab === 'symbols' ? 'Καθαρισμός πρόσφατων συμβόλων' : 'Καθαρισμός ιστορικού εξισώσεων';
    on(clr, 'mousedown', e => e.preventDefault());
    on(clr, 'click', e => {
      e.stopPropagation();
      if (recentActiveTab === 'symbols') {
        state.recent = [];
        set(KEYS.recent, []);
      } else {
        clearEquationHistory();
      }
      reopen(resolvedAnchor);
    });
    header.appendChild(clr);
  }
  popup.appendChild(header);

  if (recentActiveTab === 'symbols') {
    if (!state.recent.length) {
      const empty = document.createElement('div');
      empty.className = 'recent-empty';
      empty.textContent = 'Κανένα πρόσφατο σύμβολο';
      popup.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'cc-popup-grid';
      grid.style.gridTemplateColumns = 'repeat(4, auto)';
      state.recent.forEach(it => grid.appendChild(makeCell(it, true)));
      popup.appendChild(grid);
    }
  } else {
    const curVal = (state.ta?.value || '').trim();
    const favSet = new Set(state.favoriteEquations);
    const saveBar = document.createElement('div');
    saveBar.className = 'equation-save-bar';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'equation-save-current-btn';
    const curIsFav = Boolean(curVal && favSet.has(curVal));
    saveBtn.textContent = curIsFav ? '★ Ήδη στις Αγαπημένες' : '☆ Αποθήκευση τρέχουσας εξίσωσης';
    saveBtn.disabled = !curVal;
    on(saveBtn, 'mousedown', e => e.preventDefault());
    on(saveBtn, 'click', e => {
      e.stopPropagation();
      if (curVal) { toggleFavoriteEquation(curVal); reopen(resolvedAnchor); }
    });
    saveBar.appendChild(saveBtn);
    popup.appendChild(saveBar);

    const favs = state.favoriteEquations;
    const hist = state.equationHistory.filter(eq => !favSet.has(eq));
    if (!favs.length && !hist.length) {
      const empty = document.createElement('div');
      empty.className = 'recent-empty';
      empty.textContent = 'Δεν υπάρχουν αποθηκευμένες εξισώσεις ακόμη. Αντιγράψτε, εισάγετε ή πατήστε ☆.';
      popup.appendChild(empty);
    } else {
      if (favs.length) renderEquationListSection(popup, 'Αγαπημένες', favs, favSet, false, resolvedAnchor, reopen);
      if (hist.length) renderEquationListSection(popup, 'Πρόσφατες Εξισώσεις', hist, favSet, true, resolvedAnchor, reopen);
    }
  }

  positionPopup(popup, resolvedAnchor);
  notifyPopupState();
}
