import { KEYS } from '../../core/constants.js';
import { $, on, clamp } from '../../core/dom.js';
import { get, set, mirrorGet, mirrorSet } from '../../core/storage.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import { state } from '../settings/index.js';
import { wrappedCode, copyText, insertTextToPage } from '../actions/index.js';
import { npState } from './state.js';
import { syncDesktopVisualState } from '../settings/adaptive-theme.js';
import { notifyState, applySavedNotepadDimensions } from './view-mode.js';

/**
 * Inserts or wraps text around the current Notepad selection while updating preview, syntax highlighting, and storage.
 * @param {string} before - Text inserted before the selection/fallback.
 * @param {string} after - Text inserted after the selection/fallback.
 * @param {string} [fallback=''] - Fallback text when nothing is selected.
 * @param {Function} [renderFn] - Optional hybrid preview renderer.
 * @returns {void}
 */
export function wrapInNotepad(before, after, fallback = '', renderFn) {
  const ta = $('#notepad-input');
  if (!ta) return;
  try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
  const s = ta.selectionStart ?? ta.value.length;
  const e = ta.selectionEnd ?? ta.value.length;
  const sel = ta.value.slice(s, e);
  const inner = sel || fallback;
  const text = before + inner + after;
  const newStart = (!sel && after) ? s + before.length : s + text.length;
  const newEnd = (!sel && after) ? s + before.length + fallback.length : newStart;
  replaceRangePreservingUndo(ta, s, e, text, newStart, newEnd);

  const follow = Boolean(state.previewFollowEnabled);
  if (follow) state.notepadUserScrolled = false;
  (renderFn || window.__renderHybridPreview)?.(true, follow);
  window.__refreshSyntaxHighlight?.();
  window.__refreshNotepadCaret?.();
  set(KEYS.notepadText, ta.value);
}

/**
 * Opens or closes the Notepad view cleanly (always entering `split` view when opened; never WYSIWYG).
 * @param {boolean} open
 * @returns {void}
 */
export function setNotepadOpen(open) {
  npState.notepadOpen = Boolean(open);
  document.querySelectorAll('.export-menu.active, .phpbb-dropdown-menu.active').forEach(m => m.classList.remove('active'));
  const btn = $('#notepad-toggle');
  if (btn) btn.classList.toggle('active', npState.notepadOpen);
  if (npState.notepadOpen) {
    const restoreMode = window.__getLastNotepadViewMode?.() === 'reader' ? 'reader' : 'split';
    window.__suspendEditorViewModeForNotepad?.({ keepPanelFs: restoreMode === 'reader' });
    document.body.classList.add('notepad-open');
    $('#settings-popup')?.classList.remove('active');
    $('#recent-popup')?.classList.remove('active');
    window.__setNotepadViewMode?.(restoreMode, { silentFocus: false });
    window.__renderHybridPreview?.(true, false);
    requestAnimationFrame(() => {
      const np = $('#notepad-input');
      try { np?.focus({ preventScroll: true }); } catch { np?.focus(); }
      window.__refreshNotepadCaret?.();
      window.__refreshLatexCaret?.();
    });
  } else {
    window.__suspendNotepadViewModeForEditor?.();
    document.body.classList.remove('notepad-open', 'notepad-reader-mode', 'notepad-reader-edit');
    syncDesktopVisualState();
    window.__refreshNotepadCaret?.();
    window.__refreshLatexCaret?.();
    requestAnimationFrame(() => {
      window.__renderPreview?.(false);
      window.__refreshSyntaxHighlight?.();
      window.__syncHighlightFont?.('latex-input');
      const lx = $('#latex-input');
      try { lx?.focus({ preventScroll: true }); } catch { lx?.focus(); }
      window.__refreshLatexCaret?.(true);
    });
  }
  notifyState();
}

/**
 * Toggles Notepad open/closed state.
 * @returns {void}
 */
export function toggleNotepad() {
  setNotepadOpen(!npState.notepadOpen);
}

export function localPathToFileUrl(rawPath) {
  const clean = String(rawPath || '').trim();
  if (!clean) return '';
  if (/^(?:file|blob|https?):/i.test(clean)) return clean;
  const normalized = clean.replace(/\\/g, '/').replace(/ /g, '%20');
  if (/^[A-Za-z]:\//.test(normalized)) return `file:///${normalized}`;
  if (normalized.startsWith('/')) return `file://${normalized}`;
  return normalized;
}

export function resolvePickedFileImageSrc(file, { getPathForFile, createObjectURL } = {}) {
  if (!file) return '';
  const desktopPath = typeof getPathForFile === 'function' ? getPathForFile(file) : '';
  const rawPath = desktopPath || (typeof file.path === 'string' ? file.path : '');
  if (rawPath) return localPathToFileUrl(rawPath);
  const mkObjUrl = typeof createObjectURL === 'function'
    ? createObjectURL
    : (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL.bind(URL) : null);
  if (mkObjUrl) {
    try { return mkObjUrl(file) || ''; } catch { }
  }
  return '';
}

function bindMediaModal(ta, wrapFn, sig) {
  const mModal = $('#phpbb-media-modal');
  if (!mModal) return;
  let mediaMode = 'url';
  const fileWrap = $('#phpbb-media-file-wrap');
  const fileInput = $('#phpbb-media-file');
  const urlInput = $('#phpbb-media-url');
  const closeM = () => mModal.classList.remove('active');
  const isLikelyPathOrUrl = (val, mode) => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('http')) return true;
    if (mode === 'img') {
      return /^(?:file:|data:image\/|blob:|capacitor:|\.{0,2}\/|[A-Za-z]:[\\/])/.test(trimmed);
    }
    return false;
  };
  const openM = mode => {
    mediaMode = mode;
    const sel = ta.value.slice(ta.selectionStart ?? 0, ta.selectionEnd ?? 0);
    $('#phpbb-media-title').textContent = mode === 'url' ? 'Σύνδεσμος ([url])' : mode === 'img' ? 'Εικόνα ([img])' : 'GeoGebra ([ggb])';
    $('#phpbb-media-url-label').textContent = mode === 'ggb'
      ? 'ID υλικού ή URL GeoGebra:'
      : mode === 'img'
        ? 'URL ή τοπική διαδρομή εικόνας:'
        : 'Διεύθυνση URL:';
    if (urlInput) {
      urlInput.placeholder = mode === 'img'
        ? 'https://..., file:///..., C:\\..., ./image.png'
        : mode === 'ggb'
          ? 'ID ή https://www.geogebra.org/...'
          : 'https://...';
      urlInput.value = isLikelyPathOrUrl(sel, mode) ? sel.trim() : '';
    }
    if (fileWrap) fileWrap.style.display = mode === 'img' ? 'block' : 'none';
    if (fileInput) fileInput.value = '';
    $('#phpbb-media-text-wrap').style.display = mode === 'url' ? 'block' : 'none';
    $('#phpbb-media-text').value = mode === 'url' && !sel.startsWith('http') ? sel : '';
    mModal.classList.add('active');
  };

  if (typeof window !== 'undefined') {
    window.__onMathGlassAndroidImagePicked = fileUrl => {
      if (typeof fileUrl === 'string' && fileUrl.trim() && urlInput) {
        urlInput.value = fileUrl.trim();
      }
    };
  }

  if (fileInput) {
    on(fileInput, 'click', async e => {
      if (typeof window.MathGlassAndroid?.pickLocalImage === 'function') {
        e.preventDefault();
        window.MathGlassAndroid.pickLocalImage();
        return;
      }
      if (typeof window.mathglassDesktop?.pickLocalImage === 'function') {
        e.preventDefault();
        const picked = await window.mathglassDesktop.pickLocalImage().catch(() => '');
        if (picked && urlInput) urlInput.value = picked;
      }
    }, false, sig);

    on(fileInput, 'change', () => {
      const f = fileInput.files?.[0];
      if (!f || !urlInput) return;
      const src = resolvePickedFileImageSrc(f, {
        getPathForFile: file => window.mathglassDesktop?.getPathForFile?.(file) || '',
      });
      if (src) urlInput.value = src;
    }, false, sig);
  }
  on($('#phpbb-url-btn'), 'click', () => openM('url'), false, sig);
  on($('#phpbb-img-btn'), 'click', () => openM('img'), false, sig);
  on($('#phpbb-ggb-btn'), 'click', () => openM('ggb'), false, sig);
  on($('#close-phpbb-media'), 'click', closeM, false, sig);
  on($('#cancel-phpbb-media'), 'click', closeM, false, sig);
  on($('#apply-phpbb-media'), 'click', () => {
    const u = (urlInput?.value || '').trim();
    const tx = ($('#phpbb-media-text')?.value || '').trim();
    if (!u) return;
    const bb = mediaMode === 'url' ? (tx ? `[url=${u}]${tx}[/url]` : `[url]${u}[/url]`)
      : mediaMode === 'img' ? `[img]${u}[/img]` : `[ggb]${u}[/ggb]`;
    wrapFn('', '', bb);
    closeM();
  }, false, sig);
}

function bindNotepadResizer(rz, pvOuter, sig) {
  if (!rz || !pvOuter) return;
  let start = null;
  const onMove = e => {
    if (!start) return;
    if (start.lay === 'top' || start.lay === 'bottom') {
      const dy = start.lay === 'top' ? (e.clientY - start.y) : (start.y - e.clientY);
      const v = Math.round(clamp(start.h + dy, 110, start.max));
      start.val = v;
      document.documentElement.style.setProperty('--notepad-bottom-height', v + 'px');
      mirrorSet(KEYS.notepadBottomHeight, v);
    } else {
      const dx = start.lay === 'left' ? (e.clientX - start.x) : (start.x - e.clientX);
      const v = Math.round(clamp(start.w + dx, 140, start.max));
      start.val = v;
      document.documentElement.style.setProperty('--notepad-preview-width', v + 'px');
      mirrorSet(KEYS.notepadWidth, v);
    }
    window.__refreshNotepadCaret?.();
  };
  const endRz = e => {
    if (!start) return;
    const { lay, val, pointerId } = start;
    start = null;
    try { rz.releasePointerCapture(e?.pointerId ?? pointerId); } catch { }
    rz.classList.remove('active');
    document.body.classList.remove('is-resizing');
    set((lay === 'top' || lay === 'bottom') ? KEYS.notepadBottomHeight : KEYS.notepadWidth, val);
  };
  on(rz, 'pointerdown', e => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const bodyEl = $('.notepad-body');
    const lay = document.documentElement.getAttribute('data-preview-layout') || 'bottom';
    if (lay === 'top' || lay === 'bottom') {
      start = { lay, pointerId: e.pointerId, y: e.clientY, h: pvOuter.offsetHeight, max: Math.max(140, (bodyEl?.clientHeight || innerHeight) - 120), val: pvOuter.offsetHeight };
    } else {
      start = { lay, pointerId: e.pointerId, x: e.clientX, w: pvOuter.offsetWidth, max: Math.max(160, (bodyEl?.clientWidth || innerWidth) - 150), val: pvOuter.offsetWidth };
    }
    rz.classList.add('active');
    document.body.classList.add('is-resizing');
    try { rz.setPointerCapture(e.pointerId); } catch { }
  }, false, sig);
  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endRz, false, sig);
  on(window, 'pointercancel', endRz, false, sig);
  on(window, 'blur', endRz, false, sig);
}

/**
 * Binds Notepad action buttons, phpBB toolbar menus, media dialog, clear confirmation, and 4-way resizer.
 * @param {AbortController} ac
 * @param {{ renderHybridPreview: Function }} deps
 * @returns {void}
 */
export function initNotepadActions(ac, { renderHybridPreview }) {
  const sig = ac.signal;
  const ta = $('#notepad-input');
  const pvOuter = $('#notepad-preview-outer');
  const rz = $('#notepad-resizer');
  if (!ta || !pvOuter) return;

  const wrapFn = (b, a, fb = '') => wrapInNotepad(b, a, fb, renderHybridPreview);
  window.__notifyPanelState = notifyState;
  window.__setNotepadOpen = setNotepadOpen;
  window.__renderHybridPreview = (force = false, shouldScroll = false) => renderHybridPreview(force, shouldScroll);
  window.__applySavedNotepadDimensions = applySavedNotepadDimensions;

  const cachedW = mirrorGet(KEYS.notepadWidth, 'num');
  if (typeof cachedW === 'number' && cachedW >= 120) applySavedNotepadDimensions();
  get([KEYS.notepadText, KEYS.notepadWidth, KEYS.notepadBottomHeight]).then(r => {
    if (typeof r[KEYS.notepadText] === 'string' && !ta.value) {
      ta.value = r[KEYS.notepadText];
      window.__resetTextareaHistory?.(ta);
      renderHybridPreview(true, false);
      window.__refreshSyntaxHighlight?.();
      window.__refreshNotepadCaret?.();
    }
    if (typeof r[KEYS.notepadWidth] === 'number' || typeof r[KEYS.notepadBottomHeight] === 'number') {
      applySavedNotepadDimensions(r[KEYS.notepadWidth], r[KEYS.notepadBottomHeight]);
    }
  });

  on($('#notepad-toggle'), 'click', e => { e.stopPropagation(); toggleNotepad(); }, false, sig);
  const pullBtn = $('#notepad-pull-btn');
  if (pullBtn) {
    pullBtn.title = 'Επικόλληση της τρέχουσας έκφρασης από τον Editor (Alt+E)';
    on(pullBtn, 'click', () => {
      const code = wrappedCode();
      if (code) wrapFn('', '', code);
    }, false, sig);
  }

  const phpbbToolbar = $('#phpbb-toolbar');
  if (phpbbToolbar) on(phpbbToolbar, 'mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }, false, sig);
  const hMenu = $('#phpbb-headings-menu'), sMenu = $('#phpbb-size-menu'), cMenu = $('#phpbb-color-menu');
  const closeMenus = (except = null) => {
    [hMenu, sMenu, cMenu].forEach(m => { if (m && m !== except) m.classList.remove('active'); });
    document.querySelectorAll('.export-menu.active').forEach(m => m.classList.remove('active'));
  };
  on($('#phpbb-headings-btn'), 'click', e => { e.stopPropagation(); closeMenus(hMenu); hMenu?.classList.toggle('active'); }, false, sig);
  hMenu?.querySelectorAll('[data-phpbb-h]').forEach(b => on(b, 'click', e => { e.stopPropagation(); wrapFn(`[size=${b.dataset.phpbbH}][b]`, '[/b][/size]', 'Επικεφαλίδα'); hMenu.classList.remove('active'); }, false, sig));
  on($('#phpbb-size-btn'), 'click', e => { e.stopPropagation(); closeMenus(sMenu); sMenu?.classList.toggle('active'); }, false, sig);
  sMenu?.querySelectorAll('[data-phpbb-size]').forEach(b => on(b, 'click', e => { e.stopPropagation(); wrapFn(`[size=${b.dataset.phpbbSize}]`, '[/size]', 'κείμενο'); sMenu.classList.remove('active'); }, false, sig));
  on($('#phpbb-color-btn'), 'click', e => { e.stopPropagation(); closeMenus(cMenu); cMenu?.classList.toggle('active'); }, false, sig);
  if (cMenu) {
    on(cMenu, 'click', e => e.stopPropagation(), false, sig);
    cMenu.querySelectorAll('[data-phpbb-color]').forEach(b => on(b, 'click', e => { e.stopPropagation(); if (b.dataset.phpbbColor) wrapFn(`[color=${b.dataset.phpbbColor}]`, '[/color]', 'κείμενο'); cMenu.classList.remove('active'); }, false, sig));
    on($('#phpbb-color-custom-apply'), 'click', e => { e.stopPropagation(); wrapFn(`[color=${$('#phpbb-color-custom-input')?.value || '#8b7bff'}]`, '[/color]', 'κείμενο'); cMenu.classList.remove('active'); }, false, sig);
  }
  on(document, 'click', () => closeMenus(), false, sig);

  document.querySelectorAll('[data-bb-wrap]').forEach(b => on(b, 'click', () => {
    const [before, after, fb] = (b.getAttribute('data-bb-wrap') || '||').split('|');
    wrapFn(before || '', after || '', fb || '');
  }, false, sig));
  const insertList = ordered => {
    const sel = ta.value.slice(ta.selectionStart ?? ta.value.length, ta.selectionEnd ?? ta.value.length).trim();
    const tag = ordered ? '[list=1]' : '[list]';
    if (sel) {
      const lines = sel.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.startsWith('[*]') ? l : `[*] ${l}`).join('\n');
      wrapFn('', '', `${tag}\n${lines}\n[/list]`);
    } else wrapFn('', '', `${tag}\n[*] Στοιχείο 1\n[*] Στοιχείο 2\n[/list]`);
  };
  on($('#phpbb-list-ul'), 'click', () => insertList(false), false, sig);
  on($('#phpbb-list-ol'), 'click', () => insertList(true), false, sig);
  bindMediaModal(ta, wrapFn, sig);

  const clearBtn = $('#notepad-clear-btn');
  if (clearBtn) {
    let clearTimer = null;
    const resetClear = () => { clearTimeout(clearTimer); clearBtn.dataset.confirm = ''; clearBtn.classList.remove('confirming'); clearBtn.textContent = 'Εκκαθάριση'; };
    on(clearBtn, 'click', () => {
      if (!ta.value) return;
      if (clearBtn.dataset.confirm !== '1') { clearBtn.dataset.confirm = '1'; clearBtn.classList.add('confirming'); clearBtn.textContent = 'Σίγουρα;'; clearTimer = setTimeout(resetClear, 3000); return; }
      resetClear();
      try { ta.focus({ preventScroll: true }); } catch { ta.focus(); }
      replaceRangePreservingUndo(ta, 0, ta.value.length, '', 0, 0);
      const follow = Boolean(state.previewFollowEnabled);
      if (follow) state.notepadUserScrolled = false;
      renderHybridPreview(true, follow);
      window.__refreshSyntaxHighlight?.();
      window.__refreshNotepadCaret?.();
      set(KEYS.notepadText, '');
    }, false, sig);
  }
  on($('#notepad-copy-btn'), 'click', function () { copyText(ta.value, this); }, false, sig);
  on($('#notepad-insert-btn'), 'click', function () { insertTextToPage(ta.value, this); }, false, sig);
  bindNotepadResizer(rz, pvOuter, sig);
}
