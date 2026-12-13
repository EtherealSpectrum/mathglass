import { CLIPBOARD_EMPTY_TEXT } from './storage.js';

const LONG_PRESS_MENU_DELAY_MS = 420;
const CLIP_TAP_SLOP_PX = 18;
const CLIP_SCROLL_SLOP_PX = 8;

const SVG = {
  backArrow: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>',
  pencil: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"></path></svg>',
  close: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>',
  pin: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17v5"></path><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path></svg>',
  unpin: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"></line><path d="M12 17v5"></path><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"></path><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"></path></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>',
  paste: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"></rect><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path></svg>',
  clock: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>',
};

function bindInstantTap(btn, handler) {
  let lastPointerTapAt = 0;
  btn.addEventListener?.('mousedown', e => e.preventDefault?.());
  btn.addEventListener?.('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (btn.disabled) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    lastPointerTapAt = Date.now();
    handler(e);
  });
  btn.addEventListener?.('click', e => {
    if ((Date.now() - lastPointerTapAt) <= 350) {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      return;
    }
    if (btn.disabled) return;
    e?.preventDefault?.();
    e?.stopPropagation?.();
    handler(e);
  });
}

function formatSelectedLabel(count) {
  if (count <= 0) return 'Επιλογή αντικειμένων';
  return `${count} ${count === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}`;
}

function formatDeletedLabel(count) {
  return `${count} ${count === 1 ? 'αντικείμενο διαγράφηκε' : 'αντικείμενα διαγράφηκαν'}`;
}

export function createClipboardFormModal({ mode = 'add', item = null, pulseHaptic, onSubmit, onClose }) {
  if (typeof document.createElement !== 'function') return null;

  const overlay = document.createElement('div');
  overlay.className = 'mg-kbd-cb-modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', mode === 'edit' ? 'Επεξεργασία αντικειμένου' : 'Πρόσθεσε νέο Αντικείμενο');

  const card = document.createElement('div');
  card.className = 'mg-kbd-cb-modal-card';

  const title = document.createElement('h3');
  title.className = 'mg-kbd-cb-modal-title';
  title.textContent = mode === 'edit' ? 'Επεξεργασία αντικειμένου' : 'Πρόσθεσε νέο Αντικείμενο';

  const textarea = document.createElement('textarea');
  textarea.className = 'mg-kbd-cb-modal-input';
  textarea.rows = 3;
  textarea.placeholder = 'Πληκτρολογήστε κείμενο ή LaTeX για καρφίτσωμα…';
  textarea.value = mode === 'edit' && item ? item.text : '';
  textarea.spellcheck = false;

  const actions = document.createElement('div');
  actions.className = 'mg-kbd-cb-modal-actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'mg-kbd-cb-modal-btn is-cancel';
  cancelBtn.textContent = 'Ακύρωση';

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'mg-kbd-cb-modal-btn is-save';
  saveBtn.textContent = 'Αποθήκευση';

  const syncSaveDisabled = () => {
    saveBtn.disabled = !textarea.value.trim();
  };
  syncSaveDisabled();

  const submit = () => {
    const val = textarea.value;
    if (!val.trim()) return;
    pulseHaptic(4);
    onSubmit(val);
  };

  const openedAt = Date.now();
  textarea.addEventListener('input', syncSaveDisabled);
  textarea.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.getModifierState?.('AltGraph') && e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
  });
  cancelBtn.addEventListener('click', () => {
    pulseHaptic(3);
    onClose();
  });
  saveBtn.addEventListener('click', submit);
  overlay.addEventListener('click', e => {
    if (e.target === overlay && (Date.now() - openedAt) > 300) onClose();
  });

  actions.append(cancelBtn, saveBtn);
  card.append(title, textarea, actions);
  overlay.appendChild(card);
  document.body?.appendChild?.(overlay);

  requestAnimationFrame(() => {
    try {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    } catch { }
  });

  return overlay;
}

export function createClipboardContextMenu({ item, onPaste, onTogglePin, onEdit, onDelete, onClose }) {
  if (!item || typeof document.createElement !== 'function') return null;

  const overlay = document.createElement('div');
  overlay.className = 'mg-kbd-cb-menu-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Ενέργειες αντικειμένου προχείρου');

  const menu = document.createElement('div');
  menu.className = 'mg-kbd-cb-menu-card';

  const preview = document.createElement('div');
  preview.className = 'mg-kbd-cb-menu-preview';
  preview.textContent = item.text;
  menu.appendChild(preview);

  const actions = [
    { id: 'paste', label: 'Επικόλληση', icon: SVG.paste, run: onPaste },
    item.pinned
      ? { id: 'unpin', label: 'Ξεκαρφίτσωμα', icon: SVG.unpin, run: onTogglePin }
      : { id: 'pin', label: 'Καρφίτσωμα', icon: SVG.pin, run: onTogglePin },
    { id: 'edit', label: 'Επεξεργασία', icon: SVG.pencil, run: onEdit },
    { id: 'delete', label: 'Διαγραφή', icon: SVG.trash, danger: true, run: onDelete },
  ];

  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mg-kbd-cb-menu-btn' + (act.danger ? ' is-danger' : '');
    btn.dataset.cbMenuAction = act.id;
    const iconSpan = document.createElement('span');
    iconSpan.className = 'mg-kbd-cb-menu-icon';
    iconSpan.innerHTML = act.icon;
    const labelSpan = document.createElement('span');
    labelSpan.className = 'mg-kbd-cb-menu-label';
    labelSpan.textContent = act.label;
    btn.append(iconSpan, labelSpan);
    bindInstantTap(btn, () => act.run());
    menu.appendChild(btn);
  }

  const menuOpenedAt = Date.now();
  overlay.addEventListener('mousedown', e => {
    if (e.target === overlay) e.preventDefault();
  });
  overlay.addEventListener('click', e => {
    if (e.target === overlay && (Date.now() - menuOpenedAt) > 300) onClose();
  });

  overlay.appendChild(menu);
  document.body?.appendChild?.(overlay);
  return overlay;
}

export function renderClipboardHeaderBar(headerBarEl, {
  selectMode,
  selectedIds,
  items,
  pulseHaptic,
  onBack,
  onEnterSelectMode,
  onExitSelectMode,
  onDeleteSelected,
  onTogglePinSelected,
  onOpenAddModal,
}) {
  if (!headerBarEl || typeof document.createElement !== 'function') return;
  headerBarEl.replaceChildren?.();

  if (!selectMode) {
    const left = document.createElement('div');
    left.className = 'mg-kbd-cb-head-left';

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-back-btn';
    backBtn.dataset.cbAction = 'back';
    backBtn.setAttribute('tabindex', '-1');
    backBtn.title = 'Επιστροφή στο πληκτρολόγιο';
    backBtn.setAttribute('aria-label', 'Επιστροφή στο πληκτρολόγιο');
    backBtn.innerHTML = SVG.backArrow;
    bindInstantTap(backBtn, () => {
      pulseHaptic(3);
      onBack();
    });

    const title = document.createElement('span');
    title.className = 'mg-kbd-cb-title';
    title.textContent = 'Πρόχειρο';
    left.append(backBtn, title);

    const right = document.createElement('div');
    right.className = 'mg-kbd-cb-head-right';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-edit-btn';
    editBtn.dataset.cbAction = 'select-mode';
    editBtn.setAttribute('tabindex', '-1');
    editBtn.title = 'Επιλογή αντικειμένων';
    editBtn.setAttribute('aria-label', 'Επιλογή αντικειμένων');
    editBtn.innerHTML = SVG.pencil;
    bindInstantTap(editBtn, () => {
      pulseHaptic(3);
      onEnterSelectMode();
    });

    right.appendChild(editBtn);
    headerBarEl.append(left, right);
    return;
  }

  const left = document.createElement('div');
  left.className = 'mg-kbd-cb-head-left';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-cancel-select-btn';
  cancelBtn.dataset.cbAction = 'cancel-select';
  cancelBtn.setAttribute('tabindex', '-1');
  cancelBtn.title = 'Έξοδος από επιλογή';
  cancelBtn.setAttribute('aria-label', 'Έξοδος από επιλογή');
  cancelBtn.innerHTML = SVG.close;
  bindInstantTap(cancelBtn, () => {
    pulseHaptic(3);
    onExitSelectMode();
  });

  const countLabel = document.createElement('span');
  countLabel.className = 'mg-kbd-cb-title mg-kbd-cb-select-label';
  countLabel.textContent = formatSelectedLabel(selectedIds.size);
  left.append(cancelBtn, countLabel);

  const right = document.createElement('div');
  right.className = 'mg-kbd-cb-head-right';

  const hasSelection = selectedIds.size > 0;
  const selectedItems = items.filter(it => selectedIds.has(it.id));
  const allSelectedPinned = hasSelection && selectedItems.every(it => it.pinned);

  const trashBtn = document.createElement('button');
  trashBtn.type = 'button';
  trashBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-action-btn is-trash';
  trashBtn.dataset.cbAction = 'delete-selected';
  trashBtn.setAttribute('tabindex', '-1');
  trashBtn.disabled = !hasSelection;
  trashBtn.setAttribute('aria-disabled', String(!hasSelection));
  trashBtn.title = 'Διαγραφή επιλεγμένων';
  trashBtn.setAttribute('aria-label', 'Διαγραφή επιλεγμένων');
  trashBtn.innerHTML = SVG.trash;
  bindInstantTap(trashBtn, () => {
    if (!selectedIds.size) return;
    pulseHaptic(4);
    onDeleteSelected();
  });

  const pinBtn = document.createElement('button');
  pinBtn.type = 'button';
  pinBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-action-btn is-pin';
  pinBtn.dataset.cbAction = 'pin-selected';
  pinBtn.setAttribute('tabindex', '-1');
  pinBtn.disabled = !hasSelection;
  pinBtn.setAttribute('aria-disabled', String(!hasSelection));
  pinBtn.title = allSelectedPinned ? 'Ξεκαρφίτσωμα επιλεγμένων' : 'Καρφίτσωμα επιλεγμένων';
  pinBtn.setAttribute('aria-label', pinBtn.title);
  pinBtn.innerHTML = allSelectedPinned ? SVG.unpin : SVG.pin;
  bindInstantTap(pinBtn, () => {
    if (!selectedIds.size) return;
    pulseHaptic(4);
    onTogglePinSelected();
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'mg-kbd-tool-btn mg-kbd-cb-action-btn is-add';
  addBtn.dataset.cbAction = 'add-item';
  addBtn.setAttribute('tabindex', '-1');
  addBtn.disabled = hasSelection;
  addBtn.setAttribute('aria-disabled', String(hasSelection));
  addBtn.title = 'Πρόσθεσε νέο Αντικείμενο';
  addBtn.setAttribute('aria-label', 'Πρόσθεσε νέο Αντικείμενο');
  addBtn.innerHTML = SVG.plus;
  bindInstantTap(addBtn, () => {
    if (selectedIds.size > 0) return;
    pulseHaptic(3);
    onOpenAddModal();
  });

  right.append(trashBtn, pinBtn, addBtn);
  headerBarEl.append(left, right);
}

function buildClipboardItemNode(item, listScrollEl, { selectMode, isSelected, onToggleSelect, onPaste, onOpenMenu }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mg-kbd-clipboard-item'
    + (item.pinned ? ' is-pinned' : '')
    + (selectMode ? ' is-selectable' : '')
    + (isSelected ? ' is-selected' : '');
  btn.setAttribute('role', 'listitem');
  btn.setAttribute('tabindex', '-1');
  btn.dataset.clipId = item.id;
  btn.title = selectMode ? 'Επιλογή αντικειμένου' : 'Πάτημα για επικόλληση · Παρατεταμένα για επιλογές';

  if (selectMode) {
    const checkEl = document.createElement('span');
    checkEl.className = 'mg-kbd-cb-check' + (isSelected ? ' checked' : '');
    checkEl.setAttribute('aria-hidden', 'true');
    if (isSelected) checkEl.innerHTML = SVG.check;
    btn.appendChild(checkEl);
  }

  const textEl = document.createElement('span');
  textEl.className = 'mg-kbd-clipboard-item-text';
  textEl.textContent = item.text;
  btn.appendChild(textEl);

  let gesture = null;
  let lastTapAt = 0;

  const clearLongPressTimer = () => {
    if (gesture?.longPressTimer) {
      clearTimeout(gesture.longPressTimer);
      gesture.longPressTimer = null;
    }
  };

  btn.addEventListener?.('mousedown', e => e.preventDefault());
  btn.addEventListener?.('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectMode) onOpenMenu(item);
  });
  btn.addEventListener?.('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    gesture = {
      pointerId: e.pointerId,
      startX: Number(e.clientX) || 0,
      startY: Number(e.clientY) || 0,
      startScrollTop: listScrollEl.scrollTop || 0,
      moved: false,
      longPressed: false,
      longPressTimer: null,
    };
    if (!selectMode) {
      gesture.longPressTimer = setTimeout(() => {
        if (!gesture || gesture.moved) return;
        gesture.longPressed = true;
        onOpenMenu(item);
      }, LONG_PRESS_MENU_DELAY_MS);
    }
  });
  btn.addEventListener?.('pointermove', e => {
    if (!gesture) return;
    if (e.pointerId !== undefined && gesture.pointerId !== undefined && e.pointerId !== gesture.pointerId) return;
    const dx = (Number(e.clientX) || gesture.startX) - gesture.startX;
    const dy = (Number(e.clientY) || gesture.startY) - gesture.startY;
    const scrollDelta = Math.abs((listScrollEl.scrollTop || 0) - gesture.startScrollTop);
    if (Math.hypot(dx, dy) > CLIP_TAP_SLOP_PX || scrollDelta > CLIP_SCROLL_SLOP_PX) {
      gesture.moved = true;
      clearLongPressTimer();
    }
  });
  btn.addEventListener?.('pointercancel', () => {
    clearLongPressTimer();
    if (gesture) {
      const scrollDelta = Math.abs((listScrollEl.scrollTop || 0) - gesture.startScrollTop);
      if (scrollDelta > 4) gesture.moved = true;
    }
  });
  btn.addEventListener?.('pointerup', e => {
    if (!gesture) return;
    if (e.pointerId !== undefined && gesture.pointerId !== undefined && e.pointerId !== gesture.pointerId) return;
    const cur = gesture;
    clearLongPressTimer();
    gesture = null;
    const scrollDelta = Math.abs((listScrollEl.scrollTop || 0) - cur.startScrollTop);
    const recentlyScrolled = (Date.now() - (listScrollEl._mgLastScrollAt || 0)) <= 120;
    if (cur.longPressed || cur.moved || scrollDelta > CLIP_SCROLL_SLOP_PX || recentlyScrolled) return;
    lastTapAt = Date.now();
    e.preventDefault?.();
    e.stopPropagation?.();
    if (selectMode) onToggleSelect(item.id);
    else onPaste?.(item.text);
  });
  btn.addEventListener?.('click', e => {
    if ((Date.now() - lastTapAt) <= 350) {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      return;
    }
    const recentlyScrolled = (Date.now() - (listScrollEl._mgLastScrollAt || 0)) <= 120;
    if (recentlyScrolled || gesture?.moved || gesture?.longPressed) {
      clearLongPressTimer();
      gesture = null;
      return;
    }
    clearLongPressTimer();
    gesture = null;
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (selectMode) onToggleSelect(item.id);
    else onPaste?.(item.text);
  });

  return btn;
}

function buildUndoBanner(undoState, onUndo) {
  if (!undoState) return null;
  const banner = document.createElement('div');
  banner.className = 'mg-kbd-cb-undo-banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const msg = document.createElement('span');
  msg.className = 'mg-kbd-cb-undo-msg';
  msg.textContent = formatDeletedLabel(undoState.count);

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'mg-kbd-cb-undo-btn';
  undoBtn.textContent = 'Αναίρεση';
  bindInstantTap(undoBtn, onUndo);

  banner.append(msg, undoBtn);
  return banner;
}

export function renderClipboardPanelContent(panelEl, {
  items,
  undoState,
  selectMode,
  selectedIds,
  onToggleSelect,
  onPaste,
  onOpenMenu,
  onUndo,
}) {
  if (!panelEl || typeof document.createElement !== 'function') return;
  const pinnedItems = items.filter(it => it.pinned);
  const recentItems = items.filter(it => !it.pinned);
  const nodes = [];

  if (!pinnedItems.length && !recentItems.length) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'mg-kbd-clipboard-empty';
    emptyEl.textContent = CLIPBOARD_EMPTY_TEXT;
    nodes.push(emptyEl);
  } else {
    const scrollContainer = document.createElement('div');
    scrollContainer.className = 'mg-kbd-clipboard-scroll';
    if (typeof scrollContainer.addEventListener === 'function') {
      let prevScrollTop = scrollContainer.scrollTop || 0;
      scrollContainer.addEventListener('scroll', () => {
        const curTop = scrollContainer.scrollTop || 0;
        if (Math.abs(curTop - prevScrollTop) >= 4) {
          scrollContainer._mgLastScrollAt = Date.now();
          prevScrollTop = curTop;
        }
      }, { passive: true });
    }

    const appendSection = (titleText, iconHtml, sectionItems) => {
      if (!sectionItems.length) return;
      const sec = document.createElement('div');
      sec.className = 'mg-kbd-cb-section';

      const heading = document.createElement('div');
      heading.className = 'mg-kbd-cb-section-title';
      heading.innerHTML = `${iconHtml}<span>${titleText}</span>`;
      sec.appendChild(heading);

      const grid = document.createElement('div');
      grid.className = 'mg-kbd-clipboard-list';
      grid.setAttribute('role', 'list');
      for (const item of sectionItems) {
        grid.appendChild(buildClipboardItemNode(item, scrollContainer, {
          selectMode,
          isSelected: selectMode && selectedIds.has(item.id),
          onToggleSelect,
          onPaste,
          onOpenMenu,
        }));
      }
      sec.appendChild(grid);
      scrollContainer.appendChild(sec);
    };

    appendSection('Καρφιτσωμένα', SVG.pin, pinnedItems);
    appendSection('Πρόσφατα', SVG.clock, recentItems);
    nodes.push(scrollContainer);
  }

  const undoBanner = buildUndoBanner(undoState, onUndo);
  if (undoBanner) nodes.push(undoBanner);

  panelEl.replaceChildren?.(...nodes);
  if (!panelEl.replaceChildren) nodes.forEach(n => panelEl.appendChild(n));
}
