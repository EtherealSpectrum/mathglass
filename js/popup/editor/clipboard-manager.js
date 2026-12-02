import { on } from '../../core/dom.js';

export const CLIPBOARD_HISTORY_KEY = 'latex_clipboard_history';
export const RECENT_TTL_MS = 60 * 60 * 1000; // 1 hour
export const MAX_RECENT_ITEMS = 25;
export const MAX_PINNED_ITEMS = 50;
export const CLIPBOARD_EMPTY_TEXT = 'Το clipboard σου είναι άδειο. Μόλις αντιγράψεις ένα κομμάτι κείμενο, τότε θα εμφανιστεί εδώ.';
const LONG_PRESS_MENU_DELAY_MS = 420;
const UNDO_BANNER_TIMEOUT_MS = 5000;
const CLIP_TAP_SLOP_PX = 18;
const CLIP_SCROLL_SLOP_PX = 8;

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

let idSeq = 0;
function makeClipId() {
  idSeq += 1;
  return `cb_${Date.now().toString(36)}_${idSeq}`;
}

export function normalizeClipboardText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\uFFF0-\uFFF5]/g, '').replace(/\r\n?/g, '\n');
}

export function pruneExpiredRecentClips(items, now = Date.now()) {
  if (!Array.isArray(items)) return [];
  return items.filter(item => item && typeof item.text === 'string' && item.text.length > 0 && (Boolean(item.pinned) || (now - Number(item.createdAt || 0)) < RECENT_TTL_MS));
}

function sanitizeStoredItems(parsed, now = Date.now()) {
  if (!Array.isArray(parsed)) return [];
  const out = [];
  const seenIds = new Set();
  for (const raw of parsed) {
    if (typeof raw === 'string') {
      const clean = normalizeClipboardText(raw);
      if (!clean) continue;
      out.push({ id: makeClipId(), text: clean, pinned: false, createdAt: now });
      continue;
    }
    if (raw && typeof raw === 'object') {
      const clean = normalizeClipboardText(raw.text);
      if (!clean) continue;
      let id = typeof raw.id === 'string' && raw.id ? raw.id : makeClipId();
      while (seenIds.has(id)) id = makeClipId();
      seenIds.add(id);
      const pinned = Boolean(raw.pinned);
      const createdAt = Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : now;
      out.push({ id, text: clean, pinned, createdAt });
    }
  }
  return pruneExpiredRecentClips(out, now);
}

function enforceCategoryLimits(items) {
  const pinned = [];
  const recent = [];
  for (const item of items) {
    if (item.pinned) {
      if (pinned.length < MAX_PINNED_ITEMS) pinned.push(item);
    } else if (recent.length < MAX_RECENT_ITEMS) {
      recent.push(item);
    }
  }
  return [...pinned, ...recent];
}

// SVG icons (compact inline paths)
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

export function createClipboardManager({
  onPaste,
  onClose,
  onBeforeOpen,
  pulseHaptic = () => {},
} = {}) {
  let itemsCache = null;
  let open = false;
  let selectMode = false;
  const selectedIds = new Set();
  let lastSeenSystemClip = null;
  let suppressedDeletedTexts = new Set();

  let undoState = null; // { snapshot, count, timer }
  let expiryTimer = null;

  let rootEl = null;
  let clipboardBtnEl = null;
  let headerBarEl = null;
  let panelEl = null;
  let contextOverlayEl = null;
  let formOverlayEl = null;
  let formState = null; // { mode: 'add' | 'edit', itemId?: string }

  function loadItems(now = Date.now()) {
    if (!itemsCache) {
      try {
        const raw = localStorage.getItem(CLIPBOARD_HISTORY_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        itemsCache = enforceCategoryLimits(sanitizeStoredItems(parsed, now));
      } catch {
        itemsCache = [];
      }
      return itemsCache;
    }
    const pruned = pruneExpiredRecentClips(itemsCache, now);
    if (pruned.length !== itemsCache.length) {
      itemsCache = pruned;
      saveItems();
    }
    return itemsCache;
  }

  function saveItems() {
    try {
      localStorage.setItem(CLIPBOARD_HISTORY_KEY, JSON.stringify(itemsCache || []));
    } catch { }
  }

  function clearUndoBanner() {
    if (undoState?.timer) clearTimeout(undoState.timer);
    undoState = null;
  }

  function formatSelectedLabel(count) {
    if (count <= 0) return 'Επιλογή αντικειμένων';
    return `${count} ${count === 1 ? 'επιλεγμένο' : 'επιλεγμένα'}`;
  }

  function formatDeletedLabel(count) {
    return `${count} ${count === 1 ? 'αντικείμενο διαγράφηκε' : 'αντικείμενα διαγράφηκαν'}`;
  }

  function recordClip(rawText, now = Date.now()) {
    const clean = normalizeClipboardText(rawText);
    if (!clean) return null;
    suppressedDeletedTexts.delete(clean);

    const items = loadItems(now);
    const existingPinned = items.find(it => it.pinned && it.text === clean);
    if (existingPinned) {
      return existingPinned;
    }

    const withoutDupRecent = items.filter(it => it.pinned || it.text !== clean);
    const pinned = withoutDupRecent.filter(it => it.pinned);
    const recent = withoutDupRecent.filter(it => !it.pinned);
    const entry = { id: makeClipId(), text: clean, pinned: false, createdAt: now };
    recent.unshift(entry);
    if (recent.length > MAX_RECENT_ITEMS) recent.length = MAX_RECENT_ITEMS;
    itemsCache = [...pinned, ...recent];
    saveItems();
    if (open) renderAll();
    return entry;
  }

  function ingestSystemClipIfFresh(rawText) {
    const clean = normalizeClipboardText(rawText);
    if (!clean) return;
    if (clean === lastSeenSystemClip && suppressedDeletedTexts.has(clean)) return;
    if (suppressedDeletedTexts.has(clean)) return;
    lastSeenSystemClip = clean;
    recordClip(clean);
  }

  function addPinnedItem(rawText, now = Date.now()) {
    const clean = normalizeClipboardText(rawText).trim();
    if (!clean) return null;
    suppressedDeletedTexts.delete(clean);

    const items = loadItems(now);
    const remaining = items.filter(it => it.text !== clean);
    const pinned = remaining.filter(it => it.pinned);
    const recent = remaining.filter(it => !it.pinned);
    const entry = { id: makeClipId(), text: clean, pinned: true, createdAt: now };
    pinned.unshift(entry);
    if (pinned.length > MAX_PINNED_ITEMS) pinned.length = MAX_PINNED_ITEMS;
    itemsCache = [...pinned, ...recent];
    saveItems();
    return entry;
  }

  function updateItemText(itemId, rawText) {
    const clean = normalizeClipboardText(rawText).trim();
    if (!clean) return false;
    const items = loadItems();
    const target = items.find(it => it.id === itemId);
    if (!target) return false;
    target.text = clean;
    saveItems();
    return true;
  }

  function togglePinForIds(idsSet) {
    if (!idsSet || !idsSet.size) return false;
    const now = Date.now();
    const items = loadItems(now);
    const targeted = items.filter(it => idsSet.has(it.id));
    if (!targeted.length) return false;

    const allAlreadyPinned = targeted.every(it => it.pinned);
    const nextPinned = !allAlreadyPinned;
    for (const it of targeted) {
      it.pinned = nextPinned;
      if (!nextPinned) it.createdAt = now;
    }
    const pinned = items.filter(it => it.pinned);
    const recent = items.filter(it => !it.pinned);
    itemsCache = enforceCategoryLimits([...pinned, ...recent]);
    saveItems();
    return true;
  }

  function deleteByIds(idsSet) {
    if (!idsSet || !idsSet.size) return 0;
    const items = loadItems();
    const snapshot = items.map(it => ({ ...it }));
    const deleted = items.filter(it => idsSet.has(it.id));
    if (!deleted.length) return 0;

    for (const it of deleted) suppressedDeletedTexts.add(it.text);
    itemsCache = items.filter(it => !idsSet.has(it.id));
    saveItems();

    clearUndoBanner();
    undoState = {
      snapshot,
      count: deleted.length,
      timer: setTimeout(() => {
        undoState = null;
        if (open) renderPanel();
      }, UNDO_BANNER_TIMEOUT_MS),
    };
    return deleted.length;
  }

  function undoLastDelete() {
    if (!undoState?.snapshot) return false;
    const restored = pruneExpiredRecentClips(undoState.snapshot, Date.now());
    for (const it of restored) suppressedDeletedTexts.delete(it.text);
    itemsCache = enforceCategoryLimits(restored);
    saveItems();
    clearUndoBanner();
    pulseHaptic(4);
    renderAll();
    return true;
  }

  function closeContextMenu() {
    if (contextOverlayEl) {
      contextOverlayEl.remove();
      contextOverlayEl = null;
    }
  }

  function closeFormModal() {
    if (formOverlayEl) {
      formOverlayEl.remove();
      formOverlayEl = null;
    }
    formState = null;
  }

  function openFormModal({ mode = 'add', item = null } = {}) {
    if (typeof document.createElement !== 'function') return;
    closeContextMenu();
    closeFormModal();
    formState = { mode, itemId: item?.id || null };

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
      if (mode === 'edit' && item) {
        updateItemText(item.id, val);
      } else {
        addPinnedItem(val);
        selectMode = false;
        selectedIds.clear();
      }
      pulseHaptic(4);
      closeFormModal();
      renderAll();
    };

    const openedAt = Date.now();
    textarea.addEventListener('input', syncSaveDisabled);
    textarea.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeFormModal();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    });
    cancelBtn.addEventListener('click', () => {
      pulseHaptic(3);
      closeFormModal();
    });
    saveBtn.addEventListener('click', submit);
    overlay.addEventListener('click', e => {
      if (e.target === overlay && (Date.now() - openedAt) > 300) closeFormModal();
    });

    actions.append(cancelBtn, saveBtn);
    card.append(title, textarea, actions);
    overlay.appendChild(card);
    document.body?.appendChild?.(overlay);
    formOverlayEl = overlay;

    requestAnimationFrame(() => {
      try {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      } catch { }
    });
  }

  function openContextMenu(item) {
    if (!item || typeof document.createElement !== 'function') return;
    closeContextMenu();
    pulseHaptic(8);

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
      {
        id: 'paste',
        label: 'Επικόλληση',
        icon: SVG.paste,
        run: () => {
          closeContextMenu();
          onPaste?.(item.text);
        },
      },
      item.pinned
        ? {
            id: 'unpin',
            label: 'Ξεκαρφίτσωμα',
            icon: SVG.unpin,
            run: () => {
              closeContextMenu();
              togglePinForIds(new Set([item.id]));
              pulseHaptic(4);
              renderAll();
            },
          }
        : {
            id: 'pin',
            label: 'Καρφίτσωμα',
            icon: SVG.pin,
            run: () => {
              closeContextMenu();
              togglePinForIds(new Set([item.id]));
              pulseHaptic(4);
              renderAll();
            },
          },
      {
        id: 'edit',
        label: 'Επεξεργασία',
        icon: SVG.pencil,
        run: () => {
          closeContextMenu();
          openFormModal({ mode: 'edit', item });
        },
      },
      {
        id: 'delete',
        label: 'Διαγραφή',
        icon: SVG.trash,
        danger: true,
        run: () => {
          closeContextMenu();
          deleteByIds(new Set([item.id]));
          pulseHaptic(4);
          renderAll();
        },
      },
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
      if (e.target === overlay && (Date.now() - menuOpenedAt) > 300) closeContextMenu();
    });

    overlay.appendChild(menu);
    document.body?.appendChild?.(overlay);
    contextOverlayEl = overlay;
  }

  function renderHeader() {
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
        close();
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
        selectMode = true;
        selectedIds.clear();
        renderAll();
      });

      right.appendChild(editBtn);
      headerBarEl.append(left, right);
      return;
    }

    // Select Items mode header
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
      selectMode = false;
      selectedIds.clear();
      renderAll();
    });

    const countLabel = document.createElement('span');
    countLabel.className = 'mg-kbd-cb-title mg-kbd-cb-select-label';
    countLabel.textContent = formatSelectedLabel(selectedIds.size);

    left.append(cancelBtn, countLabel);

    const right = document.createElement('div');
    right.className = 'mg-kbd-cb-head-right';

    const hasSelection = selectedIds.size > 0;
    const currentItems = loadItems();
    const selectedItems = currentItems.filter(it => selectedIds.has(it.id));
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
      deleteByIds(new Set(selectedIds));
      selectedIds.clear();
      selectMode = false;
      pulseHaptic(4);
      renderAll();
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
      togglePinForIds(new Set(selectedIds));
      selectedIds.clear();
      selectMode = false;
      pulseHaptic(4);
      renderAll();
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
      openFormModal({ mode: 'add' });
    });

    right.append(trashBtn, pinBtn, addBtn);
    headerBarEl.append(left, right);
  }

  function buildItemNode(item, listScrollEl) {
    const isSelected = selectMode && selectedIds.has(item.id);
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

    const toggleItemSelect = () => {
      if (selectedIds.has(item.id)) selectedIds.delete(item.id);
      else selectedIds.add(item.id);
      pulseHaptic(3);
      renderAll();
    };

    btn.addEventListener?.('mousedown', e => e.preventDefault());
    btn.addEventListener?.('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      if (!selectMode) openContextMenu(item);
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
          openContextMenu(item);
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
      if (selectMode) toggleItemSelect();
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
      if (selectMode) toggleItemSelect();
      else onPaste?.(item.text);
    });

    return btn;
  }

  function buildUndoBanner() {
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
    bindInstantTap(undoBtn, () => undoLastDelete());

    banner.append(msg, undoBtn);
    return banner;
  }

  function renderPanel() {
    if (!panelEl || typeof document.createElement !== 'function') return;
    const items = loadItems();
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
          grid.appendChild(buildItemNode(item, scrollContainer));
        }
        sec.appendChild(grid);
        scrollContainer.appendChild(sec);
      };

      appendSection('Καρφιτσωμένα', SVG.pin, pinnedItems);
      appendSection('Πρόσφατα', SVG.clock, recentItems);
      nodes.push(scrollContainer);
    }

    const undoBanner = buildUndoBanner();
    if (undoBanner) nodes.push(undoBanner);

    panelEl.replaceChildren?.(...nodes);
    if (!panelEl.replaceChildren) nodes.forEach(n => panelEl.appendChild(n));
  }

  function renderAll() {
    if (!open) return;
    renderHeader();
    renderPanel();
  }

  function startExpiryWatcher() {
    stopExpiryWatcher();
    expiryTimer = setInterval(() => {
      if (!open) return;
      const beforeLen = (itemsCache || []).length;
      loadItems(Date.now());
      if ((itemsCache || []).length !== beforeLen) renderAll();
    }, 30000);
  }

  function stopExpiryWatcher() {
    if (expiryTimer) {
      clearInterval(expiryTimer);
      expiryTimer = null;
    }
  }

  function openPanel() {
    onBeforeOpen?.();
    open = true;
    selectMode = false;
    selectedIds.clear();
    rootEl?.classList?.add?.('is-clipboard-open');
    if (clipboardBtnEl) {
      clipboardBtnEl.classList?.add?.('active');
      clipboardBtnEl.setAttribute?.('aria-pressed', 'true');
    }
    if (headerBarEl) {
      headerBarEl.hidden = false;
      headerBarEl.removeAttribute?.('hidden');
      headerBarEl.setAttribute?.('aria-hidden', 'false');
    }
    if (panelEl) {
      panelEl.hidden = false;
      panelEl.removeAttribute?.('hidden');
      panelEl.setAttribute?.('aria-hidden', 'false');
    }

    try {
      const androidClip = typeof window !== 'undefined' ? window.MathGlassAndroid?.readClipboardText?.() : '';
      if (androidClip) ingestSystemClipIfFresh(androidClip);
    } catch { }

    renderAll();
    startExpiryWatcher();

    try {
      const readPromise = typeof navigator !== 'undefined' ? navigator.clipboard?.readText?.() : null;
      if (readPromise && typeof readPromise.then === 'function') {
        readPromise.then(txt => {
          if (!txt) return;
          ingestSystemClipIfFresh(txt);
          if (open) renderAll();
        }).catch(() => { });
      }
    } catch { }
  }

  function close() {
    const wasOpen = open;
    open = false;
    selectMode = false;
    selectedIds.clear();
    closeContextMenu();
    closeFormModal();
    stopExpiryWatcher();
    rootEl?.classList?.remove?.('is-clipboard-open');
    if (clipboardBtnEl) {
      clipboardBtnEl.classList?.remove?.('active');
      clipboardBtnEl.setAttribute?.('aria-pressed', 'false');
    }
    if (headerBarEl) {
      headerBarEl.hidden = true;
      headerBarEl.setAttribute?.('hidden', '');
      headerBarEl.setAttribute?.('aria-hidden', 'true');
      headerBarEl.replaceChildren?.();
    }
    if (panelEl) {
      panelEl.hidden = true;
      panelEl.setAttribute?.('hidden', '');
      panelEl.setAttribute?.('aria-hidden', 'true');
    }
    if (wasOpen) onClose?.();
  }

  function toggle() {
    if (open) close();
    else openPanel();
  }

  function bind({ root, clipboardBtn, headerBar, panel, signal }) {
    rootEl = root;
    clipboardBtnEl = clipboardBtn;
    headerBarEl = headerBar;
    panelEl = panel;

    if (typeof window !== 'undefined' && signal) {
      on(window, 'keydown', e => {
        if (e.key !== 'Escape') return;
        if (formOverlayEl) {
          e.preventDefault();
          e.stopPropagation();
          closeFormModal();
        } else if (contextOverlayEl) {
          e.preventDefault();
          e.stopPropagation();
          closeContextMenu();
        }
      }, true, signal);
    }

    signal?.addEventListener('abort', () => {
      clearUndoBanner();
      stopExpiryWatcher();
      closeContextMenu();
      closeFormModal();
    }, { once: true });
  }

  return {
    bind,
    open: openPanel,
    close,
    toggle,
    isOpen: () => open,
    isSelectMode: () => selectMode,
    recordClip,
    addPinnedItem,
    getItems: (now = Date.now()) => loadItems(now).map(it => ({ ...it })),
    deleteByIds,
    undoLastDelete,
    togglePinForIds,
    render: renderAll,
    hasOverlayOpen: () => Boolean(contextOverlayEl || formOverlayEl),
    resetCache: () => { itemsCache = null; },
  };
}
