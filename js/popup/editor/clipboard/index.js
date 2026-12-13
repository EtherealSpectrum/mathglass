import { on } from '../../../core/dom.js';
import {
  CLIPBOARD_HISTORY_KEY,
  RECENT_TTL_MS,
  MAX_RECENT_ITEMS,
  MAX_PINNED_ITEMS,
  CLIPBOARD_EMPTY_TEXT,
  normalizeClipboardText,
  pruneExpiredRecentClips,
  createClipboardStore,
} from './storage.js';
import {
  createClipboardFormModal,
  createClipboardContextMenu,
  renderClipboardHeaderBar,
  renderClipboardPanelContent,
} from './dom.js';

export {
  CLIPBOARD_HISTORY_KEY,
  RECENT_TTL_MS,
  MAX_RECENT_ITEMS,
  MAX_PINNED_ITEMS,
  CLIPBOARD_EMPTY_TEXT,
  normalizeClipboardText,
  pruneExpiredRecentClips,
};

/**
 * Creates the integrated clipboard manager overlay controller for the mobile keyboard.
 */
export function createClipboardManager({
  onPaste,
  onClose,
  onBeforeOpen,
  pulseHaptic = () => {},
} = {}) {
  let open = false;
  let selectMode = false;
  const selectedIds = new Set();
  let expiryTimer = null;

  let rootEl = null;
  let clipboardBtnEl = null;
  let headerBarEl = null;
  let panelEl = null;
  let contextOverlayEl = null;
  let formOverlayEl = null;

  const store = createClipboardStore({
    onUndoExpired: () => {
      if (open) renderPanel();
    },
  });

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
  }

  function openFormModal({ mode = 'add', item = null } = {}) {
    closeContextMenu();
    closeFormModal();
    formOverlayEl = createClipboardFormModal({
      mode,
      item,
      pulseHaptic,
      onSubmit: val => {
        if (mode === 'edit' && item) {
          store.updateItemText(item.id, val);
        } else {
          store.addPinnedItem(val);
          selectMode = false;
          selectedIds.clear();
        }
        closeFormModal();
        renderAll();
      },
      onClose: closeFormModal,
    });
  }

  function openContextMenu(item) {
    if (!item) return;
    closeContextMenu();
    pulseHaptic(8);
    contextOverlayEl = createClipboardContextMenu({
      item,
      onPaste: () => {
        closeContextMenu();
        onPaste?.(item.text);
      },
      onTogglePin: () => {
        closeContextMenu();
        store.togglePinForIds(new Set([item.id]));
        pulseHaptic(4);
        renderAll();
      },
      onEdit: () => {
        closeContextMenu();
        openFormModal({ mode: 'edit', item });
      },
      onDelete: () => {
        closeContextMenu();
        store.deleteByIds(new Set([item.id]));
        pulseHaptic(4);
        renderAll();
      },
      onClose: closeContextMenu,
    });
  }

  function renderHeader() {
    renderClipboardHeaderBar(headerBarEl, {
      selectMode,
      selectedIds,
      items: store.loadItems(),
      pulseHaptic,
      onBack: close,
      onEnterSelectMode: () => {
        selectMode = true;
        selectedIds.clear();
        renderAll();
      },
      onExitSelectMode: () => {
        selectMode = false;
        selectedIds.clear();
        renderAll();
      },
      onDeleteSelected: () => {
        store.deleteByIds(new Set(selectedIds));
        selectedIds.clear();
        selectMode = false;
        renderAll();
      },
      onTogglePinSelected: () => {
        store.togglePinForIds(new Set(selectedIds));
        selectedIds.clear();
        selectMode = false;
        renderAll();
      },
      onOpenAddModal: () => openFormModal({ mode: 'add' }),
    });
  }

  function renderPanel() {
    renderClipboardPanelContent(panelEl, {
      items: store.loadItems(),
      undoState: store.getUndoState(),
      selectMode,
      selectedIds,
      onToggleSelect: id => {
        if (selectedIds.has(id)) selectedIds.delete(id);
        else selectedIds.add(id);
        pulseHaptic(3);
        renderAll();
      },
      onPaste,
      onOpenMenu: openContextMenu,
      onUndo: () => {
        if (store.undoLastDelete()) {
          pulseHaptic(4);
          renderAll();
        }
      },
    });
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
      const beforeLen = store.getCachedLength();
      store.loadItems(Date.now());
      if (store.getCachedLength() !== beforeLen) renderAll();
    }, 30000);
  }

  function stopExpiryWatcher() {
    if (expiryTimer) {
      clearInterval(expiryTimer);
      expiryTimer = null;
    }
  }

  function recordClip(rawText, now = Date.now()) {
    const entry = store.recordClip(rawText, now);
    if (entry && open) renderAll();
    return entry;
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
      if (androidClip) store.ingestSystemClipIfFresh(androidClip);
    } catch { }

    renderAll();
    startExpiryWatcher();

    try {
      const readPromise = typeof navigator !== 'undefined' ? navigator.clipboard?.readText?.() : null;
      if (readPromise && typeof readPromise.then === 'function') {
        readPromise.then(txt => {
          if (!txt) return;
          store.ingestSystemClipIfFresh(txt);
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
      store.clearUndoBanner();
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
    addPinnedItem: (rawText, now) => store.addPinnedItem(rawText, now),
    getItems: (now = Date.now()) => store.loadItems(now).map(it => ({ ...it })),
    deleteByIds: idsSet => store.deleteByIds(idsSet),
    undoLastDelete: () => {
      const ok = store.undoLastDelete();
      if (ok) {
        pulseHaptic(4);
        renderAll();
      }
      return ok;
    },
    togglePinForIds: idsSet => store.togglePinForIds(idsSet),
    render: renderAll,
    hasOverlayOpen: () => Boolean(contextOverlayEl || formOverlayEl),
    resetCache: () => store.resetCache(),
  };
}
