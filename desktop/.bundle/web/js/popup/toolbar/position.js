import { MSG } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';

/**
 * Notifies parent extension host iframe about current popup & notepad state.
 * @returns {void}
 */
export function notifyPopupState() {
  if (window.parent === window) return;
  try {
    window.parent.postMessage({
      type: MSG.PANEL_POPUP_STATE,
      settingsOpen: Boolean($('#settings-popup')?.classList.contains('active')),
      recentOpen: Boolean($('#recent-popup')?.classList.contains('active')),
      notepadOpen: document.body.classList.contains('notepad-open'),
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
  popup.style.maxHeight = '';
  const pr = popup.getBoundingClientRect();
  const curLeft = parseFloat(popup.style.left);
  if (Number.isFinite(curLeft)) {
    popup.style.left = clamp(curLeft, 8, Math.max(8, innerWidth - pr.width - 8)) + 'px';
  }
  const curTop = parseFloat(popup.style.top);
  const topVal = Number.isFinite(curTop) ? Math.max(6, curTop) : 6;
  popup.style.top = topVal + 'px';
  popup.style.maxHeight = Math.max(120, innerHeight - topVal - 8) + 'px';
  popup.scrollTop = prevScrollTop;
}

/**
 * Positions a popup relative to a DOM anchor or `{ left }` coordinate object.
 * @param {HTMLElement | null} popup
 * @param {HTMLElement | { left: number } | null} anchorOrPos
 * @returns {void}
 */
export function positionPopup(popup, anchorOrPos) {
  if (!popup || !anchorOrPos) return;
  const prevScrollTop = popup.scrollTop;
  popup.classList.add('active');
  popup.style.maxHeight = '';
  popup.style.right = 'auto';
  popup.style.left = '8px';
  popup.style.top = '6px';
  const pr = popup.getBoundingClientRect();

  if (typeof anchorOrPos.left === 'number' && !anchorOrPos.getBoundingClientRect) {
    popup.style.left = clamp(anchorOrPos.left, 8, Math.max(8, innerWidth - pr.width - 8)) + 'px';
    popup.style.top = '6px';
    popup.style.maxHeight = Math.max(120, innerHeight - 14) + 'px';
    popup.scrollTop = prevScrollTop;
    return;
  }

  const r = anchorOrPos.getBoundingClientRect();
  popup.style.left = clamp(r.left, 8, Math.max(8, innerWidth - pr.width - 8)) + 'px';
  const below = innerHeight - r.bottom - 12;
  const above = r.top - 8;
  if (below >= pr.height) popup.style.top = (r.bottom + 4) + 'px';
  else if (above > below && above >= 100) {
    popup.style.top = Math.max(8, r.top - pr.height - 4) + 'px';
    popup.style.maxHeight = above + 'px';
  } else {
    const t = Math.max(8, Math.min(r.bottom + 4, innerHeight - 150));
    popup.style.top = t + 'px';
    popup.style.maxHeight = Math.max(100, innerHeight - t - 8) + 'px';
  }
  popup.scrollTop = prevScrollTop;
}
