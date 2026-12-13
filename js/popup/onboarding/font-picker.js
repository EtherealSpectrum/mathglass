import { KEYS, FONT_PRESETS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { state, applySansFont, applyMonoFont } from '../settings/index.js';

export const ONBOARDING_FONT_OPTIONS = [
  { id: 'default', label: 'Σύστημα (προεπιλογή)', stack: FONT_PRESETS.sans.default },
  { id: 'roboto', label: 'Roboto', stack: FONT_PRESETS.sans.roboto },
  { id: 'inter', label: 'Inter', stack: FONT_PRESETS.sans.inter },
  { id: 'noto', label: 'Noto Sans', stack: FONT_PRESETS.sans.noto },
  { id: 'segoe', label: 'Segoe UI', stack: FONT_PRESETS.sans.segoe },
  { id: 'arial', label: 'Arial', stack: FONT_PRESETS.sans.arial },
  { id: 'calibri', label: 'Calibri', stack: FONT_PRESETS.sans.calibri },
  { id: 'trebuchet', label: 'Trebuchet MS', stack: FONT_PRESETS.sans.trebuchet },
  { id: 'verdana', label: 'Verdana', stack: FONT_PRESETS.sans.verdana },
  { id: 'tahoma', label: 'Tahoma', stack: FONT_PRESETS.sans.tahoma },
  { id: 'georgia', label: 'Georgia', stack: FONT_PRESETS.sans.georgia },
  { id: 'notoSerif', label: 'Noto Serif', stack: FONT_PRESETS.sans.notoSerif },
  { id: 'times', label: 'Times New Roman', stack: FONT_PRESETS.sans.times },
  { id: 'palatino', label: 'Palatino', stack: FONT_PRESETS.sans.palatino },
];

export const ONBOARDING_MONO_FONT_OPTIONS = [
  { id: 'default', label: 'Consolas (Προεπιλογή)', stack: FONT_PRESETS.mono.default },
  { id: 'fira', label: 'Fira Code', stack: FONT_PRESETS.mono.fira },
  { id: 'cascadia', label: 'Cascadia Code', stack: FONT_PRESETS.mono.cascadia },
  { id: 'robotoMono', label: 'Roboto Mono', stack: FONT_PRESETS.mono.robotoMono },
  { id: 'dejavu', label: 'DejaVu Sans Mono', stack: FONT_PRESETS.mono.dejavu },
  { id: 'courier', label: 'Courier New', stack: FONT_PRESETS.mono.courier },
];

let modalEl = null;
let pickerOpen = false;
let selectedFont = 'default';
let selectedMonoFont = 'default';
let pendingCallback = null;
let pendingBackCallback = null;
let pendingSkipCallback = null;

function escAttr(str) {
  return String(str || '').replace(/"/g, '&quot;');
}

function renderRadioGroup(options, activeId, radioName, groupAttr) {
  return options.map(opt => {
    const checked = opt.id === activeId;
    return `
      <label class="mg-font-opt${checked ? ' is-selected' : ''}" data-${groupAttr}="${opt.id}">
        <input type="radio" name="${radioName}" value="${opt.id}" ${checked ? 'checked' : ''}>
        <span class="mg-font-radio-dot" aria-hidden="true"></span>
        <span class="mg-font-opt-name" style="font-family:${escAttr(opt.stack)}">${opt.label}</span>
      </label>
    `;
  }).join('');
}

/**
 * Returns whether the first-run font picker modal is currently visible.
 * @returns {boolean}
 */
export function isFontPickerOpen() {
  return pickerOpen;
}

/**
 * Closes the first-run font picker, optionally applying and persisting both chosen fonts.
 * @param {boolean} applyChoice - True to save chosen fonts, false to reset both to defaults.
 * @returns {void}
 */
export function closeFontPicker(applyChoice = true, isSkip = !applyChoice) {
  if (!pickerOpen) return;
  pickerOpen = false;
  const chosenSans = applyChoice ? selectedFont : 'default';
  const chosenMono = applyChoice ? selectedMonoFont : 'default';
  applySansFont(chosenSans, true);
  applyMonoFont(chosenMono, true);
  state.firstRun = false;
  set(KEYS.firstRun, false);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const cb = pendingCallback;
  const skipCb = pendingSkipCallback;
  pendingCallback = null;
  pendingBackCallback = null;
  pendingSkipCallback = null;
  if (isSkip) {
    if (typeof skipCb === 'function') skipCb(chosenSans, chosenMono, applyChoice);
    else requestAnimationFrame(() => window.__focusActiveEditor?.());
  } else if (typeof cb === 'function') {
    cb(chosenSans, chosenMono, applyChoice);
  } else {
    requestAnimationFrame(() => window.__focusActiveEditor?.());
  }
}

/**
 * Navigates back to the previous onboarding step while keeping the currently selected fonts.
 * @returns {void}
 */
export function goBackFontPicker() {
  if (!pickerOpen) return;
  pickerOpen = false;
  applySansFont(selectedFont, true);
  applyMonoFont(selectedMonoFont, true);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const backCb = pendingBackCallback;
  pendingCallback = null;
  pendingBackCallback = null;
  pendingSkipCallback = null;
  if (typeof backCb === 'function') setTimeout(backCb, 60);
  else requestAnimationFrame(() => window.__focusActiveEditor?.());
}

function renderPickerModal() {
  if (!modalEl) return;
  const activeSans = ONBOARDING_FONT_OPTIONS.find(o => o.id === selectedFont) || ONBOARDING_FONT_OPTIONS[0];
  const activeMono = ONBOARDING_MONO_FONT_OPTIONS.find(o => o.id === selectedMonoFont) || ONBOARDING_MONO_FONT_OPTIONS[0];

  const sansRadiosHtml = renderRadioGroup(ONBOARDING_FONT_OPTIONS, selectedFont, 'mg-first-run-font', 'font-id');
  const monoRadiosHtml = renderRadioGroup(ONBOARDING_MONO_FONT_OPTIONS, selectedMonoFont, 'mg-first-run-mono-font', 'mono-font-id');

  modalEl.innerHTML = `
    <div class="mg-font-backdrop"></div>
    <div class="mg-font-card mg-font-card--dual" role="dialog" aria-modal="true" aria-labelledby="mg-font-title">
      <div class="mg-font-header">
        <span class="mg-font-eyebrow">Βήμα 3 από 4 · Γραμματοσειρές</span>
        <button type="button" class="mg-font-close" id="mg-font-close-x" title="Παράλειψη (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>
      <h2 class="mg-font-title" id="mg-font-title">🔤 Επιλογή Γραμματοσειρών</h2>
      <p class="mg-font-subtitle">Διάλεξε γραμματοσειρά για το κείμενο και τον κώδικα (αλλάζουν ανά πάσα στιγμή από τις Ρυθμίσεις):</p>

      <div class="mg-font-section">
        <div class="mg-font-section-title">Γραμματοσειρά Κειμένου</div>
        <div class="mg-font-list mg-font-list--grid" role="radiogroup" aria-label="Γραμματοσειρά Κειμένου">
          ${sansRadiosHtml}
        </div>
        <div class="mg-font-preview-box">
          <div class="mg-font-preview-label">Προεπισκόπηση Κειμένου</div>
          <div class="mg-font-preview-sample" id="mg-font-preview-sample" style="font-family:${escAttr(activeSans.stack)}">
            x = ½ · a · t² · Θεώρημα
          </div>
        </div>
      </div>

      <div class="mg-font-section">
        <div class="mg-font-section-title">Γραμματοσειρά Κώδικα</div>
        <div class="mg-font-list mg-font-list--grid" role="radiogroup" aria-label="Γραμματοσειρά Κώδικα">
          ${monoRadiosHtml}
        </div>
        <div class="mg-font-preview-box">
          <div class="mg-font-preview-label">Προεπισκόπηση Κώδικα</div>
          <div class="mg-font-preview-sample mg-font-preview-sample--mono" id="mg-mono-font-preview-sample" style="font-family:${escAttr(activeMono.stack)}">
            \\frac{a + b}{2} + [b]κείμενο[/b]
          </div>
        </div>
      </div>

      <div class="mg-font-actions${pendingBackCallback ? ' mg-font-actions--split' : ''}">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-font-later">Παράλειψη</button>
        <div class="mg-tut-nav-btns">
          ${pendingBackCallback ? '<button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-font-prev">Προηγούμενο</button>' : ''}
          <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-font-start">Συνέχεια →</button>
        </div>
      </div>
    </div>
  `;

  modalEl.querySelectorAll('input[name="mg-first-run-font"]').forEach(input => {
    input.addEventListener('change', () => {
      selectedFont = input.value;
      const opt = ONBOARDING_FONT_OPTIONS.find(o => o.id === selectedFont) || ONBOARDING_FONT_OPTIONS[0];
      modalEl.querySelectorAll('[data-font-id]').forEach(el => {
        el.classList.toggle('is-selected', el.getAttribute('data-font-id') === selectedFont);
      });
      const sample = $('#mg-font-preview-sample');
      if (sample) sample.style.fontFamily = opt.stack;
      applySansFont(selectedFont, false);
    });
  });

  modalEl.querySelectorAll('input[name="mg-first-run-mono-font"]').forEach(input => {
    input.addEventListener('change', () => {
      selectedMonoFont = input.value;
      const opt = ONBOARDING_MONO_FONT_OPTIONS.find(o => o.id === selectedMonoFont) || ONBOARDING_MONO_FONT_OPTIONS[0];
      modalEl.querySelectorAll('[data-mono-font-id]').forEach(el => {
        el.classList.toggle('is-selected', el.getAttribute('data-mono-font-id') === selectedMonoFont);
      });
      const sample = $('#mg-mono-font-preview-sample');
      if (sample) sample.style.fontFamily = opt.stack;
      applyMonoFont(selectedMonoFont, false);
    });
  });

  $('#mg-font-later')?.addEventListener('click', () => closeFontPicker(false));
  $('#mg-font-close-x')?.addEventListener('click', () => closeFontPicker(false));
  $('#mg-font-prev')?.addEventListener('click', () => goBackFontPicker());
  $('#mg-font-start')?.addEventListener('click', () => closeFontPicker(true));
}

/**
 * Opens the first-run dual font selection modal (Sans + Monospace code font).
 * @param {{ force?: boolean, onComplete?: (sansId: string, monoId: string, applyChoice?: boolean) => void, onBack?: () => void, onSkip?: (sansId: string, monoId: string, applyChoice?: boolean) => void }} [options]
 * @returns {boolean} True if modal was opened.
 */
export function openFontPicker(options = {}) {
  const { force = false, onComplete = null, onBack = null, onSkip = null } = options;
  if (!force && state.firstRun === false) return false;
  if (pickerOpen) return true;

  selectedFont = ONBOARDING_FONT_OPTIONS.some(o => o.id === state.sansFont) ? state.sansFont : 'default';
  selectedMonoFont = ONBOARDING_MONO_FONT_OPTIONS.some(o => o.id === state.monoFont) ? state.monoFont : 'default';
  pendingCallback = onComplete;
  pendingBackCallback = typeof onBack === 'function' ? onBack : null;
  pendingSkipCallback = typeof onSkip === 'function' ? onSkip : null;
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
 * @param {{ autoOpen?: boolean }} [opts]
 * @returns {Promise<void>}
 */
export async function initFontPicker(ac, onDone, opts = {}) {
  window.__isFontPickerOpen = isFontPickerOpen;
  window.__closeFontPicker = closeFontPicker;
  window.__handleFontPickerKey = handleFontPickerKey;

  ac.signal.addEventListener('abort', () => {
    pickerOpen = false;
    pendingCallback = null;
    pendingBackCallback = null;
    pendingSkipCallback = null;
    document.body.classList.remove('onboarding-open');
    modalEl?.remove();
    modalEl = null;
  }, { once: true });

  const stored = await get([KEYS.firstRun, KEYS.sansFont, KEYS.monoFont]);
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
