import { KEYS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { set } from '../../core/storage.js';
import { state } from '../settings.js';

let modalEl = null;
let welcomeOpen = false;
let pendingContinue = null;
let pendingSkip = null;

/**
 * Returns whether the Step 1 first-run Welcome screen is open.
 * @returns {boolean}
 */
export function isWelcomeOpen() {
  return welcomeOpen;
}

/**
 * Closes the first-run Welcome modal and triggers either the next onboarding step or skip-to-editor.
 * @param {boolean} [proceed=true] - True to continue to Toolbar Chooser, false to skip onboarding.
 * @returns {void}
 */
export function closeWelcome(proceed = true) {
  if (!welcomeOpen) return;
  welcomeOpen = false;
  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');

  if (!proceed) {
    state.firstRun = false;
    set(KEYS.firstRun, false);
    try {
      localStorage.setItem('latex_dataset_chosen', 'true');
      localStorage.setItem('latex_tutorial_seen', 'true');
    } catch { }
    const skipCb = pendingSkip;
    pendingContinue = null;
    pendingSkip = null;
    if (typeof skipCb === 'function') skipCb();
    else requestAnimationFrame(() => window.__focusActiveEditor?.());
    return;
  }

  const nextCb = pendingContinue;
  pendingContinue = null;
  pendingSkip = null;
  if (typeof nextCb === 'function') setTimeout(nextCb, 60);
}

function renderWelcomeModal() {
  if (!modalEl) return;
  modalEl.innerHTML = `
    <div class="mg-font-backdrop" data-welcome-dismiss="true"></div>
    <div class="mg-font-card" role="dialog" aria-modal="true" aria-labelledby="mg-welcome-title">
      <div class="mg-font-header">
        <span class="mg-font-eyebrow">Βήμα 1 από 3 · Καλωσόρισμα</span>
        <button type="button" class="mg-font-close" id="mg-welcome-close-x" title="Παράλειψη (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>
      <h2 class="mg-font-title" id="mg-welcome-title">👋 Καλώς ήρθες στο MathGlass!</h2>
      <p class="mg-font-subtitle">
        Γράψε εξισώσεις LaTeX με ζωντανή προεπισκόπηση KaTeX και κείμενα phpBB σε ένα διαφανές, γρήγορο περιβάλλον.
      </p>
      <div class="mg-font-preview-box">
        <div class="mg-font-preview-label">Γρήγορη ρύθμιση (2 βήματα)</div>
        <div class="mg-welcome-steps">
          <div class="mg-welcome-step-row"><strong>1.</strong> 🧰 Επιλογή σετ εργαλειοθήκης συμβόλων</div>
          <div class="mg-welcome-step-row"><strong>2.</strong> 🔤 Επιλογή γραμματοσειρών κειμένου, προεπισκόπησης &amp; κώδικα</div>
        </div>
      </div>
      <div class="mg-font-actions">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-welcome-skip">Παράλειψη</button>
        <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-welcome-next">Συνέχεια →</button>
      </div>
    </div>
  `;

  $('#mg-welcome-next')?.addEventListener('click', () => closeWelcome(true));
  $('#mg-welcome-skip')?.addEventListener('click', () => closeWelcome(false));
  $('#mg-welcome-close-x')?.addEventListener('click', () => closeWelcome(false));
  modalEl.querySelector('[data-welcome-dismiss="true"]')?.addEventListener('click', () => closeWelcome(false));
}

/**
 * Opens the Step 1 first-run Welcome screen.
 * @param {{ onContinue?: () => void, onSkip?: () => void }} [options]
 * @returns {boolean}
 */
export function openWelcome(options = {}) {
  if (welcomeOpen) return true;
  pendingContinue = typeof options.onContinue === 'function' ? options.onContinue : null;
  pendingSkip = typeof options.onSkip === 'function' ? options.onSkip : null;
  welcomeOpen = true;

  if (!modalEl || !document.body.contains(modalEl)) {
    modalEl = document.createElement('div');
    modalEl.className = 'mg-font-overlay';
    modalEl.id = 'mg-welcome-overlay';
    document.body.appendChild(modalEl);
  }
  modalEl.classList.add('active');
  document.body.classList.add('onboarding-open');
  renderWelcomeModal();
  return true;
}

/**
 * Handles Enter / Escape while the Step 1 Welcome screen is open.
 * @param {KeyboardEvent} e
 * @returns {boolean}
 */
export function handleWelcomeKey(e) {
  if (!welcomeOpen) return false;
  if (e.key === 'Escape') {
    e.preventDefault?.();
    closeWelcome(false);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault?.();
    closeWelcome(true);
    return true;
  }
  return false;
}

/**
 * Registers Step 1 Welcome handlers and cleanup on abort.
 * @param {AbortController} ac
 * @returns {void}
 */
export function initWelcome(ac) {
  window.__isWelcomeOpen = isWelcomeOpen;
  window.__closeWelcome = closeWelcome;
  window.__handleWelcomeKey = handleWelcomeKey;
  ac.signal.addEventListener('abort', () => {
    welcomeOpen = false;
    pendingContinue = null;
    pendingSkip = null;
    document.body.classList.remove('onboarding-open');
    modalEl?.remove();
    modalEl = null;
  }, { once: true });
}
