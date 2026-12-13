// Public API του actions module — re-export όλων των δημόσιων συναρτήσεων.
//
// Δομή:
//   1. Imports (για το init() παρακάτω)
//   2. Re-exports (public API)
//   3. init() — δένει όλα τα event listeners

// ─── Imports για το init() ──────────────────────────────────────────────────
import { KEYS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import { set } from '../../core/storage.js';
import { state, recordEquationHistory } from '../settings/index.js';
import { wrappedCode } from './wrap.js';
import { copyText } from './clipboard.js';
import { insertTextToPage } from './insert.js';
import { runExport } from './export-runners.js';
import { showErrorToast } from './shared.js';
import {
  SCALED_EXPORT_FORMATS,
  initExportFontModal,
  openExportFontModal,
} from './export-font/index.js';

// ─── Re-exports (public API) ────────────────────────────────────────────────
export { wrappedCode } from './wrap.js';
export { copyText } from './clipboard.js';
export { insertTextToPage } from './insert.js';
export { runExport } from './export-runners.js';

export {
  feedback,
  showErrorToast,
  triggerDownload,
  blobToDataUrl,
} from './shared.js';

export {
  getInlineKatexCss,
  mountExportStyleTag,
  PHPBB_EXPORT_CSS,
} from './export-css.js';

export {
  convertBbcodeChunkToMarkdown,
  convertNotepadToMarkdown,
  escapeLatexText,
  convertNotepadToLatex,
  buildEditorLatexDocument,
} from './export-text.js';

export {
  exportCanvas,
  buildExportContainer,
  prepareExportImages,
  waitForImgElement,
  fetchExternalImageAsDataUrl,
  fitOverflowingExportBlocks,
  getAvailableBlockWidth,
  resampleCanvasToDimensions,
  isDarkHexColor,
} from './export-canvas.js';

// ─── init() — δένει όλα τα event listeners ──────────────────────────────────
export function init(ac) {
  const sig = ac.signal;

  const editorClearBtn = $('#editor-clear-btn');
  if (editorClearBtn) {
    let clearTimer = null;
    const resetClear = () => {
      clearTimeout(clearTimer);
      editorClearBtn.dataset.confirm = '';
      editorClearBtn.classList.remove('confirming');
      editorClearBtn.textContent = 'Εκκαθάριση';
    };
    sig?.addEventListener('abort', () => clearTimeout(clearTimer), { once: true });
    on(editorClearBtn, 'click', () => {
      const ta = state.ta;
      if (!ta || !ta.value) return;
      if (editorClearBtn.dataset.confirm !== '1') {
        editorClearBtn.dataset.confirm = '1';
        editorClearBtn.classList.add('confirming');
        editorClearBtn.textContent = 'Σίγουρα;';
        clearTimer = setTimeout(resetClear, 3000);
        return;
      }
      resetClear();
      try { ta.focus({ preventScroll: true }); } catch { try { ta.focus(); } catch { } }
      replaceRangePreservingUndo(ta, 0, ta.value.length, '', 0, 0);
      window.__draftUserEdited = true;
      window.__closeLatexAutocomplete?.();
      window.__renderPreview?.(false);
      window.__refreshSyntaxHighlight?.();
      window.__refreshLatexCaret?.(true);
      set(KEYS.draft, '');
    }, false, sig);
  }

  on($('#copy-btn'), 'click', function () {
    if (state.ta?.value?.trim()) recordEquationHistory(state.ta.value);
    copyText(wrappedCode(), this);
  }, false, sig);

  on($('#insert-btn'), 'click', function () {
    if (state.ta?.value?.trim()) recordEquationHistory(state.ta.value);
    insertTextToPage(wrappedCode(), this);
  }, false, sig);

  initExportFontModal(sig);

  const menuTriggers = new Map();

  const positionExportMenu = (btn, menu) => {
    if (!btn || !menu || !menu.classList.contains('active')) return;
    const rect = btn.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) {
      menu.classList.remove('active');
      return;
    }

    const vw = window.innerWidth || document.documentElement.clientWidth || 360;
    const vh = window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 480;
    const vpTop = window.visualViewport?.offsetTop || 0;
    const margin = 8;
    const gap = 6;
    const prevScrollTop = menu.scrollTop;

    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.maxWidth = Math.max(160, Math.floor(vw - margin * 2)) + 'px';

    const spaceAbove = Math.max(0, rect.top - (vpTop + margin) - gap);
    const spaceBelow = Math.max(0, (vpTop + vh) - rect.bottom - margin - gap);
    const openAbove = spaceAbove >= 140 || spaceAbove >= spaceBelow;
    const availH = Math.max(84, Math.floor(openAbove ? spaceAbove : spaceBelow));
    menu.style.maxHeight = Math.min(360, availH) + 'px';

    const mRect = menu.getBoundingClientRect();
    const minLeft = margin;
    const maxLeft = Math.max(margin, vw - mRect.width - margin);
    const left = Math.max(minLeft, Math.min(maxLeft, rect.right - mRect.width));

    let top;
    if (openAbove) {
      top = Math.max(vpTop + margin, rect.top - gap - mRect.height);
    } else {
      top = Math.min((vpTop + vh) - mRect.height - margin, Math.max(vpTop + margin, rect.bottom + gap));
    }

    menu.style.left = Math.round(left) + 'px';
    menu.style.top = Math.round(top) + 'px';
    menu.scrollTop = prevScrollTop;
  };

  const repositionActiveExportMenus = () => {
    document.querySelectorAll('.export-menu.active').forEach(menu => {
      const btn = menuTriggers.get(menu);
      if (btn) positionExportMenu(btn, menu);
    });
  };

  const bindMenu = (btnSel, menuSel, mode) => {
    const btn = $(btnSel), menu = $(menuSel);
    if (!btn || !menu) return;
    if (menu.parentElement !== document.body) {
      document.body.appendChild(menu);
    }
    menuTriggers.set(menu, btn);

    on(btn, 'click', e => {
      e.stopPropagation();
      const willOpen = !menu.classList.contains('active');
      document.querySelectorAll('.export-menu.active, .phpbb-dropdown-menu.active').forEach(m => m.classList.remove('active'));
      if (willOpen) {
        $('#settings-popup')?.classList.remove('active');
        $('#recent-popup')?.classList.remove('active');
        $('#panel-popup')?.classList.remove('active');
        window.__closeLayoutPickers?.();
        menu.classList.add('active');
        positionExportMenu(btn, menu);
        requestAnimationFrame(() => positionExportMenu(btn, menu));
      }
    }, false, sig);

    on(menu, 'click', e => e.stopPropagation(), false, sig);

    menu.querySelectorAll('[data-export-fmt]').forEach(it => {
      on(it, 'click', e => {
        e.stopPropagation();
        menu.classList.remove('active');
        const fmt = it.getAttribute('data-export-fmt');
        if (SCALED_EXPORT_FORMATS.has(fmt)) {
          const raw = mode === 'editor' ? (state.ta?.value || '') : ($('#notepad-input')?.value || '');
          if (!raw.trim()) {
            showErrorToast('Το περιεχόμενο είναι κενό.');
            return;
          }
          openExportFontModal({
            mode,
            format: fmt,
            label: it.textContent?.trim() || '',
            onConfirm: exportOpts => runExport(mode, fmt, btn, exportOpts),
          });
          return;
        }
        runExport(mode, fmt, btn);
      }, false, sig);
    });
  };
  bindMenu('#export-more-btn', '#export-more-menu', 'editor');
  bindMenu('#notepad-export-btn', '#notepad-export-menu', 'notepad');

  on(document, 'click', () => {
    document.querySelectorAll('.export-menu.active').forEach(m => m.classList.remove('active'));
  }, false, sig);
  on(window, 'resize', repositionActiveExportMenus, false, sig);
  if (window.visualViewport) {
    on(window.visualViewport, 'resize', repositionActiveExportMenus, false, sig);
    on(window.visualViewport, 'scroll', repositionActiveExportMenus, false, sig);
  }
}