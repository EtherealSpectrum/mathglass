import { KEYS, DEFAULTS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { renderToString as renderMathToString, normalizeEngine } from '../../core/math-engine.js';
import { state, applyMathEngine } from '../settings.js';

export const ONBOARDING_ENGINE_OPTIONS = [
  {
    id: 'latex',
    title: 'LaTeX · MathJax',
    badge: 'Προεπιλογή',
    desc: 'Πλήρης συμβατότητα LaTeX και mathematica.gr, απόδοση SVG υψηλής ευκρίνειας και τυπική σύνταξη (π.χ. \\text{£}, \\text{ø}).',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\text{£}\\;\\text{¶}\\;\\text{ø}',
  },
  {
    id: 'katex',
    title: 'KaTeX',
    badge: 'Υψηλή ταχύτητα',
    desc: 'Αστραπιαία απόδοση HTML/CSS και κλασική σύνταξη KaTeX στις μπάρες συμβόλων & autocomplete (π.χ. \\pounds, \\P, \\text{\\o}).',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\pounds\\;\\P\\;\\text{\\o}',
  },
];

let modalEl = null;
let pickerOpen = false;
let selectedEngine = DEFAULTS.mathEngine;
let pendingCallback = null;
let pendingBackCallback = null;
let pendingSkipCallback = null;

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isEnginePickerOpen() {
  return pickerOpen;
}

export function closeEnginePicker(applyChoice = true, isSkip = !applyChoice) {
  if (!pickerOpen) return;
  pickerOpen = false;
  const chosen = normalizeEngine(applyChoice ? selectedEngine : DEFAULTS.mathEngine);
  applyMathEngine(chosen, true);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const cb = pendingCallback;
  const skipCb = pendingSkipCallback;
  pendingCallback = null;
  pendingBackCallback = null;
  pendingSkipCallback = null;
  if (isSkip) {
    if (typeof skipCb === 'function') skipCb(chosen, applyChoice);
    else requestAnimationFrame(() => window.__focusActiveEditor?.());
  } else if (typeof cb === 'function') {
    cb(chosen, applyChoice);
  } else {
    requestAnimationFrame(() => window.__focusActiveEditor?.());
  }
}

export function goBackEnginePicker() {
  if (!pickerOpen) return;
  pickerOpen = false;
  applyMathEngine(selectedEngine, true);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const backCb = pendingBackCallback;
  pendingCallback = null;
  pendingBackCallback = null;
  pendingSkipCallback = null;
  if (typeof backCb === 'function') setTimeout(backCb, 60);
  else requestAnimationFrame(() => window.__focusActiveEditor?.());
}

function renderSampleMathHtml(opt) {
  try {
    return renderMathToString(opt.sample, {
      engine: opt.id,
      displayMode: false,
      throwOnError: false,
    });
  } catch {
    return `<code>${escHtml(opt.sample)}</code>`;
  }
}

function renderPickerModal() {
  if (!modalEl) return;
  const optionsHtml = ONBOARDING_ENGINE_OPTIONS.map(opt => {
    const checked = opt.id === selectedEngine;
    const mathPreview = renderSampleMathHtml(opt);
    return `
      <label class="mg-font-opt mg-engine-opt${checked ? ' is-selected' : ''}" data-engine-id="${opt.id}">
        <input type="radio" name="mg-first-run-engine" value="${opt.id}" ${checked ? 'checked' : ''}>
        <div class="mg-engine-opt-head">
          <span class="mg-font-radio-dot" aria-hidden="true"></span>
          <span class="mg-engine-opt-title">${escHtml(opt.title)}</span>
          <span class="mg-engine-badge">${escHtml(opt.badge)}</span>
        </div>
        <div class="mg-engine-opt-desc">${escHtml(opt.desc)}</div>
        <div class="mg-engine-opt-preview">${mathPreview}</div>
      </label>
    `;
  }).join('');

  modalEl.innerHTML = `
    <div class="mg-font-backdrop"></div>
    <div class="mg-font-card mg-font-card--dual" role="dialog" aria-modal="true" aria-labelledby="mg-engine-title">
      <div class="mg-font-header">
        <span class="mg-font-eyebrow">Βήμα 2 από 4 · Μηχανή Απόδοσης</span>
        <button type="button" class="mg-font-close" id="mg-engine-close-x" title="Παράλειψη (Esc)" aria-label="Κλείσιμο">&times;</button>
      </div>
      <h2 class="mg-font-title" id="mg-engine-title">⚙️ Επιλογή Μηχανής Απόδοσης</h2>
      <p class="mg-font-subtitle">Διάλεξε τη μηχανή απόδοσης εξισώσεων. Η εργαλειοθήκη, το autocomplete και το πληκτρολόγιο προσαρμόζονται αυτόματα και μπορείς να την αλλάξεις ανά πάσα στιγμή από τις <strong>Ρυθμίσεις</strong>:</p>

      <div class="mg-engine-list" role="radiogroup" aria-label="Μηχανή Απόδοσης Μαθηματικών">
        ${optionsHtml}
      </div>

      <div class="mg-font-actions${pendingBackCallback ? ' mg-font-actions--split' : ''}">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-engine-later">Παράλειψη</button>
        <div class="mg-tut-nav-btns">
          ${pendingBackCallback ? '<button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-engine-prev">Προηγούμενο</button>' : ''}
          <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-engine-next">Συνέχεια →</button>
        </div>
      </div>
    </div>
  `;

  modalEl.querySelectorAll('input[name="mg-first-run-engine"]').forEach(input => {
    input.addEventListener('change', () => {
      selectedEngine = normalizeEngine(input.value);
      modalEl.querySelectorAll('[data-engine-id]').forEach(el => {
        el.classList.toggle('is-selected', el.getAttribute('data-engine-id') === selectedEngine);
      });
      applyMathEngine(selectedEngine, false);
    });
  });

  $('#mg-engine-later')?.addEventListener('click', () => closeEnginePicker(false, true));
  $('#mg-engine-close-x')?.addEventListener('click', () => closeEnginePicker(false, true));
  $('#mg-engine-prev')?.addEventListener('click', () => goBackEnginePicker());
  $('#mg-engine-next')?.addEventListener('click', () => closeEnginePicker(true, false));
}

export function openEnginePicker(options = {}) {
  const { force = false, onComplete = null, onBack = null, onSkip = null } = options;
  if (!force && state.firstRun === false) return false;
  if (pickerOpen) return true;

  selectedEngine = normalizeEngine(state.mathEngine || DEFAULTS.mathEngine);
  pendingCallback = typeof onComplete === 'function' ? onComplete : null;
  pendingBackCallback = typeof onBack === 'function' ? onBack : null;
  pendingSkipCallback = typeof onSkip === 'function' ? onSkip : null;
  pickerOpen = true;

  if (!modalEl || !document.body.contains(modalEl)) {
    modalEl = document.createElement('div');
    modalEl.className = 'mg-font-overlay';
    modalEl.id = 'mg-engine-picker-overlay';
    document.body.appendChild(modalEl);
  }
  modalEl.classList.add('active');
  document.body.classList.add('onboarding-open');
  renderPickerModal();
  return true;
}

export function handleEnginePickerKey(e) {
  if (!pickerOpen) return false;
  if (e.key === 'Escape') {
    e.preventDefault?.();
    closeEnginePicker(false, true);
    return true;
  }
  if (e.key === 'Enter') {
    e.preventDefault?.();
    closeEnginePicker(true, false);
    return true;
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault?.();
    selectedEngine = selectedEngine === 'latex' ? 'katex' : 'latex';
    const input = modalEl?.querySelector(`input[name="mg-first-run-engine"][value="${selectedEngine}"]`);
    if (input) input.checked = true;
    modalEl?.querySelectorAll('[data-engine-id]').forEach(el => {
      el.classList.toggle('is-selected', el.getAttribute('data-engine-id') === selectedEngine);
    });
    applyMathEngine(selectedEngine, false);
    return true;
  }
  return false;
}

export async function initEnginePicker(ac) {
  window.__isEnginePickerOpen = isEnginePickerOpen;
  window.__closeEnginePicker = closeEnginePicker;
  window.__handleEnginePickerKey = handleEnginePickerKey;

  ac.signal.addEventListener('abort', () => {
    pickerOpen = false;
    pendingCallback = null;
    pendingBackCallback = null;
    pendingSkipCallback = null;
    document.body.classList.remove('onboarding-open');
    modalEl?.remove();
    modalEl = null;
  }, { once: true });

  const stored = await get([KEYS.mathEngine]);
  const saved = stored[KEYS.mathEngine] ?? mirrorGet(KEYS.mathEngine);
  if (saved !== undefined) {
    selectedEngine = normalizeEngine(saved);
  } else {
    set(KEYS.mathEngine, DEFAULTS.mathEngine);
  }
}
