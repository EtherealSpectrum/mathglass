import { $, on, clamp } from '../../core/dom.js';
import * as toolbar from '../toolbar.js';
import { getAllStepDefinitions } from './steps.js';
import {
  isDatasetChooserOpen,
  openDatasetChooser,
  closeDatasetChooser,
  handleDatasetChooserKey,
  cleanupDatasetChooser,
} from './dataset-chooser.js';
import {
  getCombinedVisibleRect,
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
  (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:');

let els = null;
let tutorialOpen = false;
let currentStepIdx = 0;
let activeSteps = [];
let initialNotepadOpen = false;
let initialNotepadViewMode = 'split';
let initialEditorViewMode = 'split';
let stepPrepToken = 0;
let tempRevealedEls = [];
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

function restoreTempRevealed() {
  while (tempRevealedEls.length) {
    const el = tempRevealedEls.pop();
    el?.classList.add('hidden');
  }
}

export function revealTargetsForStep(step) {
  restoreTempRevealed();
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
    onClose: () => closeTutorial(true),
    onPrev: () => {
      if (currentStepIdx <= 0 && tutorialOnboardingStep && tutorialOnBack) {
        goBackFromTutorial();
      } else {
        goToStep(currentStepIdx - 1);
      }
    },
    onNext: isLast => (isLast ? closeTutorial(true) : goToStep(currentStepIdx + 1)),
  });

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!tutorialOpen || token !== stepPrepToken || !els) return;
      positionCardAndSpotlight(els, step, currentHostRect);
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
  const isDesktop = Boolean(window.mathglassDesktop?.isDesktop);
  const isMobile = Boolean(
    document.documentElement.getAttribute('data-mobile') === 'true' ||
    document.documentElement.getAttribute('data-touch') === 'true' ||
    window.MathGlassAndroid ||
    (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
    location.protocol === 'capacitor:' ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  );
  const isExtension = !isDesktop && !isMobile &&
    (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:');
  activeSteps = getAllStepDefinitions({ isDesktop, isMobile, isExtension });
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
export function closeTutorial(markSeen = true) {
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
  if (typeof onCloseCb === 'function') onCloseCb();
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
  if (e.key === 'Escape') { e.preventDefault?.(); closeTutorial(true); return true; }
  if (e.key === 'ArrowRight') {
    e.preventDefault?.();
    if (currentStepIdx >= activeSteps.length - 1) closeTutorial(true);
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
        positionCardAndSpotlight(els, step, currentHostRect);
      }
    });
  };
  on(window, 'resize', reposition, false, sig);

  on(window, 'message', e => {
    const d = e.data;
    if (!d || d.type !== 'latex-panel-tutorial-host-rect') return;
    if (!tutorialOpen || !els || d.token !== stepPrepToken) return;
    currentHostRect = d.rect || null;
    const step = activeSteps[currentStepIdx];
    if (step) positionCardAndSpotlight(els, step, currentHostRect);
  }, false, sig);

  sig.addEventListener('abort', () => {
    cleanupDatasetChooser();
    restoreTempRevealed();
    if (posRaf) cancelAnimationFrame(posRaf);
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
