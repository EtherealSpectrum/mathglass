import { KEYS, MSG } from '../../core/constants.js';
import { $, clamp, on } from '../../core/dom.js';
import { mirrorGet } from '../../core/storage.js';
import { npState } from './state.js';
import { syncDesktopVisualState } from '../settings/adaptive-theme.js';
import { updateNotepadEditorCaret } from './caret-overlay.js';

let lastSavedViewMode = 'split';
let panelReaderFsActive = false;

/**
 * Notifies parent frame (extension panel host) of popup/notepad state changes.
 * @returns {void}
 */
export function notifyState() {
  if (window.parent === window) return;
  try {
    window.parent.postMessage({
      type: MSG.PANEL_POPUP_STATE,
      settingsOpen: Boolean($('#settings-popup')?.classList.contains('active')),
      recentOpen: Boolean($('#recent-popup')?.classList.contains('active')),
      notepadOpen: npState.notepadOpen,
      notepadViewMode: getNotepadViewMode(),
      editorViewMode: window.__getEditorViewMode?.() || (document.body.classList.contains('editor-reader-mode') ? 'reader' : 'split'),
    }, '*');
  } catch { }
}

/**
 * Returns the active Notepad view mode (`'split'` or `'reader'`).
 * @returns {'split' | 'reader'}
 */
export function getNotepadViewMode() {
  return document.body.classList.contains('notepad-reader-mode') ? 'reader' : 'split';
}

/**
 * Applies saved CSS variables for Notepad preview width and height within viewport limits.
 * @param {number} [explicitW]
 * @param {number} [explicitH]
 * @returns {void}
 */
export function applySavedNotepadDimensions(explicitW, explicitH) {
  const bodyEl = $('.notepad-body');
  const w = typeof explicitW === 'number' ? explicitW : mirrorGet(KEYS.notepadWidth, 'num');
  if (typeof w === 'number' && w >= 120) {
    const maxW = Math.max(160, (bodyEl?.clientWidth || innerWidth) - 150);
    document.documentElement.style.setProperty('--notepad-preview-width', clamp(Math.round(w), 140, maxW) + 'px');
  }
  const bh = typeof explicitH === 'number' ? explicitH : mirrorGet(KEYS.notepadBottomHeight, 'num');
  if (typeof bh === 'number' && bh >= 100) {
    const maxH = Math.max(140, (bodyEl?.clientHeight || innerHeight) - 120);
    document.documentElement.style.setProperty('--notepad-bottom-height', clamp(Math.round(bh), 110, maxH) + 'px');
  }
}

function updateCounter(ta, counterEl) {
  if (!ta || !counterEl) return;
  const val = ta.value || '';
  const trimmed = val.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  counterEl.textContent = `${words} λέξεις · ${val.length} χαρακτήρες`;
}

const READER_ENTER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
const READER_EXIT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';

/**
 * Switches Notepad between `'split'` (editor + live preview) and `'reader'` (full preview).
 *
 * @param {'split' | 'reader'} mode
 * @param {{ silentFocus?: boolean }} [opts]
 * @returns {void}
 */
export function setNotepadViewMode(mode, opts = {}) {
  const target = mode === 'reader' ? 'reader' : 'split';
  if (target === 'split') lastSavedViewMode = 'split';

  document.body.classList.toggle('notepad-reader-mode', target === 'reader');
  document.body.classList.remove('notepad-reader-edit');
  if (target === 'reader') {
    $('#settings-popup')?.classList.remove('active');
    $('#recent-popup')?.classList.remove('active');
    $('#mg-snap-flyout')?.classList.remove('open');
  }
  syncDesktopVisualState();

  const readerBtn = $('#notepad-reader-btn');
  if (readerBtn) {
    const inReader = target === 'reader';
    readerBtn.classList.toggle('active', inReader);
    readerBtn.setAttribute('aria-pressed', String(inReader));
    readerBtn.setAttribute('aria-label', inReader ? 'Έξοδος από Λειτουργία Ανάγνωσης' : 'Λειτουργία Ανάγνωσης');
    readerBtn.innerHTML = inReader ? READER_EXIT_ICON : READER_ENTER_ICON;
    readerBtn.title = inReader ? 'Έξοδος (Alt+F)' : 'Ανάγνωση (Alt+F)';
  }

  requestAnimationFrame(() => {
    const ta = $('#notepad-input');
    if (target === 'split' && !opts.silentFocus && ta) {
      try { ta.focus({ preventScroll: true }); } catch { try { ta.focus(); } catch { } }
    }
    window.__refreshSyntaxHighlight?.();
    window.__renderHybridPreview?.(true, false);
    updateNotepadEditorCaret(false);
  });

  const wantPanelFs = target === 'reader';
  if (window.parent !== window && wantPanelFs !== panelReaderFsActive) {
    panelReaderFsActive = wantPanelFs;
    try { window.parent.postMessage({ type: 'latex-panel-reader-mode', active: wantPanelFs }, '*'); } catch { }
  }
  notifyState();
}

/**
 * Initializes Notepad counter, footer focus protection, and Split <-> Reader view mode switching.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initViewMode(ac) {
  const sig = ac.signal;
  const ta = $('#notepad-input');
  const counterEl = $('#notepad-counter');
  if (ta && counterEl) {
    const sync = () => { updateCounter(ta, counterEl); updateNotepadEditorCaret(false); };
    on(ta, 'input', sync, false, sig);
    window.__refreshNotepadCounter = sync;
    sync();
  }

  const npFooter = $('.notepad-footer');
  if (npFooter) on(npFooter, 'mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }, false, sig);

  window.__notifyPanelPopupState = notifyState;
  window.__getLastNotepadViewMode = () => lastSavedViewMode;
  window.__suspendNotepadViewModeForEditor = () => {
    lastSavedViewMode = 'split';
    const rb = $('#notepad-reader-btn');
    if (rb) {
      rb.classList.remove('active');
      rb.setAttribute('aria-pressed', 'false');
      rb.setAttribute('aria-label', 'Λειτουργία Ανάγνωσης');
      rb.innerHTML = READER_ENTER_ICON;
      rb.title = 'Ανάγνωση (Alt+F)';
    }
    if (panelReaderFsActive && window.parent !== window) {
      panelReaderFsActive = false;
      try { window.parent.postMessage({ type: 'latex-panel-reader-mode', active: false }, '*'); } catch { }
    }
  };
  window.__getNotepadViewMode = getNotepadViewMode;
  window.__setNotepadViewMode = setNotepadViewMode;
  window.__toggleNotepadReaderMode = next => {
    const enter = typeof next === 'boolean' ? next : getNotepadViewMode() !== 'reader';
    setNotepadViewMode(enter ? 'reader' : 'split');
  };

  const readerBtn = $('#notepad-reader-btn');
  if (readerBtn) {
    on(readerBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(readerBtn, 'click', () => window.__toggleNotepadReaderMode?.(), false, sig);
  }
}
