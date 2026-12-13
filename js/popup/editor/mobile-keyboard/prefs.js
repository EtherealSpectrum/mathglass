import { KEYS, DEFAULTS, LIMITS } from '../../../core/constants.js';
import { $, clamp } from '../../../core/dom.js';
import { set, mirrorSet } from '../../../core/storage.js';
import { state } from '../../settings/state.js';
import { MOBILE_KBD_LAYERS, DEFAULT_KBD_HEIGHT_PX } from './constants.js';
import { kbdState, isMobileMode, isTouchMode, getManagedInputSelectors } from './state.js';

export function isMobileKeyboardOpen() {
  return kbdState.open;
}

export function getMobileKeyboardVisibleHeight() {
  return kbdState.open ? kbdState.visibleHeight : 0;
}

export function isMobileWebModeActive() {
  return kbdState.webModeActive || document.documentElement?.getAttribute?.('data-web-mode') === 'true';
}

export function syncSoftKeyboardSuppression() {
  const active = isMobileMode() && state.mobileKbdEnabled !== false && !isMobileWebModeActive();
  document.documentElement?.setAttribute?.('data-custom-kbd', active ? 'true' : 'false');
  if (typeof document.querySelectorAll !== 'function') return;
  for (const el of document.querySelectorAll(getManagedInputSelectors())) {
    if (active) {
      el.setAttribute('inputmode', 'none');
    } else if (el.getAttribute('inputmode') === 'none') {
      el.removeAttribute('inputmode');
    }
  }
  try { window.MathGlassAndroid?.setSoftKeyboardSuppressed?.(active); } catch { }
}

export function applyKeyboardCssVars() {
  const rootStyle = document.documentElement?.style;
  if (!rootStyle) return;
  const height = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  const scale = clamp(Number(state.mobileKbdKeyScale) || DEFAULTS.mobileKbdKeyScale, LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max);
  const visible = clamp(Math.round(Number(kbdState.visibleHeight) || height), 0, LIMITS.mobileKbdHeight.max);
  rootStyle.setProperty('--mg-kbd-height', `${height}px`);
  rootStyle.setProperty('--mg-kbd-visible-height', `${visible}px`);
  rootStyle.setProperty('--mg-kbd-key-scale', scale.toFixed(2));
  if (kbdState.root) {
    kbdState.root.classList.toggle('is-partially-lowered', kbdState.open && visible < LIMITS.mobileKbdHeight.min);
  }
}

export function syncReopenBarVisibility() {
  if (!kbdState.reopenBar) return;
  const show = !kbdState.open && isTouchMode() && state.mobileKbdEnabled !== false && !isMobileWebModeActive();
  kbdState.reopenBar.classList.toggle('is-visible', show);
  kbdState.reopenBar.setAttribute('aria-hidden', String(!show));
}

export function setMobileWebModeActive(active) {
  kbdState.webModeActive = Boolean(active);
  document.documentElement?.setAttribute?.('data-web-mode', kbdState.webModeActive ? 'true' : 'false');
  if (kbdState.webModeActive) {
    closeMobileKeyboard();
    try { window.__closeLatexAutocomplete?.(); } catch { }
  }
  syncSoftKeyboardSuppression();
  syncReopenBarVisibility();
  return kbdState.webModeActive;
}

export function openMobileKeyboard({ heightPx, visibleHeightPx } = {}) {
  if (!kbdState.root || isMobileWebModeActive()) return;
  if (typeof heightPx === 'number' && Number.isFinite(heightPx)) {
    setMobileKeyboardHeight(heightPx, false);
  }
  const fullH = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (typeof visibleHeightPx === 'number' && Number.isFinite(visibleHeightPx)) {
    kbdState.visibleHeight = clamp(Math.round(visibleHeightPx), 0, LIMITS.mobileKbdHeight.max);
  } else {
    kbdState.visibleHeight = fullH;
  }
  kbdState.open = true;
  applyKeyboardCssVars();
  kbdState.root.classList.add('active');
  kbdState.root.setAttribute('aria-hidden', 'false');
  document.documentElement?.setAttribute?.('data-kbd-open', 'true');
  syncReopenBarVisibility();
  syncSoftKeyboardSuppression();
  kbdState.historyBridge?.sync?.();
  if (isMobileMode()) {
    try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
  }
  requestAnimationFrame(() => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  });
}

export function closeMobileKeyboard() {
  kbdState.onStopBackspaceRepeat?.();
  kbdState.onCancelKeyPress?.();
  kbdState.onCloseClipboard?.();
  kbdState.open = false;
  kbdState.visibleHeight = clamp(Math.round(Number(state.mobileKbdHeight) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  if (kbdState.root) {
    kbdState.root.classList.remove('active', 'is-partially-lowered');
    kbdState.root.setAttribute('aria-hidden', 'true');
  }
  document.documentElement?.setAttribute?.('data-kbd-open', 'false');
  applyKeyboardCssVars();
  syncReopenBarVisibility();
  requestAnimationFrame(() => {
    window.__refreshLatexCaret?.(false);
    window.__refreshNotepadCaret?.(false);
  });
}

export function toggleMobileKeyboard() {
  if (kbdState.open) closeMobileKeyboard();
  else openMobileKeyboard();
  return kbdState.open;
}

export function setMobileKeyboardHeight(heightPx, shouldPersist = true) {
  const v = clamp(Math.round(Number(heightPx) || DEFAULT_KBD_HEIGHT_PX), LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max);
  state.mobileKbdHeight = v;
  if (!kbdState.open || kbdState.visibleHeight >= LIMITS.mobileKbdHeight.min) {
    kbdState.visibleHeight = v;
  }
  applyKeyboardCssVars();
  const slider = $('#mobile-kbd-height-slider');
  const label = $('#mobile-kbd-height-val');
  if (slider && Number(slider.value) !== v) slider.value = String(v);
  if (label) label.textContent = `${v}px`;
  if (shouldPersist) set(KEYS.mobileKbdHeight, v);
  else mirrorSet(KEYS.mobileKbdHeight, v);
  return v;
}

export function setMobileKeyboardKeyScale(scale, shouldPersist = true) {
  const v = Math.round(clamp(Number(scale) || DEFAULTS.mobileKbdKeyScale, LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max) * 100) / 100;
  state.mobileKbdKeyScale = v;
  applyKeyboardCssVars();
  const label = $('#mobile-kbd-size-label');
  if (label) label.value = String(Math.round(v * 100));
  if (shouldPersist) set(KEYS.mobileKbdKeyScale, v);
  else mirrorSet(KEYS.mobileKbdKeyScale, v);
  return v;
}

export function setMobileKeyboardLayer(layer, shouldPersist = true) {
  const next = MOBILE_KBD_LAYERS.includes(layer) ? layer : DEFAULTS.mobileKbdLayer;
  if (next === 'el' || next === 'en') kbdState.lastLangLayer = next;
  if (next === 'sym' && state.mobileKbdLayer !== 'sym') kbdState.symPage = 0;
  kbdState.onCloseClipboard?.();
  state.mobileKbdLayer = next;
  kbdState.onRenderKeys?.();
  if (shouldPersist) set(KEYS.mobileKbdLayer, next);
  else mirrorSet(KEYS.mobileKbdLayer, next);
  return next;
}

export function setMobileKeyboardHaptic(enabled, shouldPersist = true) {
  const onFlag = enabled !== false;
  state.mobileKbdHaptic = onFlag;
  const btn = $('#mobile-kbd-haptic-toggle');
  if (btn) {
    btn.classList.toggle('active', onFlag);
    btn.setAttribute('aria-pressed', String(onFlag));
    btn.textContent = onFlag ? 'Δόνηση Πλήκτρων: ΕΝΕΡΓΗ' : 'Δόνηση Πλήκτρων: ΑΝΕΝΕΡΓΗ';
  }
  if (shouldPersist) set(KEYS.mobileKbdHaptic, onFlag);
  else mirrorSet(KEYS.mobileKbdHaptic, onFlag);
  return onFlag;
}

export function setMobileKeyboardEnabled(enabled, shouldPersist = true) {
  const onFlag = enabled !== false;
  state.mobileKbdEnabled = onFlag;
  const btn = $('#mobile-kbd-enabled-toggle');
  if (btn) {
    btn.classList.toggle('active', onFlag);
    btn.setAttribute('aria-pressed', String(onFlag));
    btn.textContent = onFlag ? 'Ενσωματωμένο Πληκτρολόγιο: ΕΝΕΡΓΟ' : 'Ενσωματωμένο Πληκτρολόγιο: ΑΝΕΝΕΡΓΟ';
  }
  syncSoftKeyboardSuppression();
  if (!onFlag && isMobileMode() && kbdState.open) closeMobileKeyboard();
  syncReopenBarVisibility();
  if (shouldPersist) set(KEYS.mobileKbdEnabled, onFlag);
  else mirrorSet(KEYS.mobileKbdEnabled, onFlag);
  return onFlag;
}

export function applyMobileKeyboardPrefs() {
  applyKeyboardCssVars();
  syncSoftKeyboardSuppression();
  setMobileKeyboardEnabled(state.mobileKbdEnabled, false);
  setMobileKeyboardHeight(state.mobileKbdHeight, false);
  setMobileKeyboardKeyScale(state.mobileKbdKeyScale, false);
  setMobileKeyboardLayer(state.mobileKbdLayer, false);
  setMobileKeyboardHaptic(state.mobileKbdHaptic, false);
  syncReopenBarVisibility();
}
