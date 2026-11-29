import { KEYS, FONT_PRESETS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { state, applySansFont } from '../settings.js';

export const ONBOARDING_FONT_OPTIONS = [
  { id: 'default', label: 'Σύστημα (προεπιλογή)', stack: FONT_PRESETS.sans.default },
  { id: 'segoe', label: 'Segoe UI', stack: FONT_PRESETS.sans.segoe },
  { id: 'arial', label: 'Arial', stack: FONT_PRESETS.sans.arial },
  { id: 'georgia', label: 'Georgia', stack: FONT_PRESETS.sans.georgia },
  { id: 'verdana', label: 'Verdana', stack: FONT_PRESETS.sans.verdana },
];

let modalEl = null;
let pickerOpen = false;
let selectedFont = 'default';
let pendingCallback = null;

/**
 * Returns whether the first-run font picker modal is currently visible.
 * @returns {boolean}
 */
export function isFontPickerOpen() {
  return pickerOpen;
}

/**
 * Closes the first-run font picker, optionally applying and persisting the chosen font.
 * @param {boolean} applyChoice - True to save `selectedFont`, false for default ("Αργότερα").
 * @returns {void}
 */
export function closeFontPicker(applyChoice = true) {
  if (!pickerOpen) return;
  pickerOpen = false;
  const chosen = applyChoice ? selectedFont : 'default';
  applySansFont(chosen, true);
  state.firstRun = false;
  set(KEYS.firstRun, false);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const cb = pendingCallback;
  pendingCallback = null;
  if (typeof cb === 'function') cb(chosen);
  else requestAnimationFrame(() => window.__focusActiveEditor?.());
}

function renderPickerModal() {
  if (!modalEl) return;
  const activeOpt = ONBOARDING_FONT_OPTIONS.find(o => o.id === selectedFont) || ONBOARDING_FONT_OPTIONS[0];

  const radiosHtml = ONBOARDING_FONT_OPTIONS.map(opt => {
    const checked = opt.id === selectedFont;
    return `
      <label class="mg-font-opt${checked ? ' is-selected' : ''}" data-font-id="${opt.id}">
        <input type="radio" name="mg-first-run-font" value="${opt.id}" ${checked ? 'checked' : ''}>
        <span class="mg-font-radio-dot" aria-hidden="true"></span>
        <span class="mg-font-opt-name" style="font-family:${opt.stack.replace(/"/g, '&quot;')}">${opt.label}</span>
      </label>
    `;
  }).join('');

  modalEl.innerHTML = `
    <div class="mg-font-backdrop" data-font-dismiss="true"></div>
    <div class="mg-font-card" role="dialog" aria-modal="true" aria-labelledby="mg-font-title">
      <div class="mg-font-header">
        <span class="mg-font-eyebrow">Βήμα 3 από 3 · Γραμματοσειρά</span>
        <button type="button" class="mg-font-close" id="mg-font-close-x" title="Παράλειψη (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>
      <h2 class="mg-font-title" id="mg-font-title">🔤 Επιλογή Γραμματοσειράς</h2>
      <p class="mg-font-subtitle">Διάλεξε γραμματοσειρά προεπισκόπησης και κειμένου (αλλάζει ανά πάσα στιγμή από τις Ρυθμίσεις):</p>
      <div class="mg-font-list" role="radiogroup" aria-label="Επιλογή γραμματοσειράς">
        ${radiosHtml}
      </div>
      <div class="mg-font-preview-box">
        <div class="mg-font-preview-label">Προεπισκόπηση</div>
        <div class="mg-font-preview-sample" id="mg-font-preview-sample" style="font-family:${activeOpt.stack.replace(/"/g, '&quot;')}">
          x = ½ · a · t²
        </div>
      </div>
      <div class="mg-font-actions">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-font-later">Παράλειψη</button>
        <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-font-start">✅ Ολοκλήρωση</button>
      </div>
    </div>
  `;

  modalEl.querySelectorAll('input[name="mg-first-run-font"]').forEach(input => {
    input.addEventListener('change', () => {
      selectedFont = input.value;
      const opt = ONBOARDING_FONT_OPTIONS.find(o => o.id === selectedFont) || ONBOARDING_FONT_OPTIONS[0];
      modalEl.querySelectorAll('.mg-font-opt').forEach(el => {
        el.classList.toggle('is-selected', el.getAttribute('data-font-id') === selectedFont);
      });
      const sample = $('#mg-font-preview-sample');
      if (sample) sample.style.fontFamily = opt.stack;
      applySansFont(selectedFont, false);
    });
  });

  $('#mg-font-later')?.addEventListener('click', () => closeFontPicker(false));
  $('#mg-font-close-x')?.addEventListener('click', () => closeFontPicker(false));
  $('#mg-font-start')?.addEventListener('click', () => closeFontPicker(true));
  modalEl.querySelector('[data-font-dismiss="true"]')?.addEventListener('click', () => closeFontPicker(false));
}

/**
 * Opens the first-run font selection modal.
 * @param {{ force?: boolean, onComplete?: (fontId: string) => void }} [options]
 * @returns {boolean} True if modal was opened.
 */
export function openFontPicker(options = {}) {
  const { force = false, onComplete = null } = options;
  if (!force && state.firstRun === false) return false;
  if (pickerOpen) return true;

  selectedFont = ONBOARDING_FONT_OPTIONS.some(o => o.id === state.sansFont) ? state.sansFont : 'default';
  pendingCallback = onComplete;
  pickerOpen = true;

  if (!modalEl || !document.body.contains(modalEl)) {
    modalEl = document.createElement('div');
    modalEl.className = 'mg-font-overlay';
    modalEl.id = 'mg-font-picker-overlay';
    document.body.appendChild(modalEl);
  }
  modalEl.classList.add('active');
  document.body.classList.add('onboarding-open');
  renderPickerModal();
  return true;
}

/**
 * Keyboard handler for the first-run font picker modal (`Escape` -> Later, `Enter` -> Start).
 * @param {KeyboardEvent} e
 * @returns {boolean} True if event was consumed.
 */
export function handleFontPickerKey(e) {
  if (!pickerOpen) return false;
  if (e.key === 'Escape') {
    e.preventDefault?.();
    closeFontPicker(false);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault?.();
    closeFontPicker(true);
    return true;
  }
  return false;
}

/**
 * Initializes first-run onboarding check and runs `onDone` once complete (or immediately if not first run).
 * @param {AbortController} ac
 * @param {() => void} [onDone]
 * @returns {Promise<void>}
 */
export async function initFontPicker(ac, onDone, opts = {}) {
  window.__isFontPickerOpen = isFontPickerOpen;
  window.__closeFontPicker = closeFontPicker;
  window.__handleFontPickerKey = handleFontPickerKey;

  ac.signal.addEventListener('abort', () => {
    pickerOpen = false;
    document.body.classList.remove('onboarding-open');
    modalEl?.remove();
    modalEl = null;
  }, { once: true });

  const stored = await get([KEYS.firstRun, KEYS.sansFont]);
  const rawFirst = stored[KEYS.firstRun] ?? mirrorGet(KEYS.firstRun, 'bool');
  const isFirst = rawFirst === undefined ? true : rawFirst !== false;
  state.firstRun = isFirst;

  if (opts.autoOpen !== false && isFirst && !ac.signal.aborted) {
    openFontPicker({
      force: true,
      onComplete: () => { if (!ac.signal.aborted) onDone?.(); },
    });
  } else if (opts.autoOpen !== false) {
    onDone?.();
  }
}
