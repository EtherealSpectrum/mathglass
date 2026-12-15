import { $, isWebAppMode, isMobileAppMode, isFloatingPanelMode } from '../../core/dom.js';
import {
  state,
  isThemeLocked,
  applyTheme,
  applyTransparency,
  applyBlur,
  applyToolbarHidden,
  applyNotepadToolbarHidden,
  applyPreviewHidden,
  applyActionsHidden,
  applyPreviewFollow,
  applyPreviewCaret,
  applySlotHints,
} from '../settings/index.js';
import { formatActiveDocument } from '../editor/index.js';
import * as toolbar from '../toolbar/index.js';
import * as notepad from '../notepad/index.js';

export function handleCtrlShortcuts(e, isFromHost, inNotepad, isNpFocused, scheduleEditorFocus) {
  if (!e.defaultPrevented && (e.code === 'KeyZ' || (e.code === 'KeyY' && !e.shiftKey))) {
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const tag = activeEl?.tagName ? activeEl.tagName.toLowerCase() : '';
    const inEditable = Boolean(activeEl && (tag === 'input' || tag === 'textarea' || tag === 'select' || activeEl.isContentEditable));
    if (!inEditable) {
      const target = $(inNotepad ? '#notepad-input' : '#latex-input');
      if (target) {
        const isRedo = e.code === 'KeyY' || Boolean(e.shiftKey);
        const changed = isRedo ? window.__redoTextarea?.(target) : window.__undoTextarea?.(target);
        if (changed) {
          if (!isFromHost) e.preventDefault?.();
          return true;
        }
      }
    }
  }
  if (e.code === 'KeyF' && !e.shiftKey) {
    if (!isFromHost) e.preventDefault?.();
    if (inNotepad) {
      const willExit = window.__getNotepadViewMode?.() === 'reader';
      window.__toggleNotepadReaderMode?.();
      if (willExit) scheduleEditorFocus(true);
    } else {
      const willExit = window.__getEditorViewMode?.() === 'reader';
      window.__toggleEditorReaderMode?.();
      if (willExit) scheduleEditorFocus(true);
    }
    return true;
  }
  if (e.key === 'Enter' && !e.altKey && !e.getModifierState?.('AltGraph') && inNotepad && (isNpFocused || isFromHost) && !window.mathglassDesktop?.isDesktop) {
    const npInsBtn = $('#notepad-insert-btn');
    if (npInsBtn) {
      if (!isFromHost) e.preventDefault?.();
      npInsBtn.click();
      scheduleEditorFocus(false);
      return true;
    }
  }
  if (inNotepad && isNpFocused && !e.shiftKey) {
    if (e.code === 'KeyB') { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[b]|[/b]|έντονο"]')?.click(); scheduleEditorFocus(false); return true; }
    if (e.code === 'KeyI') { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[i]|[/i]|πλάγιο"]')?.click(); scheduleEditorFocus(false); return true; }
    if (e.code === 'KeyU') { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[u]|[/u]|υπογράμμιση"]')?.click(); scheduleEditorFocus(false); return true; }
    if (e.code === 'KeyK') { if (!isFromHost) e.preventDefault?.(); $('#phpbb-url-btn')?.click(); return true; }
  }
  if (e.shiftKey && e.code === 'KeyF') {
    if (!isFromHost) e.preventDefault?.();
    toolbar.toggleSymbolSearch();
    return true;
  }
  const keyLower = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  if (e.shiftKey && !e.repeat && (e.code === 'KeyY' || keyLower === 'y' || keyLower === 'υ')) {
    const isInline = document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
    const isExt = location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:' || isFloatingPanelMode();
    if (isExt) {
      if (!isFromHost) e.preventDefault?.();
      if (!isInline && window.parent !== window) {
        try { window.parent.postMessage({ type: 'latex-panel-toggle-close' }, '*'); } catch { }
      } else if (!isInline && typeof window.__closeSidePanel === 'function') {
        try { window.__closeSidePanel(); } catch { }
      } else {
        const rt = (typeof browser !== 'undefined' && browser.runtime) ? browser.runtime : (typeof chrome !== 'undefined' ? chrome.runtime : null);
        try {
          const res = rt?.sendMessage?.({ action: 'latex-toggle-editor' });
          if (res && typeof res.catch === 'function') res.catch(() => { });
        } catch { }
      }
      return true;
    }
  }
  if (inNotepad && isNpFocused && e.shiftKey) {
    if (e.code === 'KeyX') { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[s]|[/s]|διαγραφή"]')?.click(); scheduleEditorFocus(false); return true; }
    if (e.code === 'Digit8') { if (!isFromHost) e.preventDefault?.(); $('#phpbb-list-ul')?.click(); scheduleEditorFocus(false); return true; }
    if (e.code === 'Digit7') { if (!isFromHost) e.preventDefault?.(); $('#phpbb-list-ol')?.click(); scheduleEditorFocus(false); return true; }
  }
  return false;
}

export function handleShiftAltShortcuts(e, isFromHost, inNotepad, scheduleEditorFocus) {
  switch (e.code) {
    case 'KeyF':
      if (!isFromHost) e.preventDefault?.();
      formatActiveDocument();
      scheduleEditorFocus(false);
      return true;
    case 'KeyJ':
      if (!isFromHost) e.preventDefault?.();
      window.__nextAmbientTrack?.();
      scheduleEditorFocus(false);
      return true;
    case 'KeyW':
      if (!isFromHost) e.preventDefault?.();
      if ($('#wallpaper-toggle')) window.__toggleWallpaperPopup?.();
      else window.__toggleWallpaperFromPanel?.(typeof e?.wallpaperLeft === 'number' ? e.wallpaperLeft : undefined);
      return true;
    case 'KeyP':
      if (window.mathglassDesktop?.isDesktop) {
        if (!isFromHost) e.preventDefault?.();
        window.mathglassDesktop.winAction('pin');
        return true;
      }
      return false;
    case 'KeyM':
      if (window.mathglassDesktop?.isDesktop) {
        if (!isFromHost) e.preventDefault?.();
        window.mathglassDesktop.winAction('minimize');
        return true;
      }
      return false;
    case 'KeyQ':
      if (window.mathglassDesktop?.isDesktop) {
        if (!isFromHost) e.preventDefault?.();
        window.mathglassDesktop.winAction('close');
        return true;
      }
      return false;
    case 'KeyB':
      if (!isFromHost) e.preventDefault?.();
      applySlotHints(true, true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyA':
      if (!isFromHost) e.preventDefault?.();
      applyActionsHidden(!$('footer')?.classList.contains('hidden'), true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyC':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#phpbb-color-btn')?.click(); return true; }
      return false;
    case 'KeyH':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#phpbb-headings-btn')?.click(); return true; }
      return false;
    case 'KeyS':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#phpbb-size-btn')?.click(); return true; }
      return false;
    case 'KeyI':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#phpbb-img-btn')?.click(); return true; }
      return false;
    case 'KeyG':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#phpbb-ggb-btn')?.click(); return true; }
      return false;
    case 'Equal':
    case 'NumpadAdd':
      if (!isFromHost) e.preventDefault?.();
      $('#text-size-up')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'Minus':
    case 'NumpadSubtract':
      if (!isFromHost) e.preventDefault?.();
      $('#text-size-down')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'Digit0':
    case 'Numpad0':
      if (!isFromHost) e.preventDefault?.();
      $('#text-size-auto-badge')?.click();
      scheduleEditorFocus(false);
      return true;
  }
  return false;
}

export function handleAltShortcuts(e, isFromHost, inNotepad, scheduleEditorFocus) {
  switch (e.code) {
    case 'Slash':
      if (!isFromHost) e.preventDefault?.();
      toolbar.toggleSymbolSearch();
      return true;
    case 'KeyN':
      if (!isFromHost) e.preventDefault?.();
      notepad.toggleNotepad();
      scheduleEditorFocus(true);
      return true;
    case 'KeyC':
      if (!isFromHost) e.preventDefault?.();
      (inNotepad ? $('#notepad-copy-btn') : $('#copy-btn'))?.click();
      scheduleEditorFocus(false);
      return true;
    case 'KeyZ':
      if (!isFromHost) e.preventDefault?.();
      (inNotepad ? $('#notepad-export-btn') : $('#export-more-btn'))?.click();
      return true;
    case 'KeyT':
      if (!isFromHost) e.preventDefault?.();
      if (isThemeLocked()) return true;
      applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light', true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyO': {
      if (isWebAppMode() || isMobileAppMode()) return false;
      if (!isFromHost) e.preventDefault?.();
      const isTransparent = document.documentElement.getAttribute('data-transparent') === 'true';
      applyTransparency(isTransparent ? 0 : 90, true);
      scheduleEditorFocus(false);
      return true;
    }
    case 'KeyB':
      if (isWebAppMode() || isMobileAppMode()) return false;
      if (!isFromHost) e.preventDefault?.();
      applyBlur(document.documentElement.getAttribute('data-blur') === 'false', true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyK':
      if (!isFromHost) e.preventDefault?.();
      applyToolbarHidden(!$('#toolbars-container')?.classList.contains('hidden'), true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyP':
      if (!isFromHost) e.preventDefault?.();
      applyPreviewHidden(!$('.preview-outer')?.classList.contains('hidden'), true);
      scheduleEditorFocus(false);
      return true;
    case 'KeyA':
      if (!inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#preview-inline-btn')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyV':
      if (!inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#settings-btn')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyH':
      if (!isFromHost) e.preventDefault?.();
      $('#syntax-highlight-toggle')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'KeyS':
      if (!isFromHost) e.preventDefault?.();
      if ($('#settings-toggle')) $('#settings-toggle').click();
      else toolbar.toggleSettingsFromPanel(typeof e?.settingsLeft === 'number' ? e.settingsLeft : undefined);
      if (!$('#settings-popup')?.classList.contains('active')) scheduleEditorFocus(true);
      return true;
    case 'KeyR':
      if (!isFromHost) e.preventDefault?.();
      if ($('#recent-toggle')) $('#recent-toggle').click();
      else toolbar.toggleRecentFromPanel(typeof e?.recentLeft === 'number' ? e.recentLeft : undefined);
      if (!$('#recent-popup')?.classList.contains('active')) scheduleEditorFocus(true);
      return true;
    case 'KeyM':
      if (!isFromHost) e.preventDefault?.();
      window.__openMatrixBuilder?.('matrix');
      return true;
    case 'KeyJ':
      if (!isFromHost) e.preventDefault?.();
      window.__toggleAmbientMusic?.();
      scheduleEditorFocus(false);
      return true;
    case 'KeyE':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#notepad-pull-btn')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyG':
      if (inNotepad) {
        if (!isFromHost) e.preventDefault?.();
        applyNotepadToolbarHidden(!$('#phpbb-toolbar')?.classList.contains('hidden'), true);
        scheduleEditorFocus(false);
        return true;
      }
      return false;
    case 'KeyF': {
      if (!isFromHost) e.preventDefault?.();
      if (inNotepad) {
        const willExit = window.__getNotepadViewMode?.() === 'reader';
        window.__toggleNotepadReaderMode?.();
        if (willExit) scheduleEditorFocus(true);
      } else {
        const willExit = window.__getEditorViewMode?.() === 'reader';
        window.__toggleEditorReaderMode?.();
        if (willExit) scheduleEditorFocus(true);
      }
      return true;
    }
    case 'KeyX':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[tex]|[/tex]|x^2+y^2=r^2"]')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyQ':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[quote]|[/quote]|Παράθεση..."]')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyU':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[code]|[/code]|κώδικας"]')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyY':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[hide]|[/hide]|Κρυφή λύση..."]')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'Digit1':
      if (!inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#tex-toggle')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'Digit2':
      if (!inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#inline-toggle')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'Digit3':
      if (!inNotepad) { if (!isFromHost) e.preventDefault?.(); $('#displaystyle-toggle')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'KeyL':
      if (!isFromHost) e.preventDefault?.();
      window.__cyclePreviewLayout?.();
      scheduleEditorFocus(false);
      return true;
    case 'Digit5':
    case 'Numpad5':
      if (!isFromHost) e.preventDefault?.();
      applyPreviewFollow(!state.previewFollowEnabled, true);
      scheduleEditorFocus(false);
      return true;
    case 'Digit8':
    case 'Numpad8':
      if (inNotepad) { if (!isFromHost) e.preventDefault?.(); $('[data-bb-wrap="[*] ||στοιχείο"]')?.click(); scheduleEditorFocus(false); return true; }
      return false;
    case 'Digit9':
    case 'Numpad9':
      if (!isFromHost) e.preventDefault?.();
      applyPreviewCaret(!state.previewCaretEnabled, true);
      scheduleEditorFocus(false);
      return true;
    case 'Equal':
    case 'NumpadAdd':
      if (!isFromHost) e.preventDefault?.();
      $('#preview-size-up')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'Minus':
    case 'NumpadSubtract':
      if (!isFromHost) e.preventDefault?.();
      $('#preview-size-down')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'Digit0':
    case 'Numpad0':
      if (!isFromHost) e.preventDefault?.();
      $('#preview-size-auto-badge')?.click();
      scheduleEditorFocus(false);
      return true;
    case 'KeyW': {
      const isDesktopWin = Boolean(window.mathglassDesktop?.isDesktop);
      const isMobileApp = Boolean(
        document.documentElement?.getAttribute('data-mobile') === 'true' ||
        window.MathGlassAndroid ||
        (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
        (typeof location !== 'undefined' && (location.protocol === 'capacitor:' || /[?&]mode=mobile\b/.test(location.search)))
      );
      const isWebApp = isWebAppMode();
      if (!isDesktopWin && !isMobileApp && !isWebApp) {
        return false;
      }
      if (!isFromHost) e.preventDefault?.();
      if (isDesktopWin) {
        if (typeof window.mathglassDesktop.toggleForum === 'function') window.mathglassDesktop.toggleForum();
        else window.mathglassDesktop.openForum?.();
      } else if (typeof window.MathGlassAndroid?.openForumBrowser === 'function') {
        window.MathGlassAndroid.openForumBrowser('');
      } else {
        window.__toggleWebBrowser?.();
      }
      return true;
    }
  }
  return false;
}
