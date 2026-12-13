import { KEYS, normalizeDatasetKey } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';
import { set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { OOBE_PRESETS, buildDatasetChooserHtml, buildDatasetSlideInnerHtml, prefersReducedMotion } from './presets.js';

const DATASET_CHOSEN_KEY = 'latex_dataset_chosen';
const OOBE_SLIDE_INTERVAL_MS = 3800;

let oobeOverlayEl = null;
let oobeOpen = false;
let oobeSlideIdx = 1;
let oobeAutoPlaying = true;
let oobeSlideTimer = null;
let oobeInitialDataset = 'advanced';
let oobeAfterCloseCallback = null;
let oobeOnBackCallback = null;
let oobeOnSkipCallback = null;

function applyDatasetLive(datasetKey, persistChoice, rebuildToolbar = true) {
  const normalized = normalizeDatasetKey(datasetKey);
  const valid = OOBE_PRESETS.some(p => p.key === normalized) ? normalized : 'advanced';
  const changed = state.dataset !== valid;
  state.dataset = valid;
  const ds = $('#toolbar-dataset-select');
  if (ds) ds.value = valid;
  if (persistChoice) set(KEYS.dataset, valid);
  if (rebuildToolbar && changed) window.__rebuildToolbar?.();
}

function stopOobeAutoTimer() {
  if (oobeSlideTimer) {
    clearTimeout(oobeSlideTimer);
    oobeSlideTimer = null;
  }
}

function updateOobeSlideDom() {
  if (!oobeOverlayEl) return;
  const slot = $('#mg-oobe-slide-slot');
  if (!slot) {
    renderOobeModal();
    return;
  }
  const activePreset = OOBE_PRESETS[oobeSlideIdx] || OOBE_PRESETS[1];
  slot.innerHTML = buildDatasetSlideInnerHtml(oobeSlideIdx);

  oobeOverlayEl.querySelectorAll('[data-oobe-idx]').forEach(btn => {
    const idx = Number(btn.getAttribute('data-oobe-idx'));
    const selected = idx === oobeSlideIdx;
    btn.classList.toggle('is-selected', selected);
    btn.setAttribute('aria-checked', String(selected));
  });

  oobeOverlayEl.querySelectorAll('[data-oobe-dot]').forEach(btn => {
    const idx = Number(btn.getAttribute('data-oobe-dot'));
    btn.classList.toggle('is-active', idx === oobeSlideIdx);
  });

  const confirmBtn = $('#mg-oobe-confirm');
  if (confirmBtn) confirmBtn.textContent = `Συνέχεια με «${activePreset.title}»`;

  const playBtn = $('#mg-oobe-autoplay-toggle');
  if (playBtn) {
    playBtn.classList.toggle('is-playing', oobeAutoPlaying);
    playBtn.setAttribute('aria-pressed', String(oobeAutoPlaying));
    playBtn.title = oobeAutoPlaying ? 'Παύση αυτόματης εναλλαγής διαφανειών' : 'Συνέχιση αυτόματης εναλλαγής διαφανειών';
    playBtn.textContent = oobeAutoPlaying ? 'Παύση διαφανειών' : 'Αυτόματη προβολή';
  }

  const timerFill = oobeOverlayEl.querySelector('.mg-oobe-timer-fill');
  if (timerFill) {
    timerFill.classList.remove('is-animating');
    if (oobeAutoPlaying && !prefersReducedMotion()) {
      void timerFill.offsetWidth;
      timerFill.classList.add('is-animating');
    }
  }
}

function scheduleOobeAutoAdvance() {
  stopOobeAutoTimer();
  if (!oobeOpen || !oobeAutoPlaying) return;
  oobeSlideTimer = setTimeout(() => {
    if (!oobeOpen || !oobeAutoPlaying) return;
    oobeSlideIdx = (oobeSlideIdx + 1) % OOBE_PRESETS.length;
    updateOobeSlideDom();
    scheduleOobeAutoAdvance();
  }, OOBE_SLIDE_INTERVAL_MS);
}

function ensureOobeMounted() {
  if (oobeOverlayEl && document.body.contains(oobeOverlayEl)) return;
  oobeOverlayEl = document.createElement('div');
  oobeOverlayEl.className = 'mg-oobe-overlay';
  oobeOverlayEl.id = 'mg-oobe-overlay';
  oobeOverlayEl.setAttribute('role', 'dialog');
  oobeOverlayEl.setAttribute('aria-modal', 'true');
  oobeOverlayEl.setAttribute('aria-labelledby', 'mg-oobe-title');
  document.body.appendChild(oobeOverlayEl);
}

function selectPresetIndex(idx) {
  oobeSlideIdx = clamp(idx, 0, OOBE_PRESETS.length - 1);
  oobeAutoPlaying = false;
  stopOobeAutoTimer();
  applyDatasetLive(OOBE_PRESETS[oobeSlideIdx].key, false, true);
  updateOobeSlideDom();
}

function renderOobeModal() {
  if (!oobeOverlayEl) return;
  oobeOverlayEl.innerHTML = buildDatasetChooserHtml(oobeSlideIdx, oobeAutoPlaying);

  oobeOverlayEl.querySelectorAll('[data-oobe-idx]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-oobe-idx'));
      if (Number.isFinite(idx)) selectPresetIndex(idx);
    });
  });

  oobeOverlayEl.querySelectorAll('[data-oobe-dot]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-oobe-dot'));
      if (Number.isFinite(idx)) selectPresetIndex(idx);
    });
  });

  $('#mg-oobe-prev-slide')?.addEventListener('click', () => {
    selectPresetIndex((oobeSlideIdx - 1 + OOBE_PRESETS.length) % OOBE_PRESETS.length);
  });

  $('#mg-oobe-next-slide')?.addEventListener('click', () => {
    selectPresetIndex((oobeSlideIdx + 1) % OOBE_PRESETS.length);
  });

  $('#mg-oobe-autoplay-toggle')?.addEventListener('click', () => {
    oobeAutoPlaying = !oobeAutoPlaying;
    updateOobeSlideDom();
    if (oobeAutoPlaying) scheduleOobeAutoAdvance();
    else stopOobeAutoTimer();
  });

  $('#mg-oobe-prev')?.addEventListener('click', () => goBackDatasetChooser());
  $('#mg-oobe-confirm')?.addEventListener('click', () => closeDatasetChooser(true, true));
  $('#mg-oobe-skip')?.addEventListener('click', () => closeDatasetChooser(false, true));
  $('#mg-oobe-close-x')?.addEventListener('click', () => closeDatasetChooser(false, true));
}

/**
 * Returns whether the dataset chooser onboarding overlay is open.
 * @returns {boolean}
 */
export function isDatasetChooserOpen() {
  return oobeOpen;
}

/**
 * Opens the first-run dataset preset chooser overlay.
 * @param {boolean} [force=true]
 * @param {(() => void) | { onComplete?: () => void, onBack?: () => void, onSkip?: () => void }} [afterCloseOrOpts]
 * @returns {boolean}
 */
export function openDatasetChooser(force = true, afterCloseOrOpts = null) {
  if (!force) {
    try {
      if (localStorage.getItem(DATASET_CHOSEN_KEY) === 'true') return false;
    } catch { }
  }
  if (oobeOpen) return true;

  oobeInitialDataset = normalizeDatasetKey(state.dataset || 'advanced');
  if (typeof afterCloseOrOpts === 'function') {
    oobeAfterCloseCallback = afterCloseOrOpts;
    oobeOnBackCallback = null;
    oobeOnSkipCallback = null;
  } else if (afterCloseOrOpts && typeof afterCloseOrOpts === 'object') {
    oobeAfterCloseCallback = typeof afterCloseOrOpts.onComplete === 'function' ? afterCloseOrOpts.onComplete : null;
    oobeOnBackCallback = typeof afterCloseOrOpts.onBack === 'function' ? afterCloseOrOpts.onBack : null;
    oobeOnSkipCallback = typeof afterCloseOrOpts.onSkip === 'function' ? afterCloseOrOpts.onSkip : null;
  } else {
    oobeAfterCloseCallback = null;
    oobeOnBackCallback = null;
    oobeOnSkipCallback = null;
  }
  const idx = OOBE_PRESETS.findIndex(p => p.key === oobeInitialDataset);
  oobeSlideIdx = idx !== -1 ? idx : 1;
  oobeAutoPlaying = true;
  oobeOpen = true;

  if (!force) applyDatasetLive(OOBE_PRESETS[oobeSlideIdx].key, false);

  ensureOobeMounted();
  oobeOverlayEl.classList.add('active');
  document.body.classList.add('oobe-open');
  renderOobeModal();
  scheduleOobeAutoAdvance();
  return true;
}

/**
 * Closes the dataset preset chooser overlay and invokes any chained onboarding callback.
 * @param {boolean} [applySelected=true]
 * @param {boolean} [markChosen=true]
 * @param {boolean} [isSkip=!applySelected]
 * @returns {void}
 */
export function closeDatasetChooser(applySelected = true, markChosen = true, isSkip = !applySelected) {
  if (!oobeOpen) return;
  oobeOpen = false;
  stopOobeAutoTimer();

  const chosenKey = applySelected ? (OOBE_PRESETS[oobeSlideIdx]?.key || 'advanced') : oobeInitialDataset;
  applyDatasetLive(chosenKey, applySelected);

  if (markChosen) {
    try { localStorage.setItem(DATASET_CHOSEN_KEY, 'true'); } catch { }
  }

  oobeOverlayEl?.classList.remove('active');
  document.body.classList.remove('oobe-open');

  const completeCb = oobeAfterCloseCallback;
  const skipCb = oobeOnSkipCallback;
  oobeAfterCloseCallback = null;
  oobeOnBackCallback = null;
  oobeOnSkipCallback = null;

  if (isSkip) {
    if (typeof skipCb === 'function') skipCb();
    else requestAnimationFrame(() => window.__focusActiveEditor?.());
  } else if (typeof completeCb === 'function') {
    completeCb();
  } else {
    requestAnimationFrame(() => window.__focusActiveEditor?.());
  }
}

/**
 * Navigates back to the previous onboarding step while preserving the active dataset preset.
 * @returns {void}
 */
export function goBackDatasetChooser() {
  if (!oobeOpen) return;
  oobeOpen = false;
  stopOobeAutoTimer();

  const currentKey = OOBE_PRESETS[oobeSlideIdx]?.key || 'advanced';
  applyDatasetLive(currentKey, true);

  oobeOverlayEl?.classList.remove('active');
  document.body.classList.remove('oobe-open');

  const backCb = oobeOnBackCallback;
  oobeAfterCloseCallback = null;
  oobeOnBackCallback = null;
  oobeOnSkipCallback = null;
  if (typeof backCb === 'function') setTimeout(backCb, 60);
  else requestAnimationFrame(() => window.__focusActiveEditor?.());
}

/**
 * Handles keyboard events while the dataset chooser overlay is open.
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
export function handleDatasetChooserKey(e) {
  if (!oobeOpen) return false;
  if (e.key === 'Escape') {
    e.preventDefault?.();
    closeDatasetChooser(false, true);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault?.();
    closeDatasetChooser(true, true);
    return true;
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    e.preventDefault?.();
    selectPresetIndex((oobeSlideIdx + 1) % OOBE_PRESETS.length);
    return true;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault?.();
    selectPresetIndex((oobeSlideIdx - 1 + OOBE_PRESETS.length) % OOBE_PRESETS.length);
    return true;
  }
  return false;
}

/**
 * Cleans up dataset chooser DOM and timers on abort.
 * @returns {void}
 */
export function cleanupDatasetChooser() {
  stopOobeAutoTimer();
  oobeOpen = false;
  oobeAfterCloseCallback = null;
  oobeOnBackCallback = null;
  oobeOnSkipCallback = null;
  document.body.classList.remove('oobe-open');
  oobeOverlayEl?.remove();
  oobeOverlayEl = null;
}
