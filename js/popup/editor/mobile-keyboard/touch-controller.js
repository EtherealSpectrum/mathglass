import { LIMITS, DEFAULTS } from '../../../core/constants.js';
import { on, clamp } from '../../../core/dom.js';
import { resolveItemForEngine } from '../../../core/math-engine.js';
import { state } from '../../settings/state.js';
import { focusTextareaNoScroll } from '../mobile-spacebar.js';
import {
  MOBILE_KBD_LAYERS,
  DEFAULT_KBD_HEIGHT_PX,
  CLOSE_DRAG_THRESHOLD_PX,
  LONG_PRESS_DELAY_MS,
  LONG_PRESS_SLIDE_DEADZONE_PX,
  LONG_PRESS_VARIANTS,
} from './constants.js';
import {
  kbdState,
  isMobileMode,
  pulseHaptic,
  getManagedInputSelectors,
  isManagedEditable,
  getActiveEditable,
  snapKeyboardHeightPx,
} from './state.js';
import {
  insertCharacter,
  insertSnippetKey,
  performBackspace,
  performSlotJump,
} from './edit-actions.js';
import {
  isMobileWebModeActive,
  openMobileKeyboard,
  closeMobileKeyboard,
  setMobileKeyboardHeight,
  setMobileKeyboardLayer,
  syncSoftKeyboardSuppression,
  applyKeyboardCssVars,
} from './prefs.js';
import { renderKeyTexVisual, renderKeyboardKeys } from './dom-builder.js';

function getVariantsForButton(btn) {
  const key = btn?.dataset?.kbdVariants;
  if (!key) return [];
  return LONG_PRESS_VARIANTS[key] || [];
}

export function hideKeyPopups() {
  if (kbdState.previewPopup) kbdState.previewPopup.classList.remove('active');
  if (kbdState.longPressPopup) {
    kbdState.longPressPopup.classList.remove('active');
    kbdState.longPressPopup.replaceChildren?.();
  }
}

export function cancelActiveKeyPress() {
  if (!kbdState.activeKeyPress) {
    hideKeyPopups();
    return;
  }
  clearTimeout(kbdState.activeKeyPress.timer);
  kbdState.activeKeyPress.keyBtn?.classList?.remove?.('is-pressed');
  kbdState.activeKeyPress = null;
  hideKeyPopups();
}

export function stopBackspaceRepeat() {
  clearTimeout(kbdState.backspaceRepeatTimer);
  clearInterval(kbdState.backspaceRepeatInterval);
  kbdState.backspaceRepeatTimer = null;
  kbdState.backspaceRepeatInterval = null;
}

function showKeyPreviewBubble(keyBtn) {
  if (!kbdState.previewPopup || !kbdState.root || !keyBtn) return;
  const mainEl = keyBtn.querySelector?.('.mg-kbd-mainchar');
  const label = (mainEl?.textContent || keyBtn.dataset?.kbdLabel || keyBtn.dataset?.kbdChar || keyBtn.textContent || '').trim();
  const tex = keyBtn.dataset?.kbdTex || '';
  if (!label && !tex) return;
  renderKeyTexVisual(kbdState.previewPopup, tex, label);
  kbdState.previewPopup.classList.add('active');
  try {
    const rootRect = kbdState.root.getBoundingClientRect();
    const keyRect = keyBtn.getBoundingClientRect();
    if (rootRect.width > 0 && keyRect.width > 0) {
      const centerX = (keyRect.left - rootRect.left) + keyRect.width / 2;
      const topY = (keyRect.top - rootRect.top) - 42;
      kbdState.previewPopup.style.left = `${clamp(centerX, 24, rootRect.width - 24)}px`;
      kbdState.previewPopup.style.top = `${topY}px`;
    }
  } catch { }
}

function openLongPressMenu(press) {
  if (!press || !kbdState.longPressPopup || !kbdState.root) return;
  press.popupOpen = true;
  press.selectedIndex = 0;
  press.hasSlidPastDeadzone = false;
  press.popupAnchorX = Number.isFinite(press.lastX) ? press.lastX : press.startX;
  if (kbdState.previewPopup) kbdState.previewPopup.classList.remove('active');
  pulseHaptic(8);

  const items = [];
  if (typeof document.createElement === 'function') {
    press.variants.forEach((v, idx) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'mg-kbd-longpress-item' + (v.action ? ' is-action-pill' : '') + (idx === 0 ? ' is-selected' : '');
      pill.dataset.variantIdx = String(idx);
      pill.textContent = v.label;
      pill.setAttribute('aria-label', v.action === 'layer' ? 'Λειτουργία TeX (LaTeX)' : v.label);
      items.push(pill);
    });
    kbdState.longPressPopup.replaceChildren?.(...items);
  }
  kbdState.longPressPopup.classList.remove('is-reversed');
  kbdState.longPressPopup.classList.add('active');
  kbdState.longPressPopup.dataset.selectedIdx = '0';

  try {
    const rootRect = kbdState.root.getBoundingClientRect();
    const keyRect = press.keyBtn.getBoundingClientRect();
    if (rootRect.width > 0 && keyRect.width > 0) {
      const keyCenterRelX = (keyRect.left - rootRect.left) + keyRect.width / 2;
      const fingerRelX = Number.isFinite(press.popupAnchorX)
        ? clamp(press.popupAnchorX - rootRect.left, 8, rootRect.width - 8)
        : keyCenterRelX;
      const topY = (keyRect.top - rootRect.top) - 52;
      const popupRect = kbdState.longPressPopup.getBoundingClientRect();
      const popupW = popupRect?.width > 0 ? popupRect.width : Math.max(48, press.variants.length * 42 + 16);
      const pill0Rect = items[0]?.getBoundingClientRect?.();
      const pill0W = pill0Rect?.width > 0 ? pill0Rect.width : 38;

      const pad = 6;
      const pillCenterOffset = pad + pill0W / 2;
      let desiredLeft = fingerRelX - pillCenterOffset;
      if (press.variants.length > 1 && desiredLeft + popupW > rootRect.width - 6) {
        kbdState.longPressPopup.classList.add('is-reversed');
        desiredLeft = fingerRelX - (popupW - pillCenterOffset);
      }
      const clampedLeft = clamp(desiredLeft, 6, Math.max(6, rootRect.width - popupW - 6));
      kbdState.longPressPopup.style.transform = 'none';
      kbdState.longPressPopup.style.left = `${clampedLeft}px`;
      kbdState.longPressPopup.style.top = `${topY}px`;
    }
  } catch { }
}

function updateLongPressSelection(press, clientX) {
  if (!press || !press.popupOpen || !kbdState.longPressPopup || !Number.isFinite(clientX)) return;
  const children = Array.from(kbdState.longPressPopup.children || []);
  if (children.length <= 1) return;

  const anchorX = Number.isFinite(press.popupAnchorX) ? press.popupAnchorX : press.startX;
  const dxFromAnchor = clientX - anchorX;
  if (!press.hasSlidPastDeadzone) {
    if (Math.abs(dxFromAnchor) < LONG_PRESS_SLIDE_DEADZONE_PX) {
      if (press.selectedIndex !== 0) {
        press.selectedIndex = 0;
        kbdState.longPressPopup.dataset.selectedIdx = '0';
        children.forEach((node, idx) => node.classList?.toggle?.('is-selected', idx === 0));
        pulseHaptic(3);
      }
      return;
    }
    press.hasSlidPastDeadzone = true;
  }

  let nextIdx = press.selectedIndex;
  let matchedByRect = false;
  try {
    let bestDist = Infinity;
    let nearestIdx = 0;
    let hasAnyRect = false;
    children.forEach((node, idx) => {
      const r = node.getBoundingClientRect?.();
      if (r && r.width > 0) {
        hasAnyRect = true;
        if (clientX >= r.left - 2 && clientX <= r.right + 2) {
          nextIdx = idx;
          matchedByRect = true;
        }
        const cx = r.left + r.width / 2;
        const dist = Math.abs(clientX - cx);
        if (dist < bestDist) {
          bestDist = dist;
          nearestIdx = idx;
        }
      }
    });
    if (hasAnyRect && !matchedByRect) {
      nextIdx = nearestIdx;
      matchedByRect = true;
    }
  } catch { }

  if (!matchedByRect) {
    const step = Math.trunc(dxFromAnchor / 36);
    nextIdx = clamp(step, 0, children.length - 1);
  }

  if (nextIdx !== press.selectedIndex) {
    press.selectedIndex = nextIdx;
    kbdState.longPressPopup.dataset.selectedIdx = String(nextIdx);
    children.forEach((node, idx) => node.classList?.toggle?.('is-selected', idx === nextIdx));
    pulseHaptic(3);
  }
}

function isOutsideLongPressZone(press, clientX, clientY) {
  if (!press || !press.popupOpen) return false;
  try {
    const popupRect = kbdState.longPressPopup?.getBoundingClientRect?.();
    const keyRect = press.keyBtn?.getBoundingClientRect?.();
    if (popupRect && popupRect.width > 0 && popupRect.height > 0 && keyRect && keyRect.width > 0 && keyRect.height > 0) {
      const minX = Math.min(popupRect.left, keyRect.left) - 34;
      const maxX = Math.max(popupRect.right, keyRect.right) + 34;
      const minY = Math.min(popupRect.top, keyRect.top) - 38;
      const maxY = Math.max(popupRect.bottom, keyRect.bottom) + 28;
      if (Number.isFinite(clientX) && (clientX < minX || clientX > maxX)) return true;
      if (Number.isFinite(clientY) && (clientY < minY || clientY > maxY)) return true;
      return false;
    }
  } catch { }

  const anchorX = Number.isFinite(press.popupAnchorX) ? press.popupAnchorX : press.startX;
  const anchorY = Number.isFinite(press.startY) ? press.startY : 0;
  const dx = Number.isFinite(clientX) ? (clientX - anchorX) : 0;
  const dy = Number.isFinite(clientY) ? (clientY - anchorY) : 0;
  const maxHoriz = Math.max(96, (press.variants?.length || 1) * 44 + 42);
  return dy < -95 || dy > 44 || Math.abs(dx) > maxHoriz;
}

function commitVariant(rawVariant) {
  if (!rawVariant) return;
  const variant = resolveItemForEngine(rawVariant);
  pulseHaptic(4);
  if (variant.action === 'layer') {
    setMobileKeyboardLayer(variant.targetLayer || 'latex', true);
    return;
  }
  if (variant.before !== undefined) {
    insertSnippetKey(variant.before, variant.after || '');
    return;
  }
  if (variant.ch !== undefined) {
    insertCharacter(variant.ch);
    if (kbdState.shiftMode === 'once') {
      kbdState.shiftMode = 'off';
      renderKeyboardKeys();
    }
  }
}

function handleImmediateActionKey(btn) {
  if (!btn) return false;
  const action = btn.dataset.kbdAction;
  if (action === 'shift') {
    pulseHaptic(4);
    kbdState.shiftMode = kbdState.shiftMode === 'off' ? 'once' : (kbdState.shiftMode === 'once' ? 'caps' : 'off');
    renderKeyboardKeys();
    return true;
  }
  if (action === 'sympage') {
    pulseHaptic(4);
    kbdState.symPage = kbdState.symPage === 0 ? 1 : 0;
    renderKeyboardKeys();
    return true;
  }
  if (action === 'layer') {
    pulseHaptic(4);
    setMobileKeyboardLayer(btn.dataset.kbdTargetLayer || 'latex', true);
    return true;
  }
  if (action === 'globe') {
    pulseHaptic(4);
    const cur = MOBILE_KBD_LAYERS.includes(state.mobileKbdLayer) ? state.mobileKbdLayer : DEFAULTS.mobileKbdLayer;
    const nextLang = cur === 'el' ? 'en' : (cur === 'en' ? 'el' : (kbdState.lastLangLayer === 'en' ? 'en' : 'el'));
    setMobileKeyboardLayer(nextLang, true);
    return true;
  }
  if (action === 'enter') {
    pulseHaptic(4);
    insertCharacter('\n');
    return true;
  }
  if (action === 'backspace') {
    pulseHaptic(4);
    performBackspace();
    return true;
  }
  return false;
}

function commitStandardKey(btn) {
  if (!btn) return;
  pulseHaptic(4);
  if (btn.dataset.kbdBefore !== undefined) {
    insertSnippetKey(btn.dataset.kbdBefore, btn.dataset.kbdAfter || '');
    return;
  }
  if (btn.dataset.kbdChar !== undefined) {
    insertCharacter(btn.dataset.kbdChar);
    if (kbdState.shiftMode === 'once') {
      kbdState.shiftMode = 'off';
      renderKeyboardKeys();
    }
  }
}

export function wireKeyboardDragResize(dragHandle, reopenBar, sig) {
  let drag = null;
  const DRAG_SLOP = 5;

  if (dragHandle) {
    on(dragHandle, 'mousedown', e => e.preventDefault(), false, sig);
    on(dragHandle, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const target = getActiveEditable();
      if (target) focusTextareaNoScroll(target);
      drag = {
        mode: 'resize',
        pointerId: e.pointerId,
        startY: e.clientY,
        startVisibleH: kbdState.visibleHeight || state.mobileKbdHeight || DEFAULT_KBD_HEIGHT_PX,
        dragging: false,
      };
      try { dragHandle.setPointerCapture(e.pointerId); } catch { }
    }, { passive: false }, sig);
  }

  if (reopenBar) {
    on(reopenBar, 'mousedown', e => e.preventDefault(), false, sig);
    on(reopenBar, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const target = getActiveEditable();
      if (target) focusTextareaNoScroll(target);
      drag = {
        mode: 'reopen',
        pointerId: e.pointerId,
        startY: e.clientY,
        startVisibleH: 0,
        dragging: false,
      };
      try { reopenBar.setPointerCapture(e.pointerId); } catch { }
    }, { passive: false }, sig);
  }

  const onMove = e => {
    if (!drag) return;
    if (e.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const dyUp = drag.startY - e.clientY;
    if (!drag.dragging) {
      if (Math.abs(dyUp) < DRAG_SLOP) return;
      drag.dragging = true;
      dragHandle?.classList?.add?.('is-dragging');
      document.body?.classList?.add?.('is-kbd-resizing');
      if (drag.mode === 'reopen' && dyUp > 0 && !kbdState.open) {
        openMobileKeyboard({ visibleHeightPx: Math.max(28, Math.round(dyUp)) });
      }
    }
    if (!kbdState.open) return;

    const rawH = drag.startVisibleH + dyUp;
    if (rawH < LIMITS.mobileKbdHeight.min) {
      kbdState.visibleHeight = clamp(Math.round(rawH), 0, LIMITS.mobileKbdHeight.min);
      applyKeyboardCssVars();
    } else {
      const snapped = snapKeyboardHeightPx(rawH);
      kbdState.visibleHeight = snapped;
      setMobileKeyboardHeight(snapped, false);
    }
  };

  const endDrag = e => {
    if (!drag) return;
    if (e?.pointerId !== undefined && drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const cur = drag;
    drag = null;
    dragHandle?.classList?.remove?.('is-dragging');
    document.body?.classList?.remove?.('is-kbd-resizing');
    try {
      (cur.mode === 'reopen' ? reopenBar : dragHandle)?.releasePointerCapture?.(e?.pointerId ?? cur.pointerId);
    } catch { }

    if (!cur.dragging) {
      if (cur.mode === 'reopen' && e?.type === 'pointerup') {
        openMobileKeyboard();
        pulseHaptic(4);
      }
      return;
    }

    if (cur.mode === 'reopen' && !kbdState.open) {
      return;
    }

    if (kbdState.visibleHeight <= CLOSE_DRAG_THRESHOLD_PX) {
      closeMobileKeyboard();
    } else if (kbdState.visibleHeight >= LIMITS.mobileKbdHeight.min) {
      setMobileKeyboardHeight(snapKeyboardHeightPx(kbdState.visibleHeight), true);
    } else {
      applyKeyboardCssVars();
    }
  };

  on(window, 'pointermove', onMove, false, sig);
  on(window, 'pointerup', endDrag, false, sig);
  on(window, 'pointercancel', endDrag, false, sig);
  on(window, 'blur', endDrag, false, sig);
}

export function bindKeyboardTouchHandlers({ sig, onToggleClipboard }) {
  const { root, clipboardBtn } = kbdState;

  if (clipboardBtn) {
    let lastClipboardTapAt = 0;
    on(clipboardBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(clipboardBtn, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      lastClipboardTapAt = Date.now();
      pulseHaptic(3);
      onToggleClipboard();
    }, { passive: false }, sig);
    on(clipboardBtn, 'click', e => {
      if ((Date.now() - lastClipboardTapAt) <= 350) {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        return;
      }
      e?.preventDefault?.();
      e?.stopPropagation?.();
      pulseHaptic(3);
      onToggleClipboard();
    }, false, sig);
  }

  on(root, 'mousedown', e => {
    if (e.target?.closest?.('textarea, input, .mg-kbd-cb-modal-card')) return;
    e.preventDefault();
  }, false, sig);
  on(root, 'contextmenu', e => e.preventDefault(), false, sig);
  on(root, 'selectstart', e => {
    if (e.target?.closest?.('textarea, input')) return;
    e.preventDefault();
  }, false, sig);
  on(root, 'touchmove', e => {
    if (kbdState.activeKeyPress) e.preventDefault();
  }, { passive: false }, sig);

  on(root, 'pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (e.target?.closest?.('.mg-kbd-drag-handle, .mg-spacebar-trackpad, .mg-history-btn, .mg-kbd-clipboard-btn, .mg-kbd-cb-header, .mg-kbd-clipboard-panel')) {
      return;
    }

    e.preventDefault();

    const toolBtn = e.target?.closest?.('.mg-kbd-tool-btn');
    if (toolBtn) {
      pulseHaptic(3);
      if (toolBtn.dataset.kbdTool === 'close') closeMobileKeyboard();
      else if (toolBtn.dataset.kbdTool === 'tab') performSlotJump();
      return;
    }

    const keyBtn = e.target?.closest?.('.mg-kbd-key');
    if (!keyBtn) return;

    if (handleImmediateActionKey(keyBtn)) {
      if (keyBtn.dataset.kbdAction === 'backspace') {
        stopBackspaceRepeat();
        kbdState.backspaceRepeatTimer = setTimeout(() => {
          kbdState.backspaceRepeatInterval = setInterval(() => {
            performBackspace();
          }, 65);
        }, 380);
      }
      return;
    }

    cancelActiveKeyPress();
    keyBtn.classList?.add?.('is-pressed');
    showKeyPreviewBubble(keyBtn);

    const variants = getVariantsForButton(keyBtn);
    const press = {
      pointerId: e.pointerId,
      keyBtn,
      variants,
      popupOpen: false,
      popupReversed: false,
      hasSlidPastDeadzone: false,
      selectedIndex: 0,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      popupAnchorX: e.clientX,
      timer: null,
    };
    kbdState.activeKeyPress = press;

    if (variants.length > 0) {
      press.timer = setTimeout(() => {
        if (kbdState.activeKeyPress === press) {
          openLongPressMenu(press);
        }
      }, LONG_PRESS_DELAY_MS);
    }
    try { root.setPointerCapture?.(e.pointerId); } catch { }
  }, { passive: false }, sig);

  on(window, 'pointermove', e => {
    const press = kbdState.activeKeyPress;
    if (!press) return;
    if (e.pointerId !== undefined && press.pointerId !== undefined && e.pointerId !== press.pointerId) return;
    if (Number.isFinite(e.clientX)) press.lastX = e.clientX;
    if (Number.isFinite(e.clientY)) press.lastY = e.clientY;
    if (!press.popupOpen) return;
    if (isOutsideLongPressZone(press, e.clientX, e.clientY)) {
      const pointerId = press.pointerId;
      cancelActiveKeyPress();
      try { root?.releasePointerCapture?.(e?.pointerId ?? pointerId); } catch { }
      return;
    }
    updateLongPressSelection(press, e.clientX);
  }, false, sig);

  const finishKeyPointer = e => {
    stopBackspaceRepeat();
    const press = kbdState.activeKeyPress;
    if (!press) return;
    if (e?.pointerId !== undefined && press.pointerId !== undefined && e.pointerId !== press.pointerId) return;

    clearTimeout(press.timer);
    press.keyBtn?.classList?.remove?.('is-pressed');
    kbdState.activeKeyPress = null;
    try { root?.releasePointerCapture?.(e?.pointerId ?? press.pointerId); } catch { }

    const committedPopup = press.popupOpen;
    const chosenVariant = committedPopup ? press.variants[press.selectedIndex] : null;
    hideKeyPopups();

    if (e?.type === 'pointerup') {
      if (committedPopup && chosenVariant) {
        commitVariant(chosenVariant);
      } else if (!committedPopup) {
        commitStandardKey(press.keyBtn);
      }
    }
  };

  on(window, 'pointerup', finishKeyPointer, false, sig);
  on(window, 'pointercancel', finishKeyPointer, false, sig);
  on(window, 'blur', finishKeyPointer, false, sig);

  if (typeof document.addEventListener === 'function') {
    on(document, 'pointerdown', e => {
      const editable = e.target?.closest?.(getManagedInputSelectors());
      if (isManagedEditable(editable)) {
        kbdState.lastEditableTarget = editable;
        kbdState.lastPointerTapAt = performance.now();
      }
    }, true, sig);

    on(document, 'pointerup', e => {
      const editable = e.target?.closest?.(getManagedInputSelectors());
      if (!isManagedEditable(editable)) return;
      if (!isMobileMode() || state.mobileKbdEnabled === false || isMobileWebModeActive()) return;
      if (performance.now() < kbdState.suppressAutoOpenUntil) return;
      syncSoftKeyboardSuppression();
      try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
      kbdState.historyBridge?.sync?.();
      if (!kbdState.open) openMobileKeyboard();
    }, true, sig);

    on(document, 'focusin', e => {
      const target = e.target;
      const managed = target?.closest?.(getManagedInputSelectors());
      if (!managed || !isManagedEditable(managed)) {
        if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') && isMobileMode()) {
          if (kbdState.open) closeMobileKeyboard();
          try { window.MathGlassAndroid?.setSoftKeyboardSuppressed?.(false); } catch { }
        }
        return;
      }
      kbdState.lastEditableTarget = managed;
      kbdState.historyBridge?.sync?.();
      if (!isMobileMode() || state.mobileKbdEnabled === false || isMobileWebModeActive()) return;
      syncSoftKeyboardSuppression();
      try { window.MathGlassAndroid?.hideSoftKeyboard?.(); } catch { }
      const tappedRecently = performance.now() - kbdState.lastPointerTapAt < 600;
      if (tappedRecently && performance.now() >= kbdState.suppressAutoOpenUntil && !kbdState.open) {
        openMobileKeyboard();
      }
    }, true, sig);
  }
}
