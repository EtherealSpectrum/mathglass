import { $, clamp, isWebAppMode, isMobileAppMode } from '../../core/dom.js';
import { state, setWallpaperAdaptiveState } from '../settings/index.js';
import { notifyPopupState } from '../toolbar/position.js';
import {
  wpState,
  isInlineEmbedded,
  escapeHtml,
  getAllWallpapers,
  getActiveRecord,
  getWallpaperUrl,
  analyzeLoadedImageElement,
} from './presets.js';

let statusTimer = null;
let lastPolarity = null;
let wpBlurRaf = 0;
let lastCanvasRenderKey = '';

export function clearWallpaperTimers() {
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  if (wpBlurRaf) {
    try { cancelAnimationFrame(wpBlurRaf); } catch { }
    wpBlurRaf = 0;
  }
}

export function setStatus(msg, isError = false) {
  wpState.statusMsg = msg || '';
  wpState.statusIsError = Boolean(isError);
  if (statusTimer) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  const el = $('#wallpaper-status-msg');
  if (el) {
    el.textContent = wpState.statusMsg;
    el.hidden = !wpState.statusMsg;
    el.classList.toggle('is-error', wpState.statusIsError);
  }
  if (msg) {
    statusTimer = setTimeout(() => {
      wpState.statusMsg = '';
      wpState.statusIsError = false;
      const target = $('#wallpaper-status-msg');
      if (target) {
        target.textContent = '';
        target.hidden = true;
        target.classList.remove('is-error');
      }
    }, 3600);
  }
}

function getActiveBlurPx() {
  if (typeof document === 'undefined') return 0;
  if (isInlineEmbedded() || isWebAppMode() || isMobileAppMode()) {
    return wpState.blur;
  }
  const root = document.documentElement;
  if (root.getAttribute('data-blur') === 'false') return 0;
  const raw = parseFloat(root.style.getPropertyValue('--mg-wp-active-blur'));
  if (Number.isFinite(raw)) return clamp(Math.round(raw), 0, 28);
  const fallback = parseFloat(root.style.getPropertyValue('--mg-blur-px'));
  return Number.isFinite(fallback) ? clamp(Math.round(fallback), 0, 28) : 14;
}

function renderBlurredWallpaperCanvas() {
  wpBlurRaf = 0;
  if (typeof document === 'undefined') return;
  const layer = $('#mg-wallpaper-layer');
  const img = $('#mg-wallpaper-img');
  const canvas = $('#mg-wallpaper-canvas');
  if (!layer || !img || !canvas) return;
  const active = getActiveRecord();
  const blurPx = getActiveBlurPx();
  if (!active || layer.hidden || blurPx <= 0 || wpState.fit === 'none' || !img.complete || !(img.naturalWidth > 0)) {
    lastCanvasRenderKey = '';
    layer.removeAttribute('data-wp-canvas-ready');
    return;
  }
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  const src = img.getAttribute('src') || '';
  const isDragging = document.documentElement.getAttribute('data-blur-dragging') === 'true';
  const key = `${src}|${blurPx}|${natW}x${natH}|${isDragging ? 'drag' : 'hq'}`;
  if (key === lastCanvasRenderKey && layer.getAttribute('data-wp-canvas-ready') === 'true') {
    return;
  }
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || typeof ctx.filter !== 'string') {
      layer.removeAttribute('data-wp-canvas-ready');
      return;
    }
    const baseMaxDim = blurPx <= 3 ? 720 : (blurPx <= 8 ? 520 : (blurPx <= 16 ? 380 : 280));
    const maxDim = isDragging ? Math.min(baseMaxDim, 240) : baseMaxDim;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const cw = Math.max(32, Math.round(natW * scale));
    const ch = Math.max(32, Math.round(natH * scale));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const scaledBlur = Math.max(0.5, blurPx * scale);
    const pad = Math.ceil(scaledBlur * 2.2);
    ctx.save();
    ctx.filter = 'none';
    ctx.drawImage(img, 0, 0, cw, ch);
    ctx.filter = `blur(${scaledBlur.toFixed(2)}px)`;
    ctx.drawImage(img, -pad, -pad, cw + pad * 2, ch + pad * 2);
    ctx.restore();
    lastCanvasRenderKey = key;
    layer.setAttribute('data-wp-canvas-ready', 'true');
  } catch {
    lastCanvasRenderKey = '';
    layer.removeAttribute('data-wp-canvas-ready');
  }
}

export function scheduleBlurredWallpaperRender() {
  if (typeof requestAnimationFrame !== 'function') {
    renderBlurredWallpaperCanvas();
    return;
  }
  if (wpBlurRaf) return;
  wpBlurRaf = requestAnimationFrame(renderBlurredWallpaperCanvas);
}

export function ensureWallpaperLayer() {
  if (typeof document === 'undefined') return null;
  let layer = $('#mg-wallpaper-layer');
  if (layer) return layer;
  layer = document.createElement('div');
  layer.id = 'mg-wallpaper-layer';
  layer.className = 'mg-wallpaper-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  layer.innerHTML = '<img id="mg-wallpaper-img" class="mg-wallpaper-img" alt=""><canvas id="mg-wallpaper-canvas" class="mg-wallpaper-canvas"></canvas><div class="mg-wallpaper-scrim"></div>';
  document.body.insertBefore(layer, document.body.firstChild);
  const img = layer.querySelector('#mg-wallpaper-img');
  if (img) {
    img.addEventListener('load', () => {
      scheduleBlurredWallpaperRender();
      const active = getActiveRecord();
      if (!active || active.lumMeasured) return;
      const lum = analyzeLoadedImageElement(img);
      if (lum === null) return;
      active.avgLum = lum;
      active.lumMeasured = true;
      lastPolarity = setWallpaperAdaptiveState({
        active: true,
        enabled: wpState.adaptiveInk,
        avgLum: active.avgLum,
        dim: wpState.dim,
      });
      syncWallpaperUi();
      notifyPopupState();
    });
  }
  return layer;
}

export function applyWallpaperDom() {
  const layer = ensureWallpaperLayer();
  const img = $('#mg-wallpaper-img');
  const root = document.documentElement;
  const active = getActiveRecord();

  root.style.setProperty('--mg-wp-fit', wpState.fit);
  root.style.setProperty('--mg-wp-dim', String(wpState.dim / 100));
  if (isInlineEmbedded() || isWebAppMode() || isMobileAppMode()) {
    root.style.setProperty('--mg-wp-active-blur', active ? `${wpState.blur}px` : '0px');
  }

  if (active && layer && img) {
    const url = getWallpaperUrl(active);
    if (url && img.getAttribute('src') !== url) {
      img.setAttribute('src', url);
    }
    layer.hidden = false;
    root.setAttribute('data-custom-wallpaper', 'true');
    lastPolarity = setWallpaperAdaptiveState({
      active: true,
      enabled: true,
      avgLum: active.avgLum ?? 0.5,
      dim: wpState.dim,
    });
  } else {
    if (layer) {
      layer.hidden = true;
      layer.removeAttribute('data-wp-canvas-ready');
    }
    lastCanvasRenderKey = '';
    if (img) img.removeAttribute('src');
    root.removeAttribute('data-custom-wallpaper');
    lastPolarity = setWallpaperAdaptiveState({ active: false });
  }
  scheduleBlurredWallpaperRender();
  syncWallpaperUi();
  notifyPopupState();
}

export function syncWallpaperUi() {
  const active = getActiveRecord();
  const hasActive = Boolean(active);

  const headerBtn = $('#wallpaper-toggle');
  if (headerBtn) {
    headerBtn.classList.toggle('active', hasActive);
    headerBtn.setAttribute('aria-pressed', String(hasActive));
    headerBtn.title = hasActive
      ? `Ταπετσαρία: ${active.name} · Alt+Shift+W`
      : 'Ταπετσαρία παρασκηνίου · Alt+Shift+W';
  }

  const badge = $('#wallpaper-active-badge');
  if (badge) {
    badge.classList.toggle('is-active', hasActive);
    badge.textContent = hasActive ? 'Ενεργή' : 'Ανενεργή';
  }

  const clearBtn = $('#wallpaper-clear-btn');
  if (clearBtn) clearBtn.disabled = !hasActive;

  document.querySelectorAll('#wallpaper-fit-seg .mg-wp-fit-btn').forEach(btn => {
    const match = btn.getAttribute('data-wp-fit') === wpState.fit;
    btn.classList.toggle('active', match);
    btn.setAttribute('aria-pressed', String(match));
  });

  const dimSlider = $('#wallpaper-dim-slider');
  const dimVal = $('#wallpaper-dim-val');
  if (dimSlider && Number(dimSlider.value) !== wpState.dim) dimSlider.value = String(wpState.dim);
  if (dimVal) dimVal.textContent = `${wpState.dim}%`;

  const blurSlider = $('#wallpaper-blur-slider');
  const blurVal = $('#wallpaper-blur-val');
  if (blurSlider && Number(blurSlider.value) !== wpState.blur) blurSlider.value = String(wpState.blur);
  if (blurVal) blurVal.textContent = `${wpState.blur}px`;

  const trLvl = clamp(Math.round(Number(state.transparencyLevel) || 0), 0, 100);
  const inkHint = $('#wallpaper-ink-hint');
  if (inkHint) {
    if (!hasActive) {
      inkHint.textContent = 'Επιλέξτε ταπετσαρία για αυτόματη προσαρμογή μελανιού & θέματος.';
    } else if (trLvl >= 90) {
      inkHint.textContent = 'Στο 90%–100% οι χαρακτήρες προσαρμόζονται αυτόματα στο φόντο πίσω από το παράθυρο.';
    } else if (lastPolarity === 'dark') {
      inkHint.textContent = 'Φωτεινή ταπετσαρία: εφαρμόστηκε σκούρο μελάνι υψηλής αντίθεσης.';
    } else {
      inkHint.textContent = 'Σκούρα ταπετσαρία: εφαρμόστηκε λευκό μελάνι υψηλής αντίθεσης.';
    }
  }

  document.querySelectorAll('#wallpaper-gallery .mg-wp-thumb').forEach(card => {
    const isCur = card.getAttribute('data-wp-id') === wpState.activeId;
    card.classList.toggle('is-active', isCur);
    card.setAttribute('aria-pressed', String(isCur));
  });
}

export function renderGallery() {
  const galleryEl = $('#wallpaper-gallery');
  if (!galleryEl) return;
  const all = getAllWallpapers();
  if (!all.length) {
    galleryEl.innerHTML = '<div class="mg-wp-empty">Δεν έχετε αποθηκευμένες ταπετσαρίες ακόμα. Σύρετε εικόνα εδώ ή πατήστε επιλογή.</div>';
    return;
  }
  galleryEl.innerHTML = all.map(wp => {
    const url = escapeHtml(getWallpaperUrl(wp));
    const safeName = escapeHtml(wp.name || 'Ταπετσαρία');
    const safeId = escapeHtml(wp.id);
    const dims = wp.width && wp.height ? `${wp.width}×${wp.height}` : '';
    const credit = wp.artist ? ` · Pixabay — ${escapeHtml(wp.artist)}` : '';
    const isCur = wp.id === wpState.activeId;
    const delBtn = wp.isPreset
      ? ''
      : `<button type="button" class="mg-wp-thumb-del" data-wp-del="${safeId}" title="Διαγραφή ταπετσαρίας" aria-label="Διαγραφή ${safeName}">&times;</button>`;
    return `
      <div class="mg-wp-thumb ${isCur ? 'is-active' : ''}" data-wp-id="${safeId}" role="button" tabindex="0" aria-pressed="${isCur}" title="${safeName}${credit}${dims ? ` (${dims})` : ''}">
        <img src="${url}" alt="${safeName}" loading="lazy">
        ${delBtn}
      </div>
    `;
  }).join('');
}
