import { escHtml } from '../notepad/state.js';

let bannerEl = null;

/**
 * Returns whether the non-blocking update notification toast is currently open.
 * @returns {boolean}
 */
export function isUpdateBannerOpen() {
  return Boolean(bannerEl && bannerEl.classList.contains('active'));
}

/**
 * Dismisses and removes the update notification banner from DOM.
 * @returns {void}
 */
export function hideUpdateBanner() {
  if (!bannerEl) return;
  bannerEl.classList.remove('active');
  bannerEl.remove();
  bannerEl = null;
}

if (typeof window !== 'undefined') {
  window.__isUpdateBannerOpen = isUpdateBannerOpen;
  window.__hideUpdateBanner = hideUpdateBanner;
}

/**
 * Displays a non-blocking update notification toast with action buttons:
 * `[ Τι νέο υπάρχει; ]`, `[ Λήψη ]`, and `[ Αργότερα ]`.
 *
 * @param {{ version: string, currentVersion: string, notes?: string, htmlUrl?: string }} info
 * @param {{ onDownload?: (setStatus: (msg: string, isErr?: boolean) => void) => Promise<void> | void, onLater?: () => void }} [handlers]
 * @returns {HTMLElement}
 */
export function showUpdateBanner(info, handlers = {}) {
  hideUpdateBanner();
  const ver = escHtml(info.version || '');
  const cur = escHtml(info.currentVersion || '');
  const notes = escHtml(info.notes || 'Δεν υπάρχουν σημειώσεις έκδοσης.');
  const actionLabel = escHtml(info.actionLabel || 'Λήψη');

  bannerEl = document.createElement('div');
  bannerEl.className = 'mg-update-banner active';
  bannerEl.id = 'mg-update-banner';
  bannerEl.setAttribute('role', 'status');
  bannerEl.setAttribute('aria-live', 'polite');

  bannerEl.innerHTML = `
    <div class="mg-update-head">
      <div class="mg-update-title">🎉 Νέα έκδοση v${ver} διαθέσιμη!</div>
      <div class="mg-update-sub">Τρέχουσα: v${cur}</div>
    </div>
    <div class="mg-update-notes hidden" id="mg-update-notes"><pre>${notes}</pre></div>
    <div class="mg-update-status hidden" id="mg-update-status"></div>
    <div class="mg-update-actions">
      <button type="button" class="mg-update-btn" id="mg-update-notes-btn">Τι νέο υπάρχει;</button>
      <button type="button" class="mg-update-btn mg-update-btn-primary" id="mg-update-dl-btn">${actionLabel}</button>
      <button type="button" class="mg-update-btn" id="mg-update-later-btn">Αργότερα</button>
    </div>
  `;

  document.body.appendChild(bannerEl);

  const notesEl = bannerEl.querySelector('#mg-update-notes');
  const statusEl = bannerEl.querySelector('#mg-update-status');
  const dlBtn = bannerEl.querySelector('#mg-update-dl-btn');

  const setStatus = (msg, isErr = false) => {
    if (!statusEl) return;
    statusEl.textContent = msg;
    statusEl.classList.remove('hidden');
    statusEl.classList.toggle('is-error', Boolean(isErr));
  };

  bannerEl.querySelector('#mg-update-notes-btn')?.addEventListener('click', () => {
    notesEl?.classList.toggle('hidden');
  });

  bannerEl.querySelector('#mg-update-later-btn')?.addEventListener('click', () => {
    handlers.onLater?.();
    hideUpdateBanner();
  });

  dlBtn?.addEventListener('click', async () => {
    if (dlBtn.disabled) return;
    dlBtn.disabled = true;
    setStatus('Γίνεται λήψη & έλεγχος ακεραιότητας...');
    try {
      await handlers.onDownload?.(setStatus);
    } catch (err) {
      dlBtn.disabled = false;
      setStatus(err?.message || 'Σφάλμα λήψης ενημέρωσης.', true);
    }
  });

  return bannerEl;
}
