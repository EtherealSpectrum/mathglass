import { $, on } from '../../core/dom.js';
import { syncDesktopVisualState } from '../settings/adaptive-theme.js';

let editorPanelReaderFsActive = false;

const READER_ENTER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
const READER_EXIT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';

/**
 * Returns the active Editor view mode (`'split'` or `'reader'`).
 * @returns {'split' | 'reader'}
 */
export function getEditorViewMode() {
  return document.body.classList.contains('editor-reader-mode') ? 'reader' : 'split';
}

function updateReaderButton(inReader) {
  const readerBtn = $('#editor-reader-btn');
  if (!readerBtn) return;
  readerBtn.classList.toggle('active', inReader);
  readerBtn.setAttribute('aria-pressed', String(inReader));
  readerBtn.setAttribute('aria-label', inReader ? 'Έξοδος από Λειτουργία Ανάγνωσης' : 'Λειτουργία Ανάγνωσης');
  readerBtn.innerHTML = inReader ? READER_EXIT_ICON : READER_ENTER_ICON;
  readerBtn.title = inReader ? 'Έξοδος (Alt+F)' : 'Ανάγνωση (Alt+F)';
}

/**
 * Switches Editor preview between `'split'` (editor + live preview) and `'reader'` (fullscreen preview).
 *
 * @param {'split' | 'reader'} mode
 * @param {{ silentFocus?: boolean, skipRender?: boolean }} [opts]
 * @returns {void}
 */
export function setEditorViewMode(mode, opts = {}) {
  const target = mode === 'reader' ? 'reader' : 'split';
  const inReader = target === 'reader';

  document.body.classList.toggle('editor-reader-mode', inReader);
  if (inReader) {
    $('#settings-popup')?.classList.remove('active');
    $('#recent-popup')?.classList.remove('active');
    $('#mg-snap-flyout')?.classList.remove('open');
    document.querySelectorAll('.export-menu.active, .phpbb-dropdown-menu.active').forEach(m => m.classList.remove('active'));
    window.__closeLayoutPickers?.();
  }
  syncDesktopVisualState();
  updateReaderButton(inReader);

  if (!opts.skipRender) {
    requestAnimationFrame(() => {
      const ta = $('#latex-input');
      if (target === 'split' && !opts.silentFocus && ta) {
        try { ta.focus({ preventScroll: true }); } catch { try { ta.focus(); } catch { } }
      }
      window.__renderPreview?.(false);
      window.__refreshLatexCaret?.(false);
    });
  }

  const wantPanelFs = inReader;
  if (window.parent !== window && wantPanelFs !== editorPanelReaderFsActive) {
    editorPanelReaderFsActive = wantPanelFs;
    try { window.parent.postMessage({ type: 'latex-panel-reader-mode', active: wantPanelFs }, '*'); } catch { }
  }
  window.__notifyPanelPopupState?.();
}

/**
 * Initializes Editor Split <-> Reader view mode switching and `#editor-reader-btn` bindings.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initEditorViewMode(ac) {
  const sig = ac.signal;

  window.__suspendEditorViewModeForNotepad = (opts = {}) => {
    document.body.classList.remove('editor-reader-mode');
    updateReaderButton(false);
    if (editorPanelReaderFsActive && !opts.keepPanelFs && window.parent !== window) {
      editorPanelReaderFsActive = false;
      try { window.parent.postMessage({ type: 'latex-panel-reader-mode', active: false }, '*'); } catch { }
    } else if (opts.keepPanelFs) {
      editorPanelReaderFsActive = false;
    }
  };
  window.__getEditorViewMode = getEditorViewMode;
  window.__setEditorViewMode = setEditorViewMode;
  window.__toggleEditorReaderMode = next => {
    const enter = typeof next === 'boolean' ? next : getEditorViewMode() !== 'reader';
    setEditorViewMode(enter ? 'reader' : 'split');
  };

  const readerBtn = $('#editor-reader-btn');
  if (readerBtn) {
    on(readerBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(readerBtn, 'click', () => window.__toggleEditorReaderMode?.(), false, sig);
  }
}
