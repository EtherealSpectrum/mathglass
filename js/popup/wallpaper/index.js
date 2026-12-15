import { KEYS, DEFAULTS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { get, set, mirrorGet, mirrorSet, onChanged } from '../../core/storage.js';
import { listWallpapers, saveWallpaperRecord, deleteWallpaperRecord } from '../../core/media-store.js';
import { positionPopup, repositionOpenPopup, notifyPopupState, requestHostAnchors } from '../toolbar/position.js';
import { getPanelAnchors, setPendingPopupAnchorSync } from '../toolbar/popups.js';
import {
  BUILTIN_WALLPAPERS,
  MAX_SAVED_WALLPAPERS,
  wpState,
  getCustomWallpapers,
  setCustomWallpapers,
  isHttpServerMode,
  isAcceptedImageFile,
  normalizeFitMode,
  normalizeDim,
  normalizeWpBlur,
  computeLuminanceFromRgba,
  getAllWallpapers,
  revokeWallpaperUrl,
  revokeAllWallpaperUrls,
  analyzeImageBlob,
  uploadWallpaperToServer,
  fetchServerWallpapers,
} from './presets.js';
import {
  clearWallpaperTimers,
  setStatus,
  scheduleBlurredWallpaperRender,
  ensureWallpaperLayer,
  applyWallpaperDom,
  syncWallpaperUi,
  renderGallery,
} from './renderer.js';

export {
  BUILTIN_WALLPAPERS,
  isAcceptedImageFile,
  normalizeFitMode,
  normalizeDim,
  normalizeWpBlur,
  computeLuminanceFromRgba,
};

export function setWallpaperFit(fit, shouldPersist = true) {
  wpState.fit = normalizeFitMode(fit);
  if (shouldPersist) set(KEYS.wallpaperFit, wpState.fit);
  else mirrorSet(KEYS.wallpaperFit, wpState.fit);
  applyWallpaperDom();
}

export function setWallpaperDim(dim, shouldPersist = true) {
  wpState.dim = normalizeDim(dim);
  if (shouldPersist) set(KEYS.wallpaperDim, wpState.dim);
  else mirrorSet(KEYS.wallpaperDim, wpState.dim);
  applyWallpaperDom();
}

export function setWallpaperBlur(blur, shouldPersist = true) {
  wpState.blur = normalizeWpBlur(blur);
  if (shouldPersist) set(KEYS.wallpaperBlur, wpState.blur);
  else mirrorSet(KEYS.wallpaperBlur, wpState.blur);
  applyWallpaperDom();
}

export function setWallpaperAdaptiveInkEnabled(enabled, shouldPersist = true) {
  wpState.adaptiveInk = Boolean(enabled);
  if (shouldPersist) set(KEYS.wallpaperAdaptiveInk, wpState.adaptiveInk);
  else mirrorSet(KEYS.wallpaperAdaptiveInk, wpState.adaptiveInk);
  applyWallpaperDom();
}

export function setActiveWallpaper(id, shouldPersist = true) {
  const nextId = typeof id === 'string' && getAllWallpapers().some(w => w.id === id) ? id : '';
  wpState.activeId = nextId;
  if (shouldPersist) set(KEYS.wallpaperActiveId, nextId);
  else mirrorSet(KEYS.wallpaperActiveId, nextId);
  renderGallery();
  applyWallpaperDom();
}

export function clearActiveWallpaper(shouldPersist = true) {
  wpState.activeId = '';
  if (shouldPersist) set(KEYS.wallpaperActiveId, '');
  else mirrorSet(KEYS.wallpaperActiveId, '');
  renderGallery();
  applyWallpaperDom();
}

export async function removeSavedWallpaper(id) {
  const customWallpapers = getCustomWallpapers();
  const idx = customWallpapers.findIndex(w => w.id === id);
  if (idx < 0) return false;
  const target = customWallpapers[idx];
  if (target?.isPreset) return false;
  const wasActive = wpState.activeId === id;
  if (target?.storedOnServer && isHttpServerMode()) {
    try { await fetch(`/api/assets/wallpapers/${encodeURIComponent(id)}`, { method: 'DELETE' }); } catch { }
  }
  await deleteWallpaperRecord(id);
  revokeWallpaperUrl(id);
  customWallpapers.splice(idx, 1);
  if (wasActive) {
    wpState.activeId = '';
    set(KEYS.wallpaperActiveId, '');
  }
  renderGallery();
  applyWallpaperDom();
  setStatus('Η ταπετσαρία διαγράφηκε.', false);
  return true;
}

export async function importWallpaperFiles(fileList) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return [];

  const valid = files.filter(isAcceptedImageFile);
  if (!valid.length) {
    setStatus('Μη υποστηριζόμενη μορφή εικόνας.', true);
    return [];
  }

  const customWallpapers = getCustomWallpapers();
  const added = [];
  for (const file of valid) {
    const metrics = await analyzeImageBlob(file);
    const cleanName = String(file.name || 'Ταπετσαρία').replace(/\.[^.]+$/, '') || 'Ταπετσαρία';
    const uploaded = await uploadWallpaperToServer(file, cleanName, metrics);
    if (uploaded) {
      customWallpapers.unshift(uploaded);
      added.push(uploaded);
      continue;
    }
    const id = `wp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const record = {
      id,
      name: cleanName,
      mimeType: file.type || 'image/png',
      blob: file,
      avgLum: metrics.avgLum,
      width: metrics.width,
      height: metrics.height,
      createdAt: Date.now() + added.length,
    };
    const saved = await saveWallpaperRecord(record);
    if (!saved) {
      setStatus('Αποτυχία αποθήκευσης εικόνας στον τοπικό χώρο.', true);
      continue;
    }
    customWallpapers.unshift({ ...record, storedOnServer: false });
    added.push(record);
  }

  while (customWallpapers.length > MAX_SAVED_WALLPAPERS) {
    const candidateIdx = customWallpapers.length - 1;
    const victim = customWallpapers[candidateIdx];
    if (!victim || added.some(a => a.id === victim.id)) break;
    if (victim.storedOnServer && isHttpServerMode()) {
      try { await fetch(`/api/assets/wallpapers/${encodeURIComponent(victim.id)}`, { method: 'DELETE' }); } catch { }
    }
    await deleteWallpaperRecord(victim.id);
    revokeWallpaperUrl(victim.id);
    customWallpapers.pop();
  }

  if (added.length > 0) {
    setActiveWallpaper(added[0].id, true);
    setStatus(`Εφαρμόστηκε: ${added[0].name}`, false);
  }
  return added;
}

export function closeWallpaperPopup() {
  $('#wallpaper-popup')?.classList.remove('active');
}

export function isWallpaperPopupOpen() {
  return Boolean($('#wallpaper-popup')?.classList.contains('active'));
}

export function toggleWallpaperPopup(anchorEl = $('#wallpaper-toggle')) {
  const pop = $('#wallpaper-popup');
  if (!pop) return;
  if (pop.classList.contains('active')) {
    pop.classList.remove('active');
    notifyPopupState();
    return;
  }
  $('#settings-popup')?.classList.remove('active');
  $('#recent-popup')?.classList.remove('active');
  $('#panel-popup')?.classList.remove('active');
  $('#music-popup')?.classList.remove('active');
  positionPopup(pop, anchorEl || { left: Math.max(8, innerWidth - 330) });
  notifyPopupState();
}

export function toggleWallpaperFromPanel(anchorLeft) {
  const anchors = getPanelAnchors();
  const resolvedLeft = typeof anchorLeft === 'number' ? anchorLeft : anchors.wallpaperLeft;
  if (typeof anchorLeft === 'number') anchors.wallpaperLeft = anchorLeft;
  const anchor = typeof resolvedLeft === 'number'
    ? { left: resolvedLeft }
    : ($('#wallpaper-toggle') || { left: Math.max(8, innerWidth - 344) });
  toggleWallpaperPopup(anchor);
  const isOpen = isWallpaperPopupOpen();
  if (isOpen && window.parent !== window && typeof anchorLeft !== 'number' && typeof anchors.wallpaperLeft !== 'number') {
    setPendingPopupAnchorSync('wallpaper', true);
    requestHostAnchors();
  } else {
    setPendingPopupAnchorSync('wallpaper', false);
  }
}

export function resetWallpaperDefaults() {
  wpState.activeId = DEFAULTS.wallpaperActiveId;
  wpState.fit = DEFAULTS.wallpaperFit;
  wpState.dim = DEFAULTS.wallpaperDim;
  wpState.blur = DEFAULTS.wallpaperBlur;
  wpState.adaptiveInk = true;
  set(KEYS.wallpaperActiveId, wpState.activeId);
  set(KEYS.wallpaperFit, wpState.fit);
  set(KEYS.wallpaperDim, wpState.dim);
  set(KEYS.wallpaperBlur, wpState.blur);
  set(KEYS.wallpaperAdaptiveInk, true);
  renderGallery();
  applyWallpaperDom();
}

function bindWallpaperEvents(sig) {
  const headerBtn = $('#wallpaper-toggle');
  if (headerBtn) {
    on(headerBtn, 'mousedown', e => e.preventDefault(), false, sig);
    on(headerBtn, 'click', e => {
      e.stopPropagation();
      toggleWallpaperPopup(headerBtn);
    }, false, sig);
  }

  const pop = $('#wallpaper-popup');
  if (pop) {
    on(pop, 'mousedown', e => {
      const btn = e.target?.closest?.('button, .mg-wp-thumb');
      if (btn) e.preventDefault();
    }, false, sig);

    let dragDepth = 0;
    on(pop, 'dragenter', e => {
      e.preventDefault();
      dragDepth += 1;
      pop.classList.add('mg-wp-drop-active');
    }, false, sig);
    on(pop, 'dragover', e => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    }, false, sig);
    on(pop, 'dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) pop.classList.remove('mg-wp-drop-active');
    }, false, sig);
    on(pop, 'drop', e => {
      e.preventDefault();
      e.stopPropagation();
      dragDepth = 0;
      pop.classList.remove('mg-wp-drop-active');
      if (e.dataTransfer?.files?.length) {
        importWallpaperFiles(e.dataTransfer.files);
      }
    }, false, sig);
  }

  on(document, 'paste', e => {
    if (!isWallpaperPopupOpen()) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter(it => it.kind === 'file' && String(it.type || '').startsWith('image/'))
      .map(it => it.getAsFile())
      .filter(Boolean);
    if (imgFiles.length > 0) {
      e.preventDefault();
      importWallpaperFiles(imgFiles);
    }
  }, false, sig);

  const fileInput = $('#wallpaper-file-input');
  if (fileInput) {
    on(fileInput, 'change', () => {
      if (fileInput.files?.length) {
        importWallpaperFiles(fileInput.files);
      }
      fileInput.value = '';
    }, false, sig);
  }

  on($('#wallpaper-upload-btn'), 'click', e => {
    e.stopPropagation();
    $('#wallpaper-file-input')?.click();
  }, false, sig);

  on($('#wallpaper-clear-btn'), 'click', e => {
    e.stopPropagation();
    clearActiveWallpaper(true);
    setStatus('Η ταπετσαρία απενεργοποιήθηκε.', false);
  }, false, sig);

  on($('#wallpaper-popup-close'), 'click', e => {
    e.stopPropagation();
    closeWallpaperPopup();
    window.__focusActiveEditor?.();
  }, false, sig);

  on($('#wallpaper-fit-seg'), 'click', e => {
    e.stopPropagation();
    const btn = e.target?.closest?.('.mg-wp-fit-btn');
    if (!btn) return;
    setWallpaperFit(btn.getAttribute('data-wp-fit'), true);
  }, false, sig);

  const dimSlider = $('#wallpaper-dim-slider');
  if (dimSlider) {
    on(dimSlider, 'input', () => setWallpaperDim(Number(dimSlider.value), false), false, sig);
    on(dimSlider, 'change', () => setWallpaperDim(Number(dimSlider.value), true), false, sig);
  }

  const blurSlider = $('#wallpaper-blur-slider');
  if (blurSlider) {
    const endDrag = () => document.documentElement.removeAttribute('data-blur-dragging');
    const startDrag = () => {
      document.documentElement.setAttribute('data-blur-dragging', 'true');
      for (const ev of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
        window.addEventListener(ev, endDrag, { once: true, capture: true });
      }
    };
    on(blurSlider, 'pointerdown', startDrag, false, sig);
    on(blurSlider, 'mousedown', startDrag, false, sig);
    on(blurSlider, 'input', () => setWallpaperBlur(Number(blurSlider.value), false), false, sig);
    on(blurSlider, 'change', () => {
      endDrag();
      setWallpaperBlur(Number(blurSlider.value), true);
    }, false, sig);
    on(blurSlider, 'pointerup', endDrag, false, sig);
    on(blurSlider, 'pointercancel', endDrag, false, sig);
    sig.addEventListener('abort', endDrag, { once: true });
  }

  const galleryEl = $('#wallpaper-gallery');
  if (galleryEl) {
    on(galleryEl, 'click', e => {
      e.stopPropagation();
      const delBtn = e.target?.closest?.('.mg-wp-thumb-del');
      if (delBtn) {
        const delId = delBtn.getAttribute('data-wp-del');
        if (delId) removeSavedWallpaper(delId);
        return;
      }
      const card = e.target?.closest?.('.mg-wp-thumb');
      if (!card) return;
      const wpId = card.getAttribute('data-wp-id');
      if (!wpId) return;
      if (wpId === wpState.activeId) {
        clearActiveWallpaper(true);
      } else {
        setActiveWallpaper(wpId, true);
      }
    }, false, sig);

    on(galleryEl, 'keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target?.closest?.('.mg-wp-thumb');
      if (!card) return;
      e.preventDefault();
      const wpId = card.getAttribute('data-wp-id');
      if (wpId) setActiveWallpaper(wpId, true);
    }, false, sig);
  }

  on(document, 'click', e => {
    if (window.__isTutorialOpen?.() || e.target?.closest?.('#mg-tutorial-overlay')) return;
    if (!e.target?.closest?.('#wallpaper-toggle') && !e.target?.closest?.('#wallpaper-popup')) {
      closeWallpaperPopup();
    }
  }, false, sig);

  let resizeRaf = 0;
  const repositionWallpaper = () => {
    if (window.__isTutorialOpen?.()) return;
    const p = $('#wallpaper-popup');
    if (!p?.classList.contains('active')) return;
    const anchors = getPanelAnchors();
    repositionOpenPopup(p, {
      toggleSelector: '#wallpaper-toggle',
      fallbackAnchor: typeof anchors.wallpaperLeft === 'number' ? { left: anchors.wallpaperLeft } : null,
    });
  };
  on(window, 'resize', () => {
    repositionWallpaper();
    if (typeof requestAnimationFrame === 'function') {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        repositionWallpaper();
      });
    }
  }, false, sig);
  sig.addEventListener('abort', () => {
    if (resizeRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
  }, { once: true });
}

function exposeWallpaperWindowBridge() {
  if (typeof window === 'undefined') return;
  window.__toggleWallpaperPopup = toggleWallpaperPopup;
  window.__toggleWallpaperFromPanel = toggleWallpaperFromPanel;
  window.__closeWallpaperPopup = closeWallpaperPopup;
  window.__isWallpaperPopupOpen = isWallpaperPopupOpen;
  window.__resetWallpaperDefaults = resetWallpaperDefaults;
  window.__getWallpaperPrefsSnapshot = () => ({
    activeId: wpState.activeId,
    fit: wpState.fit,
    dim: wpState.dim,
    blur: wpState.blur,
    adaptiveInk: true,
  });
  window.__applyWallpaperPrefsSnapshot = (prefs = {}, shouldPersist = true) => {
    const requestedId = typeof prefs.activeId === 'string' ? prefs.activeId : '';
    const exists = Boolean(requestedId && getAllWallpapers().some(w => w.id === requestedId));
    wpState.activeId = exists ? requestedId : '';
    wpState.fit = normalizeFitMode(prefs.fit);
    wpState.dim = normalizeDim(prefs.dim);
    wpState.blur = normalizeWpBlur(prefs.blur);
    wpState.adaptiveInk = true;
    const write = shouldPersist ? set : mirrorSet;
    write(KEYS.wallpaperActiveId, wpState.activeId);
    write(KEYS.wallpaperFit, wpState.fit);
    write(KEYS.wallpaperDim, wpState.dim);
    write(KEYS.wallpaperBlur, wpState.blur);
    write(KEYS.wallpaperAdaptiveInk, true);
    renderGallery();
    applyWallpaperDom();
    return { missingCustomWallpaper: Boolean(requestedId && !exists) };
  };
  window.__onTransparencyChangedForWallpaper = () => {
    syncWallpaperUi();
    notifyPopupState();
  };
  window.__onBlurChangedForWallpaper = () => {
    scheduleBlurredWallpaperRender();
  };
  window.__onManualThemeChangeForWallpaper = () => {};
}

export async function init(ac) {
  const sig = ac.signal;

  ensureWallpaperLayer();
  bindWallpaperEvents(sig);
  exposeWallpaperWindowBridge();

  try {
    const [r, records, serverRecords] = await Promise.all([
      get([
        KEYS.wallpaperActiveId,
        KEYS.wallpaperFit,
        KEYS.wallpaperDim,
        KEYS.wallpaperBlur,
      ]),
      listWallpapers().catch(() => []),
      fetchServerWallpapers().catch(() => null),
    ]);

    const merged = [];
    const seenIds = new Set();
    if (Array.isArray(serverRecords)) {
      for (const item of serverRecords) {
        if (item?.id && !seenIds.has(item.id)) {
          seenIds.add(item.id);
          merged.push(item);
        }
      }
    }
    if (Array.isArray(records)) {
      for (const item of records) {
        if (item?.id && !seenIds.has(item.id)) {
          seenIds.add(item.id);
          merged.push({ ...item, storedOnServer: false });
        }
      }
    }
    setCustomWallpapers(merged);

    const savedActive = r[KEYS.wallpaperActiveId] ?? mirrorGet(KEYS.wallpaperActiveId) ?? DEFAULTS.wallpaperActiveId;
    wpState.activeId = typeof savedActive === 'string' && getAllWallpapers().some(w => w.id === savedActive)
      ? savedActive
      : '';

    wpState.fit = normalizeFitMode(r[KEYS.wallpaperFit] ?? mirrorGet(KEYS.wallpaperFit) ?? DEFAULTS.wallpaperFit);
    wpState.dim = normalizeDim(r[KEYS.wallpaperDim] ?? mirrorGet(KEYS.wallpaperDim, 'num') ?? DEFAULTS.wallpaperDim);
    wpState.blur = normalizeWpBlur(r[KEYS.wallpaperBlur] ?? mirrorGet(KEYS.wallpaperBlur, 'num') ?? DEFAULTS.wallpaperBlur);
    wpState.adaptiveInk = true;
  } catch { }

  renderGallery();
  applyWallpaperDom();

  const unsub = onChanged(c => {
    if (c[KEYS.wallpaperFit]) wpState.fit = normalizeFitMode(c[KEYS.wallpaperFit].newValue);
    if (c[KEYS.wallpaperDim]) wpState.dim = normalizeDim(c[KEYS.wallpaperDim].newValue);
    if (c[KEYS.wallpaperBlur]) wpState.blur = normalizeWpBlur(c[KEYS.wallpaperBlur].newValue);
    wpState.adaptiveInk = true;
    if (c[KEYS.wallpaperActiveId]) {
      const nextId = c[KEYS.wallpaperActiveId].newValue;
      wpState.activeId = typeof nextId === 'string' && getAllWallpapers().some(w => w.id === nextId) ? nextId : '';
    }
    renderGallery();
    applyWallpaperDom();
  });
  sig.addEventListener('abort', unsub, { once: true });

  sig.addEventListener('abort', () => {
    clearWallpaperTimers();
    revokeAllWallpaperUrls();
  }, { once: true });
}
