import { $, on } from '../../core/dom.js';
import { LIMITS } from '../../core/constants.js';
import { state, setSize } from '../settings.js';
import * as toolbar from '../toolbar.js';
import { SHORTCUT_HINTS, applyShortcutTooltips } from './hints.js';
import { handleCtrlShortcuts, handleShiftAltShortcuts, handleAltShortcuts } from './dispatch.js';

export { SHORTCUT_HINTS, applyShortcutTooltips };

export function closeActiveOverlays() {
  if (window.__isFontPickerOpen?.()) {
    window.__closeFontPicker?.(false);
    return true;
  }
  if (window.__isEnginePickerOpen?.()) {
    window.__closeEnginePicker?.(false, true);
    return true;
  }
  if (window.__isDatasetChooserOpen?.()) {
    window.__closeDatasetChooser?.(false, true);
    return true;
  }
  if (window.__isTutorialOpen?.()) {
    window.__closeTutorial?.(true);
    return true;
  }
  if (window.__isWebBrowserOpen?.()) {
    window.__closeWebBrowser?.();
    return true;
  }
  if (window.__isLatexAutocompleteOpen?.()) {
    window.__closeLatexAutocomplete?.();
    return true;
  }
  if ($('#toolbar-search-bar')?.classList.contains('active')) {
    toolbar.closeSymbolSearch(false);
    return true;
  }
  if ($('#panel-popup')?.classList.contains('active')) {
    toolbar.closeAllPopups();
    return true;
  }
  for (const sel of ['#matrix-modal', '#monotonicity-modal', '#phpbb-media-modal']) {
    const m = $(sel);
    if (m?.classList.contains('active')) {
      m.classList.remove('active');
      return true;
    }
  }
  const openMenus = document.querySelectorAll('.export-menu.active, .phpbb-dropdown-menu.active');
  if (openMenus.length) {
    openMenus.forEach(el => el.classList.remove('active'));
    return true;
  }
  if (document.querySelector('.layout-picker.open')) {
    window.__closeLayoutPickers?.();
    return true;
  }
  for (const sel of ['#settings-popup', '#recent-popup']) {
    const p = $(sel);
    if (p?.classList.contains('active')) {
      toolbar.closeAllPopups();
      return true;
    }
  }
  if (window.__isUpdateBannerOpen?.()) {
    window.__hideUpdateBanner?.();
    return true;
  }
  if (window.__getNotepadViewMode?.() === 'reader') {
    window.__toggleNotepadReaderMode?.(false);
    return true;
  }
  if (window.__getEditorViewMode?.() === 'reader') {
    window.__toggleEditorReaderMode?.(false);
    return true;
  }
  if (window.__isMobileKeyboardOpen?.()) {
    window.__closeMobileKeyboard?.();
    return true;
  }
  return false;
}

export function handleAndroidBack() {
  const closed = closeActiveOverlays();
  if (!closed) return false;
  if (!window.__isMobileKeyboardOpen?.()) {
    // Only keep focus if user wasn't explicitly dismissing the keyboard
    window.__suppressNextMobileKeyboardAutoOpen?.();
  }
  return true;
}

if (typeof window !== 'undefined') {
  window.__handleAndroidBack = handleAndroidBack;
}

function isTextOverlayOpen() {
  return Boolean(
    window.__isFontPickerOpen?.() ||
    window.__isEnginePickerOpen?.() ||
    window.__isDatasetChooserOpen?.() ||
    window.__isTutorialOpen?.() ||
    window.__isWebBrowserOpen?.() ||
    document.body.classList.contains('notepad-reader-mode') ||
    document.body.classList.contains('editor-reader-mode') ||
    $('#toolbar-search-bar')?.classList.contains('active') ||
    $('#matrix-modal')?.classList.contains('active') ||
    $('#monotonicity-modal')?.classList.contains('active') ||
    $('#phpbb-media-modal')?.classList.contains('active') ||
    $('#settings-popup')?.classList.contains('active') ||
    $('#recent-popup')?.classList.contains('active')
  );
}

function focusElNoScroll(el) {
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { } }
}

function focusActiveEditor(force = false) {
  if (!force && isTextOverlayOpen()) return;
  const inNotepad = document.body.classList.contains('notepad-open');
  focusElNoScroll($(inNotepad ? '#notepad-input' : '#latex-input'));
}

function scheduleEditorFocus(force = false) {
  focusActiveEditor(force);
  requestAnimationFrame(() => focusActiveEditor(force));
  setTimeout(() => focusActiveEditor(force), 20);
}

if (typeof window !== 'undefined') window.__focusActiveEditor = () => scheduleEditorFocus(false);

function handleShortcutEvent(e, isFromHost = false) {
  if (window.__isFontPickerOpen?.()) return Boolean(window.__handleFontPickerKey?.(e));
  if (window.__isEnginePickerOpen?.()) return Boolean(window.__handleEnginePickerKey?.(e));
  if (window.__isDatasetChooserOpen?.()) return Boolean(window.__handleDatasetChooserKey?.(e));
  if (window.__isTutorialOpen?.()) return Boolean(window.__handleTutorialKey?.(e));
  if (window.__isWebBrowserOpen?.()) {
    if (e.code === 'KeyW' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (!isFromHost) e.preventDefault?.();
      window.__closeWebBrowser?.();
      return true;
    }
    if (e.key === 'Escape') {
      if (!isFromHost) e.preventDefault?.();
      window.__closeWebBrowser?.();
      return true;
    }
    return false;
  }

  if (e.key === 'F1' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (!isFromHost) e.preventDefault?.();
    window.__openTutorial?.(true);
    return true;
  }
  if (e.key === 'F11' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
    if (window.mathglassDesktop?.isDesktop) {
      if (!isFromHost) e.preventDefault?.();
      window.mathglassDesktop.winAction('fullscreen');
      return true;
    }
    if (window.parent !== window) {
      if (!isFromHost) e.preventDefault?.();
      try {
        window.parent.postMessage({ type: 'latex-panel-toggle-fullscreen' }, '*');
      } catch { }
      return true;
    }
  }
  if (e.key === 'Escape') {
    if (closeActiveOverlays()) {
      if (!isFromHost) e.preventDefault?.();
      scheduleEditorFocus(true);
      return true;
    }
    return false;
  }

  const inNotepad = document.body.classList.contains('notepad-open');
  const npInput = $('#notepad-input');
  const isNpFocused = isFromHost ? inNotepad : document.activeElement === npInput;
  const mod = e.ctrlKey || e.metaKey;

  if (mod && !e.altKey) return handleCtrlShortcuts(e, isFromHost, inNotepad, isNpFocused, scheduleEditorFocus);
  if (!e.altKey || mod) return false;
  if (e.shiftKey) return handleShiftAltShortcuts(e, isFromHost, inNotepad, scheduleEditorFocus);
  return handleAltShortcuts(e, isFromHost, inNotepad, scheduleEditorFocus);
}

if (typeof window !== 'undefined') window.__handlePanelShortcut = payload => handleShortcutEvent(payload, true);

/**
 * Initializes global keyboard shortcuts, tooltip hints, and active editor focus management.
 * @param {AbortController} ac
 * @returns {void}
 */
export function init(ac) {
  const sig = ac.signal;
  applyShortcutTooltips();
  let suppressNextAltKeyup = false;

  try { window.focus(); } catch { }
  scheduleEditorFocus(false);
  if (window.parent !== window) {
    try { window.parent.postMessage({ type: 'latex-panel-ready' }, '*'); } catch { }
  }

  on(window, 'keydown', e => {
    const handled = handleShortcutEvent(e, false);
    if (handled && e.altKey) suppressNextAltKeyup = true;
  }, false, sig);

  on(window, 'keyup', e => {
    if (suppressNextAltKeyup && (e.key === 'Alt' || !e.altKey)) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextAltKeyup = false;
      scheduleEditorFocus(false);
    }
  }, true, sig);

  on(window, 'wheel', e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const inPreview = e.target?.closest?.('.preview-outer, #notepad-preview-outer');
    const inText = e.target?.closest?.('#latex-highlight-wrap, #notepad-highlight-wrap');
    if (inPreview || inText || window.mathglassDesktop?.isDesktop) e.preventDefault();
    if ((!inPreview && !inText) || e.deltaY === 0) return;
    const dir = e.deltaY < 0 ? 1 : -1;
    if (inPreview) {
      setSize('preview', state.previewScale + dir * LIMITS.preview.step, false);
    } else {
      setSize('editor', state.editorScale + dir * LIMITS.editor.step, false);
    }
  }, { passive: false, capture: true }, sig);
}
