import { KEYS, normalizeDatasetKey } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { set } from '../../core/storage.js';
import { state } from '../settings.js';
import { build, closePopup } from './builder.js';
import { closeSymbolSearch, clearSearchIndexCache, bindSearchEvents } from './search.js';
import {
  positionPopup,
  clampOpenPopup,
  notifyPopupState,
  requestHostAnchors,
  resolveAnchor,
} from './position.js';
import { openRecentPopup, getLastRecentAnchor, setLastRecentAnchor } from './recent-popup.js';

let lastSettingsAnchor = null;
const panelAnchors = { settingsLeft: null, recentLeft: null };
let pendingSettingsAnchorSync = false;
let pendingRecentAnchorSync = false;

/**
 * Updates cached anchor coordinates received from a host extension toolbar frame.
 * @param {{ settingsLeft?: number, recentLeft?: number }} anchors
 * @returns {void}
 */
export function setPanelAnchors(anchors) {
  if (!anchors || typeof anchors !== 'object') return;
  if (typeof anchors.settingsLeft === 'number') {
    panelAnchors.settingsLeft = anchors.settingsLeft;
    lastSettingsAnchor = { left: anchors.settingsLeft };
    const sp = $('#settings-popup');
    if (sp?.classList.contains('active')) {
      if (pendingSettingsAnchorSync) {
        pendingSettingsAnchorSync = false;
        positionPopup(sp, lastSettingsAnchor);
      } else {
        clampOpenPopup(sp);
      }
    } else {
      pendingSettingsAnchorSync = false;
    }
  }
  if (typeof anchors.recentLeft === 'number') {
    panelAnchors.recentLeft = anchors.recentLeft;
    setLastRecentAnchor({ left: anchors.recentLeft });
    const rp = $('#recent-popup');
    if (rp?.classList.contains('active')) {
      if (pendingRecentAnchorSync) {
        pendingRecentAnchorSync = false;
        positionPopup(rp, getLastRecentAnchor());
      } else {
        clampOpenPopup(rp);
      }
    } else {
      pendingRecentAnchorSync = false;
    }
  }
}

/**
 * Renders and opens the Recent popup anchored cleanly in view.
 * @param {HTMLElement | { left: number } | null} [anchorOrPos]
 * @returns {void}
 */
export function openRecent(anchorOrPos) {
  openRecentPopup(anchorOrPos, {
    recentLeft: panelAnchors.recentLeft,
    onPendingSyncChange: val => { pendingRecentAnchorSync = val; },
  });
}

/**
 * Refreshes the Recent popup in place if it is currently visible.
 * @returns {void}
 */
export function refreshRecentIfOpen() {
  if ($('#recent-popup')?.classList.contains('active')) {
    openRecent(getLastRecentAnchor());
  }
}

/**
 * Closes symbol popups, symbol search, Settings, and Recent popups together.
 * @returns {void}
 */
export function closeAllPopups() {
  closePopup();
  closeSymbolSearch(false);
  $('#settings-popup')?.classList.remove('active');
  $('#recent-popup')?.classList.remove('active');
  notifyPopupState();
}

/**
 * Toggles the Settings popup using a panel-relative left coordinate.
 * @param {number} [anchorLeft]
 * @returns {void}
 */
export function toggleSettingsFromPanel(anchorLeft) {
  const sp = $('#settings-popup');
  const rp = $('#recent-popup');
  if (!sp) return;
  closePopup();
  rp?.classList.remove('active');
  if (typeof anchorLeft === 'number') {
    panelAnchors.settingsLeft = anchorLeft;
    lastSettingsAnchor = { left: anchorLeft };
  }
  if (sp.classList.contains('active')) {
    sp.classList.remove('active');
    pendingSettingsAnchorSync = false;
  } else {
    const resolved = resolveAnchor(
      typeof anchorLeft === 'number' ? { left: anchorLeft } : null,
      lastSettingsAnchor,
      $('#settings-toggle'),
      typeof panelAnchors.settingsLeft === 'number' ? panelAnchors.settingsLeft : Math.max(8, innerWidth - 440)
    );
    lastSettingsAnchor = resolved;
    positionPopup(sp, resolved);
    if (window.parent !== window && typeof panelAnchors.settingsLeft !== 'number' && typeof anchorLeft !== 'number') {
      pendingSettingsAnchorSync = true;
      requestHostAnchors();
    } else {
      pendingSettingsAnchorSync = false;
    }
  }
  notifyPopupState();
}

/**
 * Toggles the Recent popup using a panel-relative left coordinate.
 * @param {number} [anchorLeft]
 * @returns {void}
 */
export function toggleRecentFromPanel(anchorLeft) {
  const sp = $('#settings-popup');
  const rp = $('#recent-popup');
  if (!rp) return;
  closePopup();
  sp?.classList.remove('active');
  if (typeof anchorLeft === 'number') {
    panelAnchors.recentLeft = anchorLeft;
    setLastRecentAnchor({ left: anchorLeft });
  }
  if (rp.classList.contains('active')) {
    rp.classList.remove('active');
    notifyPopupState();
  } else {
    const resolved = typeof anchorLeft === 'number'
      ? { left: anchorLeft }
      : (typeof panelAnchors.recentLeft === 'number' ? { left: panelAnchors.recentLeft } : getLastRecentAnchor());
    openRecent(resolved);
  }
}

/**
 * Binds Settings/Recent triggers, dataset switcher, symbol search, outside clicks, and window resize.
 * @param {AbortController} ac
 * @returns {void}
 */
export function bind(ac) {
  const sig = ac.signal;

  const recentBtn = $('#recent-toggle');
  if (recentBtn) {
    on(recentBtn, 'click', e => {
      e.stopPropagation();
      $('#settings-popup')?.classList.remove('active');
      const p = $('#recent-popup');
      if (p?.classList.contains('active')) {
        p.classList.remove('active');
        notifyPopupState();
      } else {
        openRecent(recentBtn);
      }
    }, false, sig);
  }

  const settingsBtn = $('#settings-toggle');
  if (settingsBtn) {
    on(settingsBtn, 'click', e => {
      e.stopPropagation();
      closePopup();
      $('#recent-popup')?.classList.remove('active');
      const p = $('#settings-popup');
      if (p?.classList.contains('active')) p.classList.remove('active');
      else {
        lastSettingsAnchor = settingsBtn;
        positionPopup(p, settingsBtn);
      }
      notifyPopupState();
    }, false, sig);
  }

  const ds = $('#toolbar-dataset-select');
  if (ds) {
    ds.value = state.dataset;
    on(ds, 'change', () => {
      const nextDataset = normalizeDatasetKey(ds.value);
      state.dataset = nextDataset;
      ds.value = nextDataset;
      set(KEYS.dataset, nextDataset);
      clearSearchIndexCache();
      build(clearSearchIndexCache);
    }, false, sig);
  }

  bindSearchEvents(sig);

  on(document, 'click', e => {
    if (!e.target.closest('.cc-panel') && !e.target.closest('#panel-popup')) closePopup();
    let changed = false;
    if (!e.target.closest('#settings-toggle') && !e.target.closest('#settings-popup')) {
      const sp = $('#settings-popup');
      if (sp?.classList.contains('active')) { sp.classList.remove('active'); changed = true; }
    }
    if (!e.target.closest('#recent-toggle') && !e.target.closest('#recent-popup')) {
      const rp = $('#recent-popup');
      if (rp?.classList.contains('active')) { rp.classList.remove('active'); changed = true; }
    }
    if (changed) notifyPopupState();
  }, false, sig);

  on(window, 'resize', () => {
    closePopup();
    const sp = $('#settings-popup');
    if (sp?.classList.contains('active')) clampOpenPopup(sp);
    const rp = $('#recent-popup');
    if (rp?.classList.contains('active')) clampOpenPopup(rp);
  }, false, sig);
}
