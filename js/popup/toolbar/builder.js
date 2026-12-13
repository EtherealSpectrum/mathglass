import { LIMITS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { render as renderMath, getEngine, resolveItemForEngine } from '../../core/math-engine.js';
import { set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { positionPopup } from './position.js';

export const TOOLBAR_DATASETS = {
  basic:    () => window.TOOLBARS_BASIC_MATH || [],
  advanced: () => window.TOOLBARS_ADVANCED_MATH || [],
  stem:     () => window.TOOLBARS_STEM_SCIENCE || [],
};

let openPanelId = null;
let hoverTimer = null;
let openHoverTimer = null;
let anchor = null;
let openTriggerBtn = null;
let openedByTap = false;
let lastTouchAt = 0;
const popupGridCache = new Map();
let hooks = { onCloseAll: null, onRefreshRecent: null, onToggleSearch: null };

function markTouchInteraction() {
  lastTouchAt = Date.now();
}

function isRecentTouchInteraction() {
  return Date.now() - lastTouchAt < 700;
}

/**
 * Registers cross-module UI hooks for popup closing, recent refresh, and search trigger.
 * @param {{ onCloseAll?: () => void, onRefreshRecent?: () => void, onToggleSearch?: () => void }} nextHooks
 * @returns {void}
 */
export function registerToolbarHooks(nextHooks = {}) {
  hooks = { ...hooks, ...nextHooks };
}

const persistRecent = (() => {
  let id = null;
  return () => {
    clearTimeout(id);
    id = setTimeout(() => set('latex_recent_symbols', state.recent), 300);
  };
})();

function addToRecent(item) {
  const id = item.id || item.title || item.render || '';
  state.recent = state.recent.filter(i => (i.id || i.title || i.render || '') !== id);
  state.recent.unshift({ id, ...item });
  if (state.recent.length > LIMITS.recentMax) state.recent.pop();
  persistRecent();
}

/**
 * Closes the active symbol-group popup (`#panel-popup`) and resets expanded states.
 * @returns {void}
 */
export function closePopup() {
  clearTimeout(hoverTimer);
  clearTimeout(openHoverTimer);
  openHoverTimer = null;
  const p = $('#panel-popup');
  if (p) p.classList.remove('active');
  if (anchor?.classList) anchor.classList.remove('popup-open');
  if (openTriggerBtn?.setAttribute) openTriggerBtn.setAttribute('aria-expanded', 'false');
  openPanelId = null;
  anchor = null;
  openTriggerBtn = null;
  openedByTap = false;
}

const scheduleClose = () => {
  clearTimeout(openHoverTimer);
  openHoverTimer = null;
  if (openedByTap || isRecentTouchInteraction()) return;
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(closePopup, 180);
};

/**
 * Executes a toolbar symbol item insertion or matrix modal trigger.
 * @param {object} item
 * @returns {void}
 */
export function handleToolbarItem(item) {
  const resolved = resolveItemForEngine(item);
  if (resolved.action === 'matrix-builder') {
    window.__openMatrixBuilder(resolved.matrixType || 'matrix');
    hooks.onCloseAll?.();
    return;
  }
  if (resolved.action === 'monotonicity-builder') {
    window.__openMonotonicityBuilder?.();
    hooks.onCloseAll?.();
    return;
  }
  window.__insertSnippet(resolved.before || '', resolved.after || '');
  addToRecent(resolved);
  closePopup();
  hooks.onRefreshRecent?.();
}

/**
 * Creates a rendered math button cell for a toolbar symbol or recent popup item.
 * @param {object} item
 * @param {boolean} clickable
 * @returns {HTMLButtonElement}
 */
export function makeCell(item, clickable) {
  const resolved = resolveItemForEngine(item);
  const c = document.createElement('button');
  c.type = 'button';
  c.className = 'cc-cell';
  if (resolved.title) {
    c.title = resolved.action === 'matrix-builder' && !resolved.title.includes('Alt+M')
      ? `${resolved.title} (Alt+M)`
      : resolved.title;
  }
  if (resolved.render) {
    try { renderMath(resolved.render, c, { throwOnError: false, displayMode: false, symbolAtlas: true }); } catch { c.textContent = resolved.label || '?'; }
  } else {
    c.textContent = resolved.label || '?';
    if (!resolved.label) c.classList.add('cc-cell-text');
  }
  c.addEventListener('mousedown', e => e.preventDefault());
  if (clickable) {
    c.addEventListener('click', e => {
      e.stopPropagation();
      handleToolbarItem(resolved);
    });
  }
  return c;
}

export function openGroupPopup(group, panelEl, items, options = {}) {
  const { viaTap = false, triggerEl = null } = options;
  const popup = $('#panel-popup');
  if (!popup) return false;
  const isAlreadyOpen = openPanelId === group.id && popup.classList.contains('active');
  if (isAlreadyOpen) {
    if (viaTap) {
      closePopup();
      return false;
    }
    return true;
  }

  if (anchor && anchor !== panelEl && anchor.classList) anchor.classList.remove('popup-open');
  if (openTriggerBtn && openTriggerBtn !== triggerEl && openTriggerBtn.setAttribute) {
    openTriggerBtn.setAttribute('aria-expanded', 'false');
  }

  openPanelId = group.id;
  openedByTap = Boolean(viaTap);
  const cols = Math.max(3, Math.round(Math.max(4, Math.min(8, group.previewCols * 2)) / Math.max(1, state.toolbarScale)));
  const cacheKey = `${getEngine()}:${state.dataset}:${group.id}:${cols}:${state.toolbarScale}`;
  let grid = popupGridCache.get(cacheKey);
  if (!grid) {
    grid = document.createElement('div');
    grid.className = 'cc-popup-grid';
    grid.style.gridTemplateColumns = `repeat(${cols}, auto)`;
    const frag = document.createDocumentFragment();
    items.forEach(it => frag.appendChild(makeCell(it, true)));
    grid.appendChild(frag);
    popupGridCache.set(cacheKey, grid);
  }
  popup.replaceChildren(grid);
  anchor = panelEl;
  openTriggerBtn = triggerEl || panelEl?.querySelector?.('.cc-chevron') || null;
  if (panelEl?.classList) panelEl.classList.add('popup-open');
  if (openTriggerBtn?.setAttribute) openTriggerBtn.setAttribute('aria-expanded', 'true');
  positionPopup(popup, panelEl);
  popup.onmouseenter = () => clearTimeout(hoverTimer);
  popup.onmouseleave = scheduleClose;
  return true;
}

export function createPanel(group) {
  const panel = document.createElement('div');
  panel.className = 'cc-panel';
  panel.title = group.title;
  const prev = document.createElement('div');
  prev.className = 'cc-panel-preview';
  prev.style.setProperty('--preview-cols', group.previewCols);
  const limit = group.previewCols * (group.previewRows || 2);
  const rest = group.items.slice(limit);
  group.items.slice(0, limit).forEach(it => prev.appendChild(makeCell(it, true)));
  panel.appendChild(prev);

  let chevronBtn = null;
  if (rest.length) {
    panel.classList.add('has-more');
    chevronBtn = document.createElement('button');
    chevronBtn.type = 'button';
    chevronBtn.className = 'cc-chevron';
    chevronBtn.textContent = '▼';
    chevronBtn.setAttribute('aria-haspopup', 'true');
    chevronBtn.setAttribute('aria-expanded', 'false');
    chevronBtn.setAttribute('aria-label', `Περισσότερα σύμβολα: ${group.title}`);
    chevronBtn.title = `Άνοιγμα υποκατηγορίας (${group.title})`;
    on(chevronBtn, 'mousedown', e => e.preventDefault());
    on(chevronBtn, 'pointerdown', e => {
      if (e.pointerType === 'touch') markTouchInteraction();
    });
    on(chevronBtn, 'click', e => {
      e.stopPropagation();
      clearTimeout(hoverTimer);
      clearTimeout(openHoverTimer);
      openGroupPopup(group, panel, rest, { viaTap: true, triggerEl: chevronBtn });
    });
    panel.appendChild(chevronBtn);
  }

  on(panel, 'pointerdown', e => {
    if (e.pointerType === 'touch') markTouchInteraction();
  });
  on(panel, 'touchstart', markTouchInteraction, { passive: true });
  on(panel, 'click', e => {
    if (!rest.length) return;
    if (e.target.closest?.('.cc-cell') || e.target.closest?.('.cc-chevron')) return;
    e.stopPropagation();
    clearTimeout(hoverTimer);
    clearTimeout(openHoverTimer);
    openGroupPopup(group, panel, rest, { viaTap: true, triggerEl: chevronBtn });
  });
  on(panel, 'mouseenter', () => {
    if (isRecentTouchInteraction()) return;
    clearTimeout(hoverTimer);
    clearTimeout(openHoverTimer);
    if (rest.length) {
      const delay = openPanelId ? 45 : 75;
      openHoverTimer = setTimeout(() => {
        openHoverTimer = null;
        openGroupPopup(group, panel, rest, { viaTap: false, triggerEl: chevronBtn });
      }, delay);
    } else if (!openedByTap) {
      closePopup();
    }
  });
  on(panel, 'mouseleave', scheduleClose);
  return panel;
}

function makeToolbarSearchButton() {
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'toolbar-search-btn';
  b.className = 'cc-search-trigger';
  b.title = 'Αναζήτηση συμβόλων LaTeX (Alt+/ ή Ctrl+Shift+F)';
  b.setAttribute('aria-label', 'Αναζήτηση συμβόλων LaTeX');
  b.setAttribute('aria-expanded', String(Boolean($('#toolbar-search-bar')?.classList.contains('active'))));
  b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
  on(b, 'mousedown', e => e.preventDefault());
  on(b, 'click', e => { e.stopPropagation(); hooks.onToggleSearch?.(); });
  return b;
}

/**
 * Builds the two KaTeX symbol toolbar rows from the currently selected dataset.
 * @param {() => void} [onBuilt]
 * @returns {void}
 */
export function build(onBuilt) {
  const r1 = $('#toolbar-row-1');
  const r2 = $('#toolbar-row-2');
  if (!r1 || !r2) return;
  popupGridCache.clear();
  onBuilt?.();

  const dataset = TOOLBAR_DATASETS[state.dataset] || TOOLBAR_DATASETS.advanced;
  const toolbars = dataset();
  if (!toolbars || toolbars.length === 0) {
    r1.replaceChildren();
    r2.replaceChildren();
    return;
  }

  const frag1 = document.createDocumentFragment();
  const frag2 = document.createDocumentFragment();
  frag1.appendChild(makeToolbarSearchButton());
  const firstDivider = document.createElement('div');
  firstDivider.className = 'cc-vline';
  frag1.appendChild(firstDivider);

  toolbars.forEach(tb => {
    const frag = tb.row === 1 ? frag1 : frag2;
    tb.groups.forEach((g, i) => {
      frag.appendChild(createPanel(g));
      if (i < tb.groups.length - 1) {
        const v = document.createElement('div');
        v.className = 'cc-vline';
        frag.appendChild(v);
      }
    });
  });

  r1.replaceChildren(frag1);
  r2.replaceChildren(frag2);

  [r1, r2].forEach(row => {
    if (row.dataset.wheel) return;
    row.dataset.wheel = '1';
    on(row, 'wheel', e => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const before = row.scrollLeft;
      row.scrollLeft += e.deltaY;
      if (row.scrollLeft !== before) e.preventDefault();
    }, { passive: false });
    on(row, 'scroll', () => {
      if (anchor && $('#panel-popup')?.classList.contains('active')) positionPopup($('#panel-popup'), anchor);
    }, { passive: true });
  });
}
