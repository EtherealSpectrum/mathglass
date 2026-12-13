import { $, on } from '../../../core/dom.js';
import { bindSpacebarTrackpad, bindIntegratedHistory } from '../mobile-spacebar.js';
import { createClipboardManager } from '../clipboard/index.js';
import {
  MOBILE_KBD_LAYERS,
  DEFAULT_KBD_HEIGHT_PX,
  MAGNET_SNAP_RADIUS_PX,
  CLOSE_DRAG_THRESHOLD_PX,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_SLIDE_DEADZONE_PX,
  LONG_PRESS_VARIANTS,
  getUpperRowsForLayer,
} from './constants.js';
import { kbdState, pulseHaptic, getActiveEditable, snapKeyboardHeightPx } from './state.js';
import { pasteClipboardText } from './edit-actions.js';
import {
  isMobileKeyboardOpen,
  getMobileKeyboardVisibleHeight,
  isMobileWebModeActive,
  setMobileWebModeActive,
  openMobileKeyboard,
  closeMobileKeyboard,
  toggleMobileKeyboard,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
  setMobileKeyboardEnabled,
  applyMobileKeyboardPrefs,
} from './prefs.js';
import { buildKeyboardRoot, renderKeyboardKeys } from './dom-builder.js';
import {
  cancelActiveKeyPress,
  stopBackspaceRepeat,
  wireKeyboardDragResize,
  bindKeyboardTouchHandlers,
} from './touch-controller.js';

export {
  MOBILE_KBD_LAYERS,
  DEFAULT_KBD_HEIGHT_PX,
  MAGNET_SNAP_RADIUS_PX,
  CLOSE_DRAG_THRESHOLD_PX,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_SLIDE_DEADZONE_PX,
  LONG_PRESS_VARIANTS,
  snapKeyboardHeightPx,
  getUpperRowsForLayer,
  isMobileKeyboardOpen,
  getMobileKeyboardVisibleHeight,
  isMobileWebModeActive,
  setMobileWebModeActive,
  openMobileKeyboard,
  closeMobileKeyboard,
  toggleMobileKeyboard,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
  setMobileKeyboardEnabled,
  applyMobileKeyboardPrefs,
};

const clipboardManager = createClipboardManager({
  onPaste: clipText => pasteClipboardText(clipText),
  onClose: () => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  },
  onBeforeOpen: () => {
    cancelActiveKeyPress();
    stopBackspaceRepeat();
  },
  pulseHaptic: ms => pulseHaptic(ms),
});

kbdState.onRenderKeys = renderKeyboardKeys;
kbdState.onCloseClipboard = () => clipboardManager.close();
kbdState.onCancelKeyPress = cancelActiveKeyPress;
kbdState.onStopBackspaceRepeat = stopBackspaceRepeat;

export function recordClipboardClip(rawText) {
  return clipboardManager.recordClip(rawText);
}

/**
 * Initializes the custom Gboard-style in-app mobile keyboard, long-press accents,
 * integrated Spacebar trackpad & Undo/Redo, smooth drag resize/clip, and OS keyboard suppression.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initMobileKeyboard(ac) {
  const sig = ac.signal;
  if (typeof document.createElement !== 'function') {
    applyMobileKeyboardPrefs();
    return;
  }

  let built = null;
  if (!$('#mg-mobile-keyboard')) {
    built = buildKeyboardRoot();
    kbdState.root = built.root;
    kbdState.sheet = built.sheet;
    kbdState.upperHost = built.upperHost;
    kbdState.bottomRow = built.bottom.row;
    kbdState.clipboardBtn = built.clipboardBtn;
    kbdState.clipboardHeader = built.clipboardHeader;
    kbdState.clipboardPanel = built.clipboardPanel;
    kbdState.previewPopup = built.previewPopup;
    kbdState.longPressPopup = built.longPressPopup;
    kbdState.reopenBar = built.reopenBar;

    const npView = $('#notepad-view');
    if (npView && npView.parentNode) {
      npView.parentNode.insertBefore(kbdState.root, npView.nextSibling);
      npView.parentNode.insertBefore(kbdState.reopenBar, kbdState.root.nextSibling);
    } else if (typeof document.body?.appendChild === 'function') {
      document.body.appendChild(kbdState.root);
      document.body.appendChild(kbdState.reopenBar);
    }
  } else {
    kbdState.root = $('#mg-mobile-keyboard');
    kbdState.sheet = kbdState.root.querySelector('.mg-kbd-sheet');
    kbdState.upperHost = kbdState.root.querySelector('.mg-kbd-rows-upper');
    kbdState.bottomRow = kbdState.root.querySelector('.mg-kbd-row-bottom');
    kbdState.clipboardBtn = kbdState.root.querySelector('.mg-kbd-clipboard-btn');
    kbdState.clipboardHeader = kbdState.root.querySelector('.mg-kbd-cb-header');
    kbdState.clipboardPanel = kbdState.root.querySelector('.mg-kbd-clipboard-panel');
    kbdState.previewPopup = kbdState.root.querySelector('.mg-kbd-key-popup');
    kbdState.longPressPopup = kbdState.root.querySelector('.mg-kbd-longpress-popup');
    kbdState.reopenBar = $('.mg-kbd-reopen-bar');
  }

  clipboardManager.bind({
    root: kbdState.root,
    clipboardBtn: kbdState.clipboardBtn,
    headerBar: kbdState.clipboardHeader,
    panel: kbdState.clipboardPanel,
    signal: sig,
  });

  if (typeof document.addEventListener === 'function') {
    const captureSelectionClip = e => {
      const target = e.target;
      let selected = '';
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        const s = target.selectionStart ?? 0;
        const en = target.selectionEnd ?? 0;
        if (en > s) selected = (target.value || '').slice(s, en);
      } else if (typeof window.getSelection === 'function') {
        selected = window.getSelection()?.toString?.() || '';
      }
      if (selected) recordClipboardClip(selected);
    };
    on(document, 'copy', captureSelectionClip, false, sig);
    on(document, 'cut', captureSelectionClip, false, sig);
  }

  applyMobileKeyboardPrefs();
  renderKeyboardKeys();

  const spaceBtn = kbdState.bottomRow?.querySelector?.('.mg-spacebar-trackpad');
  const spaceLabel = spaceBtn?.querySelector?.('.mg-spacebar-label');
  const undoBtn = kbdState.root.querySelector?.('.mg-history-undo');
  const redoBtn = kbdState.root.querySelector?.('.mg-history-redo');

  if (spaceBtn) {
    bindSpacebarTrackpad(spaceBtn, getActiveEditable, sig, {
      labelEl: spaceLabel,
      hasArrowIcon: true,
      getIdleLabel: () => '',
    });
  }
  if (undoBtn && redoBtn) {
    kbdState.historyBridge = bindIntegratedHistory({ undoBtn, redoBtn }, getActiveEditable, sig);
  }

  wireKeyboardDragResize(built?.dragHandle || kbdState.root.querySelector?.('.mg-kbd-drag-handle'), kbdState.reopenBar, sig);
  bindKeyboardTouchHandlers({
    sig,
    onToggleClipboard: () => clipboardManager.toggle(),
  });

  sig?.addEventListener('abort', () => {
    stopBackspaceRepeat();
    cancelActiveKeyPress();
    kbdState.open = false;
  }, { once: true });
}

if (typeof window !== 'undefined') {
  window.__isMobileKeyboardOpen = isMobileKeyboardOpen;
  window.__isMobileWebModeActive = isMobileWebModeActive;
  window.__setMobileWebModeActive = setMobileWebModeActive;
  window.__enterMobileWebMode = () => setMobileWebModeActive(true);
  window.__exitMobileWebMode = () => setMobileWebModeActive(false);
  window.__getMobileKeyboardVisibleHeight = getMobileKeyboardVisibleHeight;
  window.__openMobileKeyboard = openMobileKeyboard;
  window.__closeMobileKeyboard = closeMobileKeyboard;
  window.__toggleMobileKeyboard = toggleMobileKeyboard;
  window.__setMobileKeyboardHeight = setMobileKeyboardHeight;
  window.__setMobileKeyboardLayer = setMobileKeyboardLayer;
  window.__rebuildMobileKeyboard = renderKeyboardKeys;
  window.__recordClipboardClip = recordClipboardClip;
  window.__suppressNextMobileKeyboardAutoOpen = () => { kbdState.suppressAutoOpenUntil = performance.now() + 350; };
}
