import { LIMITS } from '../../../core/constants.js';
import { $, clamp } from '../../../core/dom.js';
import { state } from '../../settings/state.js';
import { DEFAULT_KBD_HEIGHT_PX, MAGNET_SNAP_RADIUS_PX } from './constants.js';

export const kbdState = {
  root: null,
  sheet: null,
  upperHost: null,
  bottomRow: null,
  clipboardHeader: null,
  clipboardPanel: null,
  clipboardBtn: null,
  reopenBar: null,
  previewPopup: null,
  longPressPopup: null,
  open: false,
  visibleHeight: DEFAULT_KBD_HEIGHT_PX,
  shiftMode: 'off', // 'off' | 'once' | 'caps'
  symPage: 0, // 0 | 1
  lastLangLayer: 'el',
  suppressAutoOpenUntil: 0,
  lastPointerTapAt: 0,
  lastEditableTarget: null,
  backspaceRepeatTimer: null,
  backspaceRepeatInterval: null,
  activeKeyPress: null,
  historyBridge: null,
  webModeActive: false,

  // Lifecycle hooks populated by dom-builder / touch-controller / index
  onRenderKeys: null,
  onCloseClipboard: null,
  onCancelKeyPress: null,
  onStopBackspaceRepeat: null,
};

export function isMobileMode() {
  return document.documentElement?.getAttribute?.('data-mobile') === 'true';
}

export function isTouchMode() {
  return isMobileMode() || document.documentElement?.getAttribute?.('data-touch') === 'true';
}

export function pulseHaptic(ms = 4) {
  if (state.mobileKbdHaptic === false) return;
  try { navigator.vibrate?.(ms); } catch { }
}

export function getManagedInputSelectors() {
  return '#latex-input, #notepad-input, #toolbar-search-input, #phpbb-media-url, #phpbb-media-text';
}

export function isManagedEditable(el) {
  if (!el || el.readOnly || el.disabled) return false;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = String(el.type || 'text').toLowerCase();
    return type === 'text' || type === 'search' || type === 'url' || type === 'number';
  }
  return false;
}

export function getActiveEditable() {
  const active = document.activeElement;
  if (isManagedEditable(active)) {
    kbdState.lastEditableTarget = active;
    return active;
  }
  if (kbdState.lastEditableTarget && kbdState.lastEditableTarget.isConnected && !kbdState.lastEditableTarget.disabled) {
    return kbdState.lastEditableTarget;
  }
  const inNotepad = document.body?.classList?.contains('notepad-open');
  return $(inNotepad ? '#notepad-input' : '#latex-input') || state.ta || null;
}

export function snapKeyboardHeightPx(rawHeight) {
  const numeric = Number(rawHeight);
  const base = Number.isFinite(numeric) ? numeric : DEFAULT_KBD_HEIGHT_PX;
  const clamped = clamp(Math.round(base), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (Math.abs(clamped - DEFAULT_KBD_HEIGHT_PX) <= MAGNET_SNAP_RADIUS_PX) {
    return DEFAULT_KBD_HEIGHT_PX;
  }
  return clamped;
}
