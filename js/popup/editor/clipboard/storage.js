export const CLIPBOARD_HISTORY_KEY = 'latex_clipboard_history';
export const RECENT_TTL_MS = 60 * 60 * 1000; // 1 hour
export const MAX_RECENT_ITEMS = 25;
export const MAX_PINNED_ITEMS = 50;
export const CLIPBOARD_EMPTY_TEXT = 'Το clipboard σου είναι άδειο. Μόλις αντιγράψεις ένα κομμάτι κείμενο, τότε θα εμφανιστεί εδώ.';
const UNDO_BANNER_TIMEOUT_MS = 5000;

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
  return items.filter(
    item => item && typeof item.text === 'string' && item.text.length > 0 && (Boolean(item.pinned) || (now - Number(item.createdAt || 0)) < RECENT_TTL_MS)
  );
}

export function sanitizeStoredItems(parsed, now = Date.now()) {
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

export function enforceCategoryLimits(items) {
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

/**
 * Creates stateful persistence & undo/expiry management for clipboard clips.
 */
export function createClipboardStore({ onUndoExpired } = {}) {
  let itemsCache = null;
  let lastSeenSystemClip = null;
  const suppressedDeletedTexts = new Set();
  let undoState = null; // { snapshot, count, timer }

  function saveItems() {
    try {
      localStorage.setItem(CLIPBOARD_HISTORY_KEY, JSON.stringify(itemsCache || []));
    } catch { }
  }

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

  function clearUndoBanner() {
    if (undoState?.timer) clearTimeout(undoState.timer);
    undoState = null;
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
    return entry;
  }

  function ingestSystemClipIfFresh(rawText) {
    const clean = normalizeClipboardText(rawText);
    if (!clean) return null;
    if (clean === lastSeenSystemClip && suppressedDeletedTexts.has(clean)) return null;
    if (suppressedDeletedTexts.has(clean)) return null;
    lastSeenSystemClip = clean;
    return recordClip(clean);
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
        onUndoExpired?.();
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
    return true;
  }

  return {
    loadItems,
    saveItems,
    clearUndoBanner,
    getUndoState: () => undoState,
    getCachedLength: () => (itemsCache || []).length,
    recordClip,
    ingestSystemClipIfFresh,
    addPinnedItem,
    updateItemText,
    togglePinForIds,
    deleteByIds,
    undoLastDelete,
    resetCache: () => { itemsCache = null; },
  };
}
