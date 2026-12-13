import { KEYS, DEFAULTS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { get, set, mirrorGet } from '../../core/storage.js';
import { renderToString as renderMathToString, normalizeEngine, normalizeBusyTexFallbackEngine } from '../../core/math-engine.js';
import { isBusyTexReady, compileBusyTex, buildBusyTexHtmlMarkup } from '../../core/busytex/index.js';
import { state, applyMathEngine, applyBusyTexFallbackEngine, applyForumOverrideEnabled } from '../settings/index.js';

const ONBOARDING_DEFAULT_ENGINE = 'cm';

export const ONBOARDING_ENGINE_OPTIONS = [
  {
    id: 'latex',
    title: 'MathJax',
    badge: 'Πλήρης κάλυψη',
    desc: 'Πλήρης συμβατότητα LaTeX και mathematica.gr, απόδοση SVG υψηλής ευκρίνειας και τυπική σύνταξη (π.χ. \\text{£}, \\text{ø}).',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\text{£}\\;\\text{¶}\\;\\text{ø}',
  },
  {
    id: 'classic',
    title: 'Classic TeX',
    badge: 'Κλασικό TeX',
    desc: 'Κλασικό προφίλ latexrender / dvips με ενισχυμένη γλυφή Computer Modern και πλήρη συμβατότητα LaTeX.',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\text{£}\\;\\text{¶}\\;\\text{ø}',
  },
  {
    id: 'katex',
    title: 'KaTeX',
    badge: 'Υψηλή ταχύτητα',
    desc: 'Αστραπιαία απόδοση HTML/CSS και κλασική σύνταξη KaTeX στις μπάρες συμβόλων & autocomplete (π.χ. \\pounds, \\P, \\text{\\o}).',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\pounds\\;\\P\\;\\text{\\o}',
  },
  {
    id: 'cm',
    title: 'Computer Modern',
    badge: 'Προεπιλογή · Αυθεντικό TeX',
    desc: 'Αυθεντική γραμματοσειρά Computer Modern / Latin Modern με πλήρη κάλυψη LaTeX (MathJax v4 SVG).',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\text{£}\\;\\text{¶}\\;\\text{ø}',
  },
  {
    id: 'busytex',
    title: 'BusyTeX (pdfLaTeX)',
    badge: 'pdfLaTeX · WASM',
    desc: 'Πραγματικός μεταγλωττιστής pdfLaTeX (WASM) με πρόοδο % και απόδοση PDF.js αυθεντικής τυπογραφίας LaTeX.',
    sample: 'I = \\int_0^\\pi \\sin x\\,dx = 2 \\;\\cdot\\; \\text{£}\\;\\text{¶}\\;\\text{ø}',
  },
];

let modalEl = null;
let pickerOpen = false;
let selectedEngine = ONBOARDING_DEFAULT_ENGINE;
let hasSavedEngine = false;
let initialEngineOnOpen = ONBOARDING_DEFAULT_ENGINE;
let selectedBusyTexFallback = DEFAULTS.busytexFallbackEngine;
let initialBusyTexFallbackOnOpen = DEFAULTS.busytexFallbackEngine;
let selectedForumOverride = DEFAULTS.forumOverrideEnabled;
let initialForumOverrideOnOpen = DEFAULTS.forumOverrideEnabled;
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
  const chosen = normalizeEngine(applyChoice ? selectedEngine : initialEngineOnOpen);
  const chosenFallback = normalizeBusyTexFallbackEngine(applyChoice ? selectedBusyTexFallback : initialBusyTexFallbackOnOpen);
  const chosenForumOverride = applyChoice ? selectedForumOverride : initialForumOverrideOnOpen;
  hasSavedEngine = true;
  applyBusyTexFallbackEngine(chosenFallback, true);
  applyMathEngine(chosen, true);
  applyForumOverrideEnabled(chosenForumOverride, true);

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
  hasSavedEngine = true;
  applyBusyTexFallbackEngine(selectedBusyTexFallback, true);
  applyMathEngine(selectedEngine, true);
  applyForumOverrideEnabled(selectedForumOverride, true);

  modalEl?.classList.remove('active');
  document.body.classList.remove('onboarding-open');
  const backCb = pendingBackCallback;
  pendingCallback = null;
  pendingBackCallback = null;
  pendingSkipCallback = null;
  if (typeof backCb === 'function') setTimeout(backCb, 60);
  else requestAnimationFrame(() => window.__focusActiveEditor?.());
}

const engineSampleCache = new Map();

function renderSampleMathHtml(opt) {
  const key = `${opt.id}:${opt.sample}`;
  if (engineSampleCache.has(key)) return engineSampleCache.get(key);
  try {
    const html = renderMathToString(opt.sample, {
      engine: opt.id,
      displayMode: false,
      throwOnError: false,
    });
    engineSampleCache.set(key, html);
    return html;
  } catch {
    return `<code>${escHtml(opt.sample)}</code>`;
  }
}

function renderPickerModal() {
  if (!modalEl) return;
  const optionsHtml = ONBOARDING_ENGINE_OPTIONS.map(opt => {
    const checked = opt.id === selectedEngine;
    const isBusyTex = opt.id === 'busytex';
    const mathPreview = renderSampleMathHtml(opt);
    const busytexFallbackHtml = isBusyTex ? `
      <div class="mg-engine-busytex-fallback is-visible" id="mg-engine-busytex-fallback">
        <label class="mg-engine-busytex-fallback-label" for="mg-engine-busytex-fallback-select">Προσωρινή απόδοση κατά το compile</label>
        <select id="mg-engine-busytex-fallback-select" class="settings-select" aria-label="Προσωρινή απόδοση κατά τη μεταγλώττιση BusyTeX">
          <option value="none"${selectedBusyTexFallback === 'none' ? ' selected' : ''}>Όχι</option>
          <option value="classic"${selectedBusyTexFallback === 'classic' ? ' selected' : ''}>Classic TeX</option>
          <option value="latex"${selectedBusyTexFallback === 'latex' ? ' selected' : ''}>MathJax</option>
          <option value="katex"${selectedBusyTexFallback === 'katex' ? ' selected' : ''}>KaTeX</option>
          <option value="cm"${selectedBusyTexFallback === 'cm' ? ' selected' : ''}>Computer Modern</option>
        </select>
        <span class="mg-engine-busytex-fallback-hint">Επιλέγει αν θα φαίνονται χαρακτήρες από άλλη μηχανή ως που να γίνει compile (και στο φόρουμ εφόσον είναι ενεργό).</span>
      </div>
    ` : '';
    return `
      <div class="mg-font-opt mg-engine-opt${checked ? ' is-selected' : ''}${isBusyTex ? ' mg-engine-opt--busytex' : ''}" data-engine-id="${opt.id}">
        <label class="mg-engine-opt-main">
          <input type="radio" name="mg-first-run-engine" value="${opt.id}" ${checked ? 'checked' : ''}>
          <div class="mg-engine-opt-head">
            <span class="mg-font-radio-dot" aria-hidden="true"></span>
            <span class="mg-engine-opt-title">${escHtml(opt.title)}</span>
            <span class="mg-engine-badge">${escHtml(opt.badge)}</span>
          </div>
          <div class="mg-engine-opt-desc">${escHtml(opt.desc)}</div>
          <div class="mg-engine-opt-preview">${mathPreview}</div>
        </label>
        ${busytexFallbackHtml}
      </div>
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

      <label class="mg-engine-forum-opt${selectedForumOverride ? ' is-selected' : ''}" for="mg-engine-forum-override">
        <input type="checkbox" id="mg-engine-forum-override" ${selectedForumOverride ? 'checked' : ''}>
        <span class="mg-engine-forum-check" aria-hidden="true"></span>
        <span class="mg-engine-forum-copy">
          <strong>Απόδοση και στο φόρουμ (mathematica.gr)</strong>
          <span>Χρήση της επιλεγμένης μηχανής για το κείμενο και τις εξισώσεις του φόρουμ. Αν απενεργοποιηθεί, το φόρουμ αποδίδεται κανονικά από τη σελίδα.</span>
        </span>
      </label>

      <div class="mg-font-actions${pendingBackCallback ? ' mg-font-actions--split' : ''}">
        <button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-engine-later">Παράλειψη</button>
        <div class="mg-tut-nav-btns">
          ${pendingBackCallback ? '<button type="button" class="mg-tut-btn mg-tut-btn-ghost" id="mg-engine-prev">Προηγούμενο</button>' : ''}
          <button type="button" class="mg-tut-btn mg-tut-btn-primary" id="mg-engine-next">Συνέχεια →</button>
        </div>
      </div>
    </div>
  `;

  const syncSelectedEngineUi = nextEng => {
    selectedEngine = normalizeEngine(nextEng);
    const targetInput = modalEl?.querySelector(`input[name="mg-first-run-engine"][value="${selectedEngine}"]`);
    if (targetInput) targetInput.checked = true;
    modalEl?.querySelectorAll('[data-engine-id]').forEach(el => {
      el.classList.toggle('is-selected', el.getAttribute('data-engine-id') === selectedEngine);
    });
    applyMathEngine(selectedEngine, false);
  };

  modalEl.querySelectorAll('input[name="mg-first-run-engine"]').forEach(input => {
    input.addEventListener('change', () => {
      syncSelectedEngineUi(input.value);
    });
  });

  const fbWrap = modalEl.querySelector('#mg-engine-busytex-fallback');
  fbWrap?.addEventListener('click', e => {
    e.stopPropagation();
    if (selectedEngine !== 'busytex') {
      syncSelectedEngineUi('busytex');
    }
  });

  const fbSel = modalEl.querySelector('#mg-engine-busytex-fallback-select');
  if (fbSel) {
    fbSel.addEventListener('change', () => {
      selectedBusyTexFallback = normalizeBusyTexFallbackEngine(fbSel.value);
      applyBusyTexFallbackEngine(selectedBusyTexFallback, false);
      if (selectedEngine !== 'busytex') {
        syncSelectedEngineUi('busytex');
      }
    });
  }

  const forumCb = modalEl.querySelector('#mg-engine-forum-override');
  if (forumCb) {
    forumCb.addEventListener('change', () => {
      selectedForumOverride = Boolean(forumCb.checked);
      forumCb.closest('.mg-engine-forum-opt')?.classList.toggle('is-selected', selectedForumOverride);
      applyForumOverrideEnabled(selectedForumOverride, false);
    });
  }

  $('#mg-engine-later')?.addEventListener('click', () => closeEnginePicker(false, true));
  $('#mg-engine-close-x')?.addEventListener('click', () => closeEnginePicker(false, true));
  $('#mg-engine-prev')?.addEventListener('click', () => goBackEnginePicker());
  $('#mg-engine-next')?.addEventListener('click', () => closeEnginePicker(true, false));

  const busytexOpt = ONBOARDING_ENGINE_OPTIONS.find(o => o.id === 'busytex');
  const busytexPreview = modalEl.querySelector('[data-engine-id="busytex"] .mg-engine-opt-preview');
  if (busytexOpt && busytexPreview && isBusyTexReady()) {
    compileBusyTex(busytexOpt.sample, { displayMode: false }).then(btRes => {
      if (pickerOpen && busytexPreview.isConnected && btRes?.ok && btRes.dataUrl) {
        busytexPreview.innerHTML = buildBusyTexHtmlMarkup(btRes, false, false, '');
      }
    }).catch(() => { });
  }
}

export function openEnginePicker(options = {}) {
  const { force = false, onComplete = null, onBack = null, onSkip = null } = options;
  if (!force && state.firstRun === false) return false;
  if (pickerOpen) return true;

  initialEngineOnOpen = hasSavedEngine
    ? normalizeEngine(state.mathEngine || ONBOARDING_DEFAULT_ENGINE)
    : ONBOARDING_DEFAULT_ENGINE;
  selectedEngine = initialEngineOnOpen;
  initialBusyTexFallbackOnOpen = normalizeBusyTexFallbackEngine(state.busytexFallbackEngine || DEFAULTS.busytexFallbackEngine);
  selectedBusyTexFallback = initialBusyTexFallbackOnOpen;
  initialForumOverrideOnOpen = state.forumOverrideEnabled !== false;
  selectedForumOverride = initialForumOverrideOnOpen;
  if (!hasSavedEngine) {
    applyBusyTexFallbackEngine(selectedBusyTexFallback, false);
    applyMathEngine(selectedEngine, false);
  }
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
  if (e.target?.tagName === 'SELECT') {
    return false;
  }
  if (e.key === 'Enter') {
    e.preventDefault?.();
    closeEnginePicker(true, false);
    return true;
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    e.preventDefault?.();
    const ids = ONBOARDING_ENGINE_OPTIONS.map(o => o.id);
    const curIdx = Math.max(0, ids.indexOf(selectedEngine));
    const dir = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
    selectedEngine = ids[(curIdx + dir + ids.length) % ids.length];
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

  const stored = await get([KEYS.mathEngine, KEYS.busytexFallbackEngine, KEYS.forumOverrideEnabled]);
  const saved = stored[KEYS.mathEngine] ?? mirrorGet(KEYS.mathEngine);
  if (saved !== undefined) {
    hasSavedEngine = true;
    selectedEngine = normalizeEngine(saved);
  } else {
    hasSavedEngine = false;
    selectedEngine = ONBOARDING_DEFAULT_ENGINE;
  }
  const savedFallback = stored[KEYS.busytexFallbackEngine] ?? mirrorGet(KEYS.busytexFallbackEngine);
  selectedBusyTexFallback = normalizeBusyTexFallbackEngine(savedFallback ?? DEFAULTS.busytexFallbackEngine);
  const savedForumOverride = stored[KEYS.forumOverrideEnabled] ?? mirrorGet(KEYS.forumOverrideEnabled, 'bool');
  selectedForumOverride = savedForumOverride === undefined ? DEFAULTS.forumOverrideEnabled : Boolean(savedForumOverride);
}
