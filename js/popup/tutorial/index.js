import { $, on, clamp, isFloatingPanelMode } from '../../core/dom.js';
import * as toolbar from '../toolbar/index.js';
import { clampOpenPopup } from '../toolbar/position.js';
import { getAllStepDefinitions } from './steps.js';
import {
  isDatasetChooserOpen,
  openDatasetChooser,
  closeDatasetChooser,
  handleDatasetChooserKey,
  cleanupDatasetChooser,
} from './dataset-chooser.js';
import {
  createTutorialOverlay,
  positionCardAndSpotlight,
  renderStepCardHtml,
} from './overlay.js';

export {
  isDatasetChooserOpen,
  openDatasetChooser,
  closeDatasetChooser,
  handleDatasetChooserKey,
};

const TUTORIAL_SEEN_KEY = 'latex_tutorial_seen';

const isExtIframe =
  typeof window !== 'undefined' &&
  window.parent !== window &&
  !window.mathglassDesktop?.isDesktop &&
  (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:' || isFloatingPanelMode());

let els = null;
let tutorialOpen = false;
let currentStepIdx = 0;
let activeSteps = [];
let initialNotepadOpen = false;
let initialNotepadViewMode = 'split';
let initialEditorViewMode = 'split';
let stepPrepToken = 0;
let tempRevealedEls = [];
let tempOpenedPopup = false;
let tempTutorialPopup = null;
let tempPopupScrollCleanup = null;
let tutorialOnboardingStep = false;
let tutorialOnClose = null;
let tutorialOnBack = null;
let currentHostRect = null;

function syncHostTutorialState(active, targets = null, token = stepPrepToken) {
  if (!isExtIframe) return;
  try {
    window.parent.postMessage({
      type: 'latex-panel-tutorial-state',
      active: Boolean(active),
      targets: Array.isArray(targets) ? targets : null,
      token,
    }, '*');
  } catch { }
}

function detachPopupScrollTracking() {
  if (typeof tempPopupScrollCleanup === 'function') {
    tempPopupScrollCleanup();
    tempPopupScrollCleanup = null;
  }
}

function restoreTempRevealed() {
  detachPopupScrollTracking();
  if (tempTutorialPopup) {
    const p = tempTutorialPopup;
    tempTutorialPopup = null;
    if (p.classList.contains('active')) {
      clampOpenPopup(p);
    } else {
      p.style.maxHeight = '';
    }
  }
  while (tempRevealedEls.length) {
    const el = tempRevealedEls.pop();
    el?.classList.add('hidden');
  }
  if (tempOpenedPopup) {
    tempOpenedPopup = false;
    toolbar.closeAllPopups?.();
  }
}

function scrollHeaderToggleIntoView(toggleSel) {
  const btn = toggleSel ? $(toggleSel) : null;
  if (!btn) return;
  const headerBar = btn.closest?.('.standalone-header');
  if (headerBar && headerBar.scrollWidth > headerBar.clientWidth) {
    const targetLeft = btn.offsetLeft - Math.max(0, (headerBar.clientWidth - btn.offsetWidth) / 2);
    headerBar.scrollLeft = clamp(Math.round(targetLeft), 0, Math.max(0, headerBar.scrollWidth - headerBar.clientWidth));
  }
  try {
    btn.scrollIntoView({ block: 'nearest', inline: 'center' });
  } catch { }
}

function measureStepTargetsInPopup(popup, selectors) {
  if (!popup || !Array.isArray(selectors) || !selectors.length) return null;
  const pr = popup.getBoundingClientRect();
  let minTop = Infinity;
  let maxBottom = -Infinity;
  let found = 0;
  for (const sel of selectors) {
    const el = typeof sel === 'string' ? $(sel) : sel;
    if (!el || el === popup || !popup.contains(el)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const r = el.getBoundingClientRect();
    if (r.height < 2) continue;
    const relTop = r.top - pr.top + popup.scrollTop;
    const relBottom = r.bottom - pr.top + popup.scrollTop;
    minTop = Math.min(minTop, relTop);
    maxBottom = Math.max(maxBottom, relBottom);
    found++;
  }
  if (!found) return null;
  return { minTop, maxBottom, span: maxBottom - minTop };
}

function constrainPopupForTutorial(popup, step, anchorSel) {
  if (!popup || !popup.classList.contains('active')) return;
  tempTutorialPopup = popup;
  const vw = window.innerWidth || document.documentElement.clientWidth || 640;
  const vh = window.innerHeight || document.documentElement.clientHeight || 520;
  const isCompactViewport = vw <= 720 || vh <= 680 || document.documentElement.getAttribute('data-mobile') === 'true';

  if (isCompactViewport) {
    const anchorEl = anchorSel ? $(anchorSel) : null;
    const anchorBottom = anchorEl ? anchorEl.getBoundingClientRect().bottom : 42;
    const topVal = clamp(Math.round(anchorBottom + 4), 38, Math.max(44, Math.round(vh * 0.14)));

    popup.style.maxHeight = '';
    const prNatural = popup.getBoundingClientRect();
    const curLeft = parseFloat(popup.style.left);
    const centeredLeft = Math.round((vw - prNatural.width) / 2);
    const nextLeft = Number.isFinite(curLeft) ? curLeft : centeredLeft;
    popup.style.left = clamp(nextLeft, 8, Math.max(8, vw - prNatural.width - 8)) + 'px';
    popup.style.top = topVal + 'px';

    let capRatio = 0.49;
    const spanInfo = measureStepTargetsInPopup(popup, step?.targets);
    if (spanInfo && spanInfo.span > 0) {
      const idealH = Math.ceil(spanInfo.span + 26);
      const maxAllowedCap = Math.round(vh * 0.56);
      if (idealH > Math.round(vh * capRatio) && idealH <= maxAllowedCap) {
        capRatio = idealH / vh;
      }
    }
    const maxPopupH = Math.max(175, Math.min(Math.round(vh * capRatio), vh - topVal - 170));
    if (prNatural.height > maxPopupH || vh - topVal - prNatural.height < 170) {
      popup.style.maxHeight = maxPopupH + 'px';
    }
  }
}

function scrollPopupToStepTargets(popup, selectors) {
  if (!popup || !Array.isArray(selectors) || !selectors.length) return;
  const bounds = measureStepTargetsInPopup(popup, selectors);
  if (!bounds) return;
  const avail = popup.clientHeight || 0;
  if (avail <= 0) return;
  const maxScroll = Math.max(0, popup.scrollHeight - avail);
  let desired;
  if (bounds.span <= avail - 16) {
    desired = bounds.minTop - (avail - bounds.span) / 2;
  } else {
    desired = bounds.minTop - 8;
  }
  popup.scrollTop = clamp(Math.round(desired), 0, maxScroll);
}

function getStepPopupMeta(kind) {
  if (kind === 'settings') return { popup: $('#settings-popup'), anchorSel: '#settings-toggle' };
  if (kind === 'wallpaper') return { popup: $('#wallpaper-popup'), anchorSel: '#wallpaper-toggle' };
  if (kind === 'music') return { popup: $('#music-popup'), anchorSel: '#music-toggle' };
  return { popup: null, anchorSel: null };
}

function openStepPopupAndScroll(step) {
  const kind = step?.openPopup;
  if (!kind) return;
  let popup = null;
  let anchorSel = null;
  if (kind === 'settings') {
    anchorSel = '#settings-toggle';
    scrollHeaderToggleIntoView(anchorSel);
    const sp = $('#settings-popup');
    if (sp && !sp.classList.contains('active')) {
      toolbar.toggleSettingsFromPanel?.();
      tempOpenedPopup = true;
    }
    popup = sp;
  } else if (kind === 'wallpaper') {
    anchorSel = '#wallpaper-toggle';
    scrollHeaderToggleIntoView(anchorSel);
    if (!window.__isWallpaperPopupOpen?.()) {
      window.__toggleWallpaperFromPanel?.();
      tempOpenedPopup = true;
    }
    popup = $('#wallpaper-popup');
  } else if (kind === 'music') {
    anchorSel = '#music-toggle';
    scrollHeaderToggleIntoView(anchorSel);
    if (!window.__isMusicPopupOpen?.()) {
      window.__toggleMusicFromPanel?.();
      tempOpenedPopup = true;
    }
    popup = $('#music-popup');
  }
  if (!popup) return;
  popup.scrollTop = 0;
  constrainPopupForTutorial(popup, step, anchorSel);
  if (kind === 'settings') {
    scrollPopupToStepTargets(popup, step.targets);
  }
  const onPopupScroll = () => {
    if (!tutorialOpen || !els) return;
    const curStep = activeSteps[currentStepIdx];
    if (curStep) positionCardAndSpotlight(els, curStep, currentHostRect);
  };
  popup.addEventListener('scroll', onPopupScroll, { passive: true });
  tempPopupScrollCleanup = () => popup.removeEventListener('scroll', onPopupScroll);
}

function syncActivePopupAndSpotlight(step) {
  if (!tutorialOpen || !els || !step) return;
  if (step.openPopup) {
    const { popup, anchorSel } = getStepPopupMeta(step.openPopup);
    if (popup && !popup.classList.contains('active')) {
      openStepPopupAndScroll(step);
    } else if (popup) {
      constrainPopupForTutorial(popup, step, anchorSel);
      if (step.openPopup === 'settings') {
        scrollPopupToStepTargets(popup, step.targets);
      }
    }
  }
  positionCardAndSpotlight(els, step, currentHostRect);
}

export function revealTargetsForStep(step) {
  restoreTempRevealed();
  openStepPopupAndScroll(step);
  const targets = Array.isArray(step?.targets) ? step.targets : [];
  if (!targets.length) return;
  const needToolbar = targets.some(s => s === '#toolbars-container' || s === '#toolbar-search-btn');
  const needPreview = targets.some(s => s === '.preview-controls' || s === '.preview-outer');
  const needFooter = targets.some(s => s === 'footer');
  const needNpToolbar = targets.some(s => s === '#phpbb-toolbar');
  const needNpPreview = targets.some(s => s === '.notepad-preview-header' || s === '#notepad-preview-outer');
  const needNpFooter = targets.some(s => s === '.notepad-footer');

  const checkReveal = sel => {
    const el = $(sel);
    if (el && el.classList.contains('hidden')) {
      el.classList.remove('hidden');
      tempRevealedEls.push(el);
    }
  };
  if (needToolbar) checkReveal('#toolbars-container');
  if (needPreview) { checkReveal('.preview-outer'); window.__renderPreview?.(false); }
  if (needFooter) checkReveal('footer');
  if (needNpToolbar) checkReveal('#phpbb-toolbar');
  if (needNpPreview) { checkReveal('#notepad-preview-outer'); window.__renderHybridPreview?.(true, false); }
  if (needNpFooter) checkReveal('.notepad-footer');
}

function ensureOverlayMounted() {
  if (els?.overlayEl && document.body.contains(els.overlayEl)) return;
  els = createTutorialOverlay();
}

function applyStepMode(mode) {
  toolbar.closeAllPopups?.();
  if (mode === 'notepad') {
    if (window.__getEditorViewMode?.() === 'reader') window.__setEditorViewMode?.('split', { silentFocus: true });
    if (!document.body.classList.contains('notepad-open')) window.__setNotepadOpen?.(true);
    if (window.__getNotepadViewMode?.() === 'reader') window.__setNotepadViewMode?.('split', { silentFocus: true });
  } else {
    if (document.body.classList.contains('notepad-open')) window.__setNotepadOpen?.(false);
    if (window.__getEditorViewMode?.() === 'reader') window.__setEditorViewMode?.('split', { silentFocus: true });
  }
}

function goToStep(idx) {
  if (!tutorialOpen) return;
  const total = activeSteps.length;
  if (!total) { closeTutorial(true); return; }
  const bounded = clamp(idx, 0, total - 1);
  currentStepIdx = bounded;
  const step = activeSteps[bounded];
  const token = ++stepPrepToken;
  currentHostRect = null;

  applyStepMode(step.mode);
  revealTargetsForStep(step);
  syncHostTutorialState(true, step.targets || null, token);
  renderStepCardHtml(els?.cardEl, step, bounded, total, {
    isOnboardingStep: tutorialOnboardingStep,
    canGoBackFromFirst: Boolean(tutorialOnboardingStep && tutorialOnBack),
    onClose: isSkipped => closeTutorial(true, Boolean(isSkipped)),
    onPrev: () => {
      if (currentStepIdx <= 0 && tutorialOnboardingStep && tutorialOnBack) {
        goBackFromTutorial();
      } else {
        goToStep(currentStepIdx - 1);
      }
    },
    onNext: isLast => (isLast ? closeTutorial(true, false) : goToStep(currentStepIdx + 1)),
  });

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!tutorialOpen || token !== stepPrepToken || !els) return;
      syncActivePopupAndSpotlight(step);
    });
  });
}

/**
 * Returns whether the step-by-step tutorial modal is currently open.
 * @returns {boolean}
 */
export function isTutorialOpen() {
  return tutorialOpen;
}

/**
 * Opens the interactive step-by-step tutorial overlay.
 * @param {boolean} [force=true]
 * @param {{ isOnboardingStep?: boolean, onClose?: () => void, onBack?: () => void }} [options]
 * @returns {void}
 */
export function openTutorial(force = true, options = {}) {
  if (!force) {
    try { if (localStorage.getItem(TUTORIAL_SEEN_KEY) === 'true') return; } catch { }
  }
  if (tutorialOpen || isDatasetChooserOpen()) return;

  initialNotepadOpen = document.body.classList.contains('notepad-open');
  initialNotepadViewMode = window.__getNotepadViewMode?.() || 'split';
  initialEditorViewMode = window.__getEditorViewMode?.() || 'split';
  tutorialOnboardingStep = Boolean(options?.isOnboardingStep);
  tutorialOnClose = typeof options?.onClose === 'function' ? options.onClose : null;
  tutorialOnBack = typeof options?.onBack === 'function' ? options.onBack : null;
  const isInline = document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
  const isDesktop = Boolean(window.mathglassDesktop?.isDesktop);
  const isCapacitorNative = Boolean(
    document.documentElement.getAttribute('data-mobile') === 'true' ||
    window.MathGlassAndroid ||
    (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
    location.protocol === 'capacitor:'
  );
  const isMobile = Boolean(
    isCapacitorNative ||
    document.documentElement.getAttribute('data-touch') === 'true' ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  );
  const isFloating = isFloatingPanelMode();
  const isExtension = !isDesktop && !isCapacitorNative &&
    (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:' || isFloating);
  const isWebApp = !isDesktop && !isCapacitorNative && !isExtension && !isInline && !isFloating;
  activeSteps = getAllStepDefinitions({ isDesktop, isMobile, isExtension, isInline, isWebApp });
  currentStepIdx = 0;
  tutorialOpen = true;

  ensureOverlayMounted();
  els.overlayEl.classList.add('active');
  document.body.classList.add('tutorial-open');
  $('#tutorial-toggle')?.classList.add('active');
  goToStep(0);
}

/**
 * Closes the interactive tutorial and restores the user's previous editor/notepad mode.
 * @param {boolean} [markSeen=true]
 * @returns {void}
 */
export function closeTutorial(markSeen = true, isSkip = false) {
  if (!tutorialOpen) return;
  tutorialOpen = false;
  stepPrepToken++;
  currentHostRect = null;
  syncHostTutorialState(false, null, stepPrepToken);
  restoreTempRevealed();

  if (markSeen) {
    try { localStorage.setItem(TUTORIAL_SEEN_KEY, 'true'); } catch { }
  }

  els?.overlayEl?.classList.remove('active');
  document.body.classList.remove('tutorial-open');
  $('#tutorial-toggle')?.classList.remove('active');

  const wantNotepad = Boolean(initialNotepadOpen);
  if (document.body.classList.contains('notepad-open') !== wantNotepad) window.__setNotepadOpen?.(wantNotepad);
  if (wantNotepad && initialNotepadViewMode && initialNotepadViewMode !== window.__getNotepadViewMode?.()) {
    window.__setNotepadViewMode?.(initialNotepadViewMode, { silentFocus: true });
  } else if (!wantNotepad && initialEditorViewMode && initialEditorViewMode !== window.__getEditorViewMode?.()) {
    window.__setEditorViewMode?.(initialEditorViewMode, { silentFocus: true });
  }
  const onCloseCb = tutorialOnClose;
  tutorialOnboardingStep = false;
  tutorialOnClose = null;
  tutorialOnBack = null;
  if (typeof onCloseCb === 'function') onCloseCb(Boolean(isSkip));
  requestAnimationFrame(() => window.__focusActiveEditor?.());
}

function goBackFromTutorial() {
  if (!tutorialOpen) return;
  const backCb = tutorialOnBack;
  tutorialOnClose = null;
  tutorialOnBack = null;
  closeTutorial(false);
  if (typeof backCb === 'function') setTimeout(backCb, 60);
}

/**
 * Handles keyboard navigation (ArrowLeft/ArrowRight/Escape) when the tutorial overlay is active.
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
export function handleTutorialKey(e) {
  if (!tutorialOpen) return false;
  if (e.key === 'Escape') { e.preventDefault?.(); closeTutorial(true, true); return true; }
  if (e.key === 'ArrowRight') {
    e.preventDefault?.();
    if (currentStepIdx >= activeSteps.length - 1) closeTutorial(true, false);
    else goToStep(currentStepIdx + 1);
    return true;
  }
  if (e.key === 'ArrowLeft') {
    e.preventDefault?.();
    if (currentStepIdx > 0) goToStep(currentStepIdx - 1);
    else if (tutorialOnboardingStep && tutorialOnBack) goBackFromTutorial();
    return true;
  }
  return false;
}

/**
 * Runs the dataset preset chooser and guided tutorial checks in order after font-picker onboarding finishes.
 * @param {AbortController} ac
 * @returns {void}
 */
export function runBootOnboarding(ac) {
  if (ac?.signal?.aborted) return;
  const openedOobe = openDatasetChooser(false, () => openTutorial(false));
  if (!openedOobe) openTutorial(false);
}

/**
 * Initializes tutorial & dataset-chooser UI triggers and resize handling.
 * @param {AbortController} ac
 * @returns {void}
 */
export function init(ac) {
  const sig = ac.signal;
  window.__isTutorialOpen = isTutorialOpen;
  window.__openTutorial = openTutorial;
  window.__closeTutorial = closeTutorial;
  window.__handleTutorialKey = handleTutorialKey;
  window.__isDatasetChooserOpen = isDatasetChooserOpen;
  window.__openDatasetChooser = openDatasetChooser;
  window.__closeDatasetChooser = closeDatasetChooser;
  window.__handleDatasetChooserKey = handleDatasetChooserKey;

  on($('#tutorial-toggle'), 'click', () => {
    if (isDatasetChooserOpen()) closeDatasetChooser(false, true);
    if (tutorialOpen) closeTutorial(true);
    else openTutorial(true);
  }, false, sig);

  on($('#tutorial-replay-btn'), 'click', () => {
    toolbar.closeAllPopups?.();
    openTutorial(true);
  }, false, sig);

  let posRaf = 0;
  const reposition = () => {
    if (!tutorialOpen || posRaf || !els) return;
    posRaf = requestAnimationFrame(() => {
      posRaf = 0;
      const step = activeSteps[currentStepIdx];
      if (step && els) {
        if (isExtIframe) syncHostTutorialState(true, step.targets || null, stepPrepToken);
        syncActivePopupAndSpotlight(step);
      }
    });
  };
  window.__repositionTutorial = reposition;
  on(window, 'resize', reposition, false, sig);
  on(window, 'orientationchange', reposition, false, sig);

  on(window, 'message', e => {
    const d = e.data;
    if (!d) return;
    if (d.action === 'set-panel-anchors' && tutorialOpen && activeSteps[currentStepIdx]?.openPopup) {
      setTimeout(reposition, 0);
      return;
    }
    if (d.type !== 'latex-panel-tutorial-host-rect') return;
    if (!tutorialOpen || !els || d.token !== stepPrepToken) return;
    currentHostRect = d.rect || null;
    const step = activeSteps[currentStepIdx];
    if (step) positionCardAndSpotlight(els, step, currentHostRect);
  }, false, sig);

  sig.addEventListener('abort', () => {
    cleanupDatasetChooser();
    restoreTempRevealed();
    if (posRaf) cancelAnimationFrame(posRaf);
    if (window.__repositionTutorial === reposition) delete window.__repositionTutorial;
    tutorialOpen = false;
    currentHostRect = null;
    syncHostTutorialState(false, null, stepPrepToken);
    tutorialOnboardingStep = false;
    tutorialOnClose = null;
    tutorialOnBack = null;
    document.body.classList.remove('tutorial-open');
    els?.overlayEl?.remove();
    els = null;
  }, { once: true });
}
