import { MSG } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';

/**
 * Notifies parent extension host iframe about current popup & notepad state.
 * @returns {void}
 */
export function notifyPopupState() {
  if (typeof window === 'undefined' || !window.parent || window.parent === window) return;
  try {
    const root = document.documentElement;
    const wpBtn = $('#wallpaper-toggle');
    const muBtn = $('#music-toggle');
    const muStatus = typeof window.__getMusicStatus === 'function' ? window.__getMusicStatus() : null;
    const adaptiveInk = root.getAttribute('data-adaptive-ink');
    window.parent.postMessage({
      type: MSG.PANEL_POPUP_STATE,
      settingsOpen: Boolean($('#settings-popup')?.classList.contains('active')),
      recentOpen: Boolean($('#recent-popup')?.classList.contains('active')),
      wallpaperOpen: Boolean($('#wallpaper-popup')?.classList.contains('active')),
      wallpaperActive: root.getAttribute('data-custom-wallpaper') === 'true' || Boolean(wpBtn?.classList.contains('active')),
      effectiveTheme: root.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
      adaptiveInk: (adaptiveInk === 'dark' || adaptiveInk === 'light') ? adaptiveInk : null,
      themeLocked: root.getAttribute('data-theme-locked') === 'true',
      musicOpen: Boolean($('#music-popup')?.classList.contains('active')),
      musicPlaying: muStatus ? Boolean(muStatus.playing) : Boolean(muBtn?.classList.contains('is-playing')),
      musicWaiting: muStatus ? Boolean(muStatus.waiting) : Boolean(muBtn?.classList.contains('is-waiting')),
      musicEnabled: muStatus ? Boolean(muStatus.enabled) : Boolean(muBtn?.classList.contains('active')),
      notepadOpen: document.body.classList.contains('notepad-open'),
      notepadViewMode: document.body.classList.contains('notepad-reader-mode') ? 'reader' : 'split',
      editorViewMode: window.__getEditorViewMode?.() || (document.body.classList.contains('editor-reader-mode') ? 'reader' : 'split'),
    }, '*');
  } catch { }
}

/**
 * Requests popup anchor coordinates from an embedding extension host page.
 * @returns {void}
 */
export function requestHostAnchors() {
  if (window.parent === window) return;
  try { window.parent.postMessage({ type: 'latex-request-anchors' }, '*'); } catch { }
}

/**
 * Picks the best connected DOM element or coordinate anchor for positioning a popup.
 * @param {HTMLElement | { left: number } | null} preferred
 * @param {HTMLElement | { left: number } | null} fallbackSaved
 * @param {HTMLElement | null} toggleEl
 * @param {number} defaultLeft
 * @returns {HTMLElement | { left: number }}
 */
export function resolveAnchor(preferred, fallbackSaved, toggleEl, defaultLeft) {
  if (preferred && (typeof preferred.left === 'number' || preferred.isConnected)) return preferred;
  if (fallbackSaved && (typeof fallbackSaved.left === 'number' || fallbackSaved.isConnected)) return fallbackSaved;
  if (toggleEl && toggleEl.isConnected) return toggleEl;
  return { left: defaultLeft };
}

/**
 * Keeps an active floating popup within current viewport bounds.
 * @param {HTMLElement | null} popup
 * @returns {void}
 */
export function clampOpenPopup(popup) {
  if (!popup || !popup.classList.contains('active')) return;
  const prevScrollTop = popup.scrollTop;
  const vw = innerWidth;
  const vh = innerHeight;
  const curLeft = parseFloat(popup.style.left);
  const curTop = parseFloat(popup.style.top);
  popup.style.maxHeight = '';
  const pr = popup.getBoundingClientRect();
  const topVal = Number.isFinite(curTop) ? Math.max(6, curTop) : 6;
  if (Number.isFinite(curLeft)) {
    popup.style.left = clamp(curLeft, 8, Math.max(8, vw - pr.width - 8)) + 'px';
  }
  popup.style.top = topVal + 'px';
  popup.style.maxHeight = Math.max(120, vh - topVal - 8) + 'px';
  popup.scrollTop = prevScrollTop;
}

const lastAnchorByPopup = new WeakMap();

/**
 * Checks whether a DOM anchor element is connected and visibly laid out.
 * @param {unknown} el
 * @returns {boolean}
 */
export function isVisibleAnchorEl(el) {
  if (!el || typeof el !== 'object' || typeof el.getBoundingClientRect !== 'function') return false;
  if (el.isConnected === false) return false;
  const r = el.getBoundingClientRect();
  return Boolean(r && (r.width > 0 || r.height > 0));
}

/**
 * Re-anchors an already open popup to its current trigger button or updated host coordinate on resize/reflow.
 * @param {HTMLElement | null} popup
 * @param {{ toggleSelector?: string, fallbackAnchor?: HTMLElement | { left: number } | null }} [opts]
 * @returns {boolean}
 */
export function repositionOpenPopup(popup, opts = {}) {
  if (!popup || !popup.classList.contains('active')) return false;
  const toggleEl = opts.toggleSelector ? $(opts.toggleSelector) : null;
  if (isVisibleAnchorEl(toggleEl)) {
    positionPopup(popup, toggleEl);
    return true;
  }
  const saved = lastAnchorByPopup.get(popup);
  if (isVisibleAnchorEl(saved)) {
    positionPopup(popup, saved);
    return true;
  }
  const fb = opts.fallbackAnchor;
  if (fb && typeof fb.left === 'number') {
    positionPopup(popup, fb);
  } else if (saved && typeof saved.left === 'number') {
    positionPopup(popup, saved);
  } else {
    clampOpenPopup(popup);
  }
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
    requestHostAnchors();
  }
  return true;
}

/**
 * Positions a popup relative to a DOM anchor or `{ left }` coordinate object.
 * @param {HTMLElement | null} popup
 * @param {HTMLElement | { left: number } | null} anchorOrPos
 * @returns {void}
 */
export function positionPopup(popup, anchorOrPos) {
  if (!popup || !anchorOrPos) return;
  lastAnchorByPopup.set(popup, anchorOrPos);
  const prevScrollTop = popup.scrollTop;
  const vw = innerWidth;
  const vh = innerHeight;
  const isCoord = typeof anchorOrPos.left === 'number' && !anchorOrPos.getBoundingClientRect;
  const r = isCoord ? null : anchorOrPos.getBoundingClientRect();

  popup.classList.add('active');
  popup.style.maxHeight = '';
  popup.style.right = 'auto';
  popup.style.left = '8px';
  popup.style.top = '6px';
  const pr = popup.getBoundingClientRect();

  if (isCoord) {
    popup.style.left = clamp(anchorOrPos.left, 8, Math.max(8, vw - pr.width - 8)) + 'px';
    popup.style.top = '6px';
    popup.style.maxHeight = Math.max(120, vh - 14) + 'px';
    popup.scrollTop = prevScrollTop;
    return;
  }

  const nextLeft = clamp(r.left, 8, Math.max(8, vw - pr.width - 8)) + 'px';
  const below = vh - r.bottom - 12;
  const above = r.top - 8;
  let nextTop;
  let nextMaxH = '';
  if (below >= pr.height) {
    nextTop = (r.bottom + 4) + 'px';
  } else if (above > below && above >= 100) {
    nextTop = Math.max(8, r.top - pr.height - 4) + 'px';
    nextMaxH = above + 'px';
  } else {
    const t = Math.max(8, Math.min(r.bottom + 4, vh - 150));
    nextTop = t + 'px';
    nextMaxH = Math.max(100, vh - t - 8) + 'px';
  }
  popup.style.left = nextLeft;
  popup.style.top = nextTop;
  if (nextMaxH) popup.style.maxHeight = nextMaxH;
  popup.scrollTop = prevScrollTop;
}
