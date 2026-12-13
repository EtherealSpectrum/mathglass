import { $, on } from '../../core/dom.js';
import { render as renderMath, resolveItemForEngine } from '../../core/math-engine.js';
import {
  normalizeSearchStr,
  extractPrimaryCommands,
  buildAliasList,
  scoreTextMatch,
} from '../../core/latex-search.js';
import { state } from '../settings/index.js';
import { TOOLBAR_DATASETS, closePopup, handleToolbarItem } from './builder.js';

let searchIndexCache = null;
let searchResultsItems = [];
let searchSelectedIdx = 0;

/**
 * Invalidates the cached cross-dataset symbol search index.
 * @returns {void}
 */
export function clearSearchIndexCache() {
  searchIndexCache = null;
}

function getSymbolSearchIndex() {
  if (searchIndexCache) return searchIndexCache;
  const list = [];
  const byKey = new Map();
  const dsEntries = [
    ['advanced', TOOLBAR_DATASETS.advanced],
    ['basic', TOOLBAR_DATASETS.basic],
    ['stem', TOOLBAR_DATASETS.stem],
  ];

  for (const [dsKey, dsFn] of dsEntries) {
    const groupsList = dsFn() || [];
    for (const tb of groupsList) {
      for (const grp of tb.groups || []) {
        for (const rawItem of grp.items || []) {
          const item = resolveItemForEngine(rawItem);
          const sigKey = `${item.action || ''}|${item.matrixType || ''}|${(item.before || '').trim()}|${(item.after || '').trim()}|${item.label || ''}`;
          const cmds = extractPrimaryCommands(item);
          const cmdsNorm = cmds.map(c => normalizeSearchStr(c));
          const aliasesNorm = buildAliasList(item, grp.id, grp.title);
          const titleNorm = normalizeSearchStr(item.title || item.label || '');
          const groupNorm = normalizeSearchStr(grp.title || '');
          const rawFields = normalizeSearchStr([
            item.title, item.before, item.after, item.render, item.label, grp.title, item.id,
          ].filter(Boolean).join(' '));

          const existing = byKey.get(sigKey);
          if (existing) {
            existing.datasets.add(dsKey);
            if (grp.title && !existing.groupTitles.includes(grp.title)) {
              existing.groupTitles.push(grp.title);
              existing.groupNorm = normalizeSearchStr(existing.groupTitles.join(' '));
            }
            if (aliasesNorm) {
              existing.aliasesNorm = `${existing.aliasesNorm} ${aliasesNorm}`.trim();
              existing.aliasWords = existing.aliasesNorm.split(/\s+/).filter(Boolean);
            }
            existing.hay = `${existing.hay} ${rawFields} ${aliasesNorm}`.trim();
            continue;
          }

          const recentKey = item.id || item.title || item.render || '';
          const entry = {
            item,
            groupTitle: grp.title || '',
            groupTitles: grp.title ? [grp.title] : [],
            datasets: new Set([dsKey]),
            recentKey,
            cmdsNorm,
            primaryCmdLen: cmdsNorm[0] ? cmdsNorm[0].length : 12,
            titleNorm,
            titleWords: titleNorm.split(/[\s/(),]+/).filter(Boolean),
            aliasesNorm,
            aliasWords: aliasesNorm.split(/\s+/).filter(Boolean),
            groupNorm,
            hay: `${rawFields} ${aliasesNorm}`.trim(),
          };
          byKey.set(sigKey, entry);
          list.push(entry);
        }
      }
    }
  }
  searchIndexCache = list;
  return list;
}

/**
 * Renders filtered KaTeX symbol search matches into `#toolbar-search-results`.
 * @param {string} query
 * @returns {void}
 */
export function renderSymbolSearchResults(query) {
  const resultsEl = $('#toolbar-search-results');
  if (!resultsEl) return;
  const rawNorm = normalizeSearchStr(query);
  const terms = rawNorm.split(/\s+/).filter(Boolean);
  const index = getSymbolSearchIndex();

  const recentMap = new Map();
  (state.recent || []).forEach((it, idx) => {
    const k = it.id || it.title || it.render || '';
    if (k && !recentMap.has(k)) recentMap.set(k, idx);
  });

  let matches;
  if (terms.length === 0) {
    const recents = [];
    const seenRecent = new Set();
    for (const r of state.recent || []) {
      const k = r.id || r.title || r.render || '';
      if (!k || seenRecent.has(k)) continue;
      const found = index.find(e => e.recentKey === k);
      if (found) {
        seenRecent.add(k);
        recents.push(found);
      }
    }
    const defaults = index.filter(e => !seenRecent.has(e.recentKey));
    matches = [...recents, ...defaults].slice(0, 20);
  } else {
    const scored = [];
    for (const entry of index) {
      const s = scoreTextMatch(entry, terms, rawNorm, { activeDataset: state.dataset, recentMap });
      if (s > 0) scored.push({ entry, score: s });
    }
    scored.sort((a, b) => b.score - a.score);
    matches = scored.slice(0, 28).map(x => x.entry);
  }

  searchResultsItems = matches.map(m => m.item);
  searchSelectedIdx = 0;

  if (!matches.length) {
    resultsEl.innerHTML = '<div class="toolbar-search-empty">Δεν βρέθηκαν αντίστοιχα σύμβολα LaTeX.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  matches.forEach((entry, idx) => {
    const item = resolveItemForEngine(entry.item);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toolbar-search-item' + (idx === 0 ? ' is-selected' : '');
    const cmdHint = item.before ? ` · ${item.before}${item.after || ''}` : '';
    btn.title = `${item.title || item.before || ''} (${entry.groupTitles?.join(' / ') || entry.groupTitle})${cmdHint}`;

    const symSpan = document.createElement('span');
    symSpan.className = 'toolbar-search-sym';
    if (item.render) {
      try { renderMath(item.render, symSpan, { throwOnError: false, displayMode: false, symbolAtlas: true }); } catch { symSpan.textContent = item.label || item.before || '?'; }
    } else {
      symSpan.textContent = item.label || item.before || '?';
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'toolbar-search-label';
    labelSpan.textContent = item.title || item.before || '';
    btn.append(symSpan, labelSpan);
    on(btn, 'mousedown', e => e.preventDefault());
    on(btn, 'click', e => {
      e.stopPropagation();
      handleToolbarItem(item);
      closeSymbolSearch(true);
    });
    frag.appendChild(btn);
  });
  resultsEl.replaceChildren(frag);
}

/**
 * Opens the inline KaTeX symbol search bar and focuses its input.
 * @returns {void}
 */
export function openSymbolSearch() {
  const bar = $('#toolbar-search-bar');
  const inp = $('#toolbar-search-input');
  if (!bar || !inp) return;
  closePopup();
  bar.classList.add('active');
  $('#toolbar-search-btn')?.classList.add('active');
  $('#toolbar-search-btn')?.setAttribute('aria-expanded', 'true');
  renderSymbolSearchResults(inp.value);
  requestAnimationFrame(() => {
    try { inp.focus({ preventScroll: true }); } catch { inp.focus(); }
    inp.select();
  });
  window.__reportNaturalSize?.(40);
}

/**
 * Closes the KaTeX symbol search bar and optionally restores focus to the active editor.
 * @param {boolean} [refocusEditor=false]
 * @returns {void}
 */
export function closeSymbolSearch(refocusEditor = false) {
  const bar = $('#toolbar-search-bar');
  if (!bar || !bar.classList.contains('active')) return;
  bar.classList.remove('active');
  $('#toolbar-search-btn')?.classList.remove('active');
  $('#toolbar-search-btn')?.setAttribute('aria-expanded', 'false');
  window.__reportNaturalSize?.(40);
  if (refocusEditor) window.__focusActiveEditor?.();
}

/**
 * Toggles the KaTeX symbol search bar visibility.
 * @returns {void}
 */
export function toggleSymbolSearch() {
  const bar = $('#toolbar-search-bar');
  if (!bar) return;
  if (bar.classList.contains('active')) closeSymbolSearch(true);
  else openSymbolSearch();
}

/**
 * Binds input, keyboard navigation, clear, and close handlers for the symbol search bar.
 * @param {AbortSignal} sig
 * @returns {void}
 */
export function bindSearchEvents(sig) {
  const sInput = $('#toolbar-search-input');
  const sClear = $('#toolbar-search-clear');
  const sClose = $('#toolbar-search-close');
  if (sInput) {
    on(sInput, 'input', () => renderSymbolSearchResults(sInput.value), false, sig);
    on(sInput, 'keydown', e => {
      const resultsEl = $('#toolbar-search-results');
      const count = searchResultsItems.length;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeSymbolSearch(true);
        return;
      }
      if (!count) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        searchSelectedIdx = (searchSelectedIdx + 1) % count;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        searchSelectedIdx = (searchSelectedIdx - 1 + count) % count;
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const item = searchResultsItems[searchSelectedIdx];
        if (item) {
          handleToolbarItem(item);
          closeSymbolSearch(true);
        }
        return;
      } else {
        return;
      }
      if (resultsEl) {
        const btns = resultsEl.querySelectorAll('.toolbar-search-item');
        btns.forEach((b, i) => b.classList.toggle('is-selected', i === searchSelectedIdx));
        btns[searchSelectedIdx]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }, false, sig);
  }
  if (sClear && sInput) {
    on(sClear, 'mousedown', e => e.preventDefault(), false, sig);
    on(sClear, 'click', e => { e.stopPropagation(); sInput.value = ''; renderSymbolSearchResults(''); sInput.focus(); }, false, sig);
  }
  if (sClose) {
    on(sClose, 'mousedown', e => e.preventDefault(), false, sig);
    on(sClose, 'click', e => { e.stopPropagation(); closeSymbolSearch(true); }, false, sig);
  }
}

if (typeof window !== 'undefined') {
  window.__refreshSymbolSearch = () => {
    const bar = $('#toolbar-search-bar');
    if (bar?.classList?.contains('active')) {
      renderSymbolSearchResults($('#toolbar-search-input')?.value || '');
    }
  };
}
