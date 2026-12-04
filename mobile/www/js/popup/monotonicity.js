import { $, on } from '../core/dom.js';
import { render as renderMath, getEngine } from '../core/math-engine.js';
import { copyText } from './actions/clipboard.js';
import { state } from './settings.js';

export const INTERVAL_SIGN_CYCLE = ['+', '-', '0', '\\nexists', ''];
export const POINT_SIGN_CYCLE = ['0', '\\Big\\|', '\\nexists', '+', '-', ''];
export const INTERVAL_ARROW_CYCLE = ['\\nearrow', '\\searrow', '\\longrightarrow', '\\nexists', ''];
export const INTERVAL_CONCAVITY_CYCLE = ['\\cup', '\\cap', '\\nexists', ''];

const DISPLAY_LABELS = {
  '+': '+',
  '-': '−',
  '0': '0',
  '\\Big\\|': '‖',
  '\\nexists': '∄',
  '\\nearrow': '↗',
  '\\searrow': '↘',
  '\\longrightarrow': '→',
  '\\cup': '∪',
  '\\cap': '∩',
  '': '·',
};

const DISPLAY_TITLES = {
  '+': 'Θετικό (+)',
  '-': 'Αρνητικό (−)',
  '0': 'Μηδέν (0)',
  '\\Big\\|': 'Μη ορισμένο / Ασυνέχεια (‖)',
  '\\nexists': 'Δεν υπάρχει (∄)',
  '\\nearrow': 'Γνησίως αύξουσα (↗)',
  '\\searrow': 'Γνησίως φθίνουσα (↘)',
  '\\longrightarrow': 'Σταθερή (→)',
  '\\cup': 'Κυρτή / Στρέφει τα κοίλα άνω (∪)',
  '\\cap': 'Κοίλη / Στρέφει τα κοίλα κάτω (∩)',
  '': 'Κενό κελί',
};

export const MONOTONICITY_PRESETS = {
  'single-extremum': {
    label: '1 σημείο',
    fnName: 'f',
    varName: 'x',
    showFPrime: true,
    showFDoublePrime: false,
    showMonotonicity: true,
    showConcavity: false,
    verticalLines: false,
    points: ['-\\infty', 'x_1', '+\\infty'],
    fPrime: { points: ['', '0', ''], intervals: ['+', '-'] },
    fDoublePrime: { points: ['', '', ''], intervals: ['-', '-'] },
    fValues: { points: ['', '\\text{Τ.Μ.}', ''], intervals: ['\\nearrow', '\\searrow'] },
    concavity: { points: ['', '', ''], intervals: ['\\cap', '\\cap'] },
  },
  'two-extrema': {
    label: '2 σημεία',
    fnName: 'f',
    varName: 'x',
    showFPrime: true,
    showFDoublePrime: false,
    showMonotonicity: true,
    showConcavity: false,
    verticalLines: false,
    points: ['-\\infty', 'x_1', 'x_2', '+\\infty'],
    fPrime: { points: ['', '0', '0', ''], intervals: ['+', '-', '+'] },
    fDoublePrime: { points: ['', '', '', ''], intervals: ['-', '+', '+'] },
    fValues: {
      points: ['', '\\text{Τ.Μ.}', '\\text{Τ.Ε.}', ''],
      intervals: ['\\nearrow', '\\searrow', '\\nearrow'],
    },
    concavity: { points: ['', '\\text{Σ.Κ.}', '', ''], intervals: ['\\cap', '\\cup', '\\cup'] },
  },
  discontinuity: {
    label: 'Ασυνέχεια (‖)',
    fnName: 'f',
    varName: 'x',
    showFPrime: true,
    showFDoublePrime: false,
    showMonotonicity: true,
    showConcavity: false,
    verticalLines: false,
    points: ['-\\infty', 'x_0', '+\\infty'],
    fPrime: { points: ['', '\\Big\\|', ''], intervals: ['+', '-'] },
    fDoublePrime: { points: ['', '\\Big\\|', ''], intervals: ['+', '+'] },
    fValues: { points: ['', '\\Big\\|', ''], intervals: ['\\nearrow', '\\searrow'] },
    concavity: { points: ['', '\\Big\\|', ''], intervals: ['\\cup', '\\cup'] },
  },
  concavity: {
    label: "Κυρτότητα (f'')",
    fnName: 'f',
    varName: 'x',
    showFPrime: false,
    showFDoublePrime: true,
    showMonotonicity: false,
    showConcavity: true,
    verticalLines: false,
    points: ['-\\infty', 'x_1', '+\\infty'],
    fPrime: { points: ['', '0', ''], intervals: ['+', '-'] },
    fDoublePrime: { points: ['', '0', ''], intervals: ['-', '+'] },
    fValues: { points: ['', '\\text{Τ.Μ.}', ''], intervals: ['\\nearrow', '\\searrow'] },
    concavity: { points: ['', '\\text{Σ.Κ.}', ''], intervals: ['\\cap', '\\cup'] },
  },
  full: {
    label: "Πλήρης (f', f'')",
    fnName: 'f',
    varName: 'x',
    showFPrime: true,
    showFDoublePrime: true,
    showMonotonicity: true,
    showConcavity: true,
    verticalLines: false,
    points: ['-\\infty', 'x_1', 'x_2', '+\\infty'],
    fPrime: { points: ['', '0', '-', ''], intervals: ['+', '-', '-'] },
    fDoublePrime: { points: ['', '-', '0', ''], intervals: ['-', '-', '+'] },
    fValues: {
      points: ['', '\\text{Τ.Μ.}', '\\text{Σ.Κ.}', ''],
      intervals: ['\\nearrow', '\\searrow', '\\searrow'],
    },
    concavity: {
      points: ['', '', '\\text{Σ.Κ.}', ''],
      intervals: ['\\cap', '\\cap', '\\cup'],
    },
  },
};

export function createPresetState(presetId = 'single-extremum') {
  const src = MONOTONICITY_PRESETS[presetId] || MONOTONICITY_PRESETS['single-extremum'];
  return {
    fnName: src.fnName,
    varName: src.varName,
    showFPrime: src.showFPrime,
    showFDoublePrime: src.showFDoublePrime,
    showMonotonicity: src.showMonotonicity,
    showConcavity: src.showConcavity,
    verticalLines: src.verticalLines,
    points: [...src.points],
    fPrime: { points: [...src.fPrime.points], intervals: [...src.fPrime.intervals] },
    fDoublePrime: { points: [...src.fDoublePrime.points], intervals: [...src.fDoublePrime.intervals] },
    fValues: { points: [...src.fValues.points], intervals: [...src.fValues.intervals] },
    concavity: { points: [...src.concavity.points], intervals: [...src.concavity.intervals] },
  };
}

function normalizeRowArrays(row, pointCount, fallbackPoint = '', fallbackInterval = '') {
  const intervalCount = Math.max(1, pointCount - 1);
  const pts = Array.from({ length: pointCount }, (_, i) =>
    typeof row?.points?.[i] === 'string' ? row.points[i] : fallbackPoint);
  const ints = Array.from({ length: intervalCount }, (_, i) =>
    typeof row?.intervals?.[i] === 'string' ? row.intervals[i] : fallbackInterval);
  return { points: pts, intervals: ints };
}

export function normalizeConfig(cfg) {
  const base = createPresetState('single-extremum');
  const rawPoints = Array.isArray(cfg?.points) && cfg.points.length >= 2 ? cfg.points.slice(0, 8) : base.points;
  const pointCount = rawPoints.length;
  return {
    fnName: (typeof cfg?.fnName === 'string' && cfg.fnName.trim()) ? cfg.fnName.trim() : 'f',
    varName: (typeof cfg?.varName === 'string' && cfg.varName.trim()) ? cfg.varName.trim() : 'x',
    showFPrime: cfg?.showFPrime !== false,
    showFDoublePrime: Boolean(cfg?.showFDoublePrime),
    showMonotonicity: cfg?.showMonotonicity !== false,
    showConcavity: Boolean(cfg?.showConcavity),
    verticalLines: Boolean(cfg?.verticalLines),
    points: rawPoints.map(p => (typeof p === 'string' ? p : '')),
    fPrime: normalizeRowArrays(cfg?.fPrime, pointCount),
    fDoublePrime: normalizeRowArrays(cfg?.fDoublePrime, pointCount),
    fValues: normalizeRowArrays(cfg?.fValues, pointCount),
    concavity: normalizeRowArrays(cfg?.concavity, pointCount),
  };
}

export function addCriticalPoint(cfg) {
  const next = normalizeConfig(cfg);
  if (next.points.length >= 8) return next;
  const insertIdx = next.points.length - 1; // right before upper bound
  const v = next.varName || 'x';
  const interiorCount = Math.max(0, next.points.length - 2);
  const newPointLabel = `${v}_${interiorCount + 1}`;

  next.points.splice(insertIdx, 0, newPointLabel);

  const prevPrimeInt = next.fPrime.intervals[insertIdx - 1] || '+';
  const nextPrimeInt = prevPrimeInt === '+' ? '-' : '+';
  next.fPrime.points.splice(insertIdx, 0, '0');
  next.fPrime.intervals.splice(insertIdx, 0, nextPrimeInt);

  const prevDoubleInt = next.fDoublePrime.intervals[insertIdx - 1] || '-';
  const nextDoubleInt = prevDoubleInt === '-' ? '+' : '-';
  next.fDoublePrime.points.splice(insertIdx, 0, '');
  next.fDoublePrime.intervals.splice(insertIdx, 0, nextDoubleInt);

  const nextArrow = nextPrimeInt === '+' ? '\\nearrow' : '\\searrow';
  const nextExtremum = nextPrimeInt === '+' ? '\\text{Τ.Ε.}' : '\\text{Τ.Μ.}';
  next.fValues.points.splice(insertIdx, 0, nextExtremum);
  next.fValues.intervals.splice(insertIdx, 0, nextArrow);

  const nextConc = nextDoubleInt === '+' ? '\\cup' : '\\cap';
  next.concavity.points.splice(insertIdx, 0, '');
  next.concavity.intervals.splice(insertIdx, 0, nextConc);

  return next;
}

export function removeCriticalPoint(cfg) {
  const next = normalizeConfig(cfg);
  if (next.points.length <= 2) return next;
  const removeIdx = next.points.length - 2; // last interior point
  next.points.splice(removeIdx, 1);
  next.fPrime.points.splice(removeIdx, 1);
  next.fPrime.intervals.splice(removeIdx, 1);
  next.fDoublePrime.points.splice(removeIdx, 1);
  next.fDoublePrime.intervals.splice(removeIdx, 1);
  next.fValues.points.splice(removeIdx, 1);
  next.fValues.intervals.splice(removeIdx, 1);
  next.concavity.points.splice(removeIdx, 1);
  next.concavity.intervals.splice(removeIdx, 1);
  return next;
}

function buildInterleavedCells(row, pointCount) {
  const cells = [];
  for (let i = 0; i < pointCount; i++) {
    cells.push((row.points[i] || '').trim());
    if (i < pointCount - 1) {
      cells.push((row.intervals[i] || '').trim());
    }
  }
  return cells;
}

/**
 * Generates clean, dual-engine (MathJax & KaTeX) LaTeX `\begin{array}...\end{array}`
 * markup for a monotonicity / concavity table.
 * @param {object} rawCfg
 * @returns {string}
 */
export function buildMonotonicityLatex(rawCfg) {
  const cfg = normalizeConfig(rawCfg);
  const pCount = cfg.points.length;
  const dataCols = 2 * pCount - 1;
  const colSpec = cfg.verticalLines
    ? `c|${Array(dataCols).fill('c').join('|')}`
    : `c|${'c'.repeat(dataCols)}`;

  const fn = cfg.fnName;
  const v = cfg.varName;

  const rows = [];
  const xCells = [];
  for (let i = 0; i < pCount; i++) {
    xCells.push((cfg.points[i] || '').trim());
    if (i < pCount - 1) xCells.push('');
  }
  rows.push(`${v} & ${xCells.join(' & ')}`);

  if (cfg.showFPrime) {
    rows.push(`${fn}'(${v}) & ${buildInterleavedCells(cfg.fPrime, pCount).join(' & ')}`);
  }
  if (cfg.showFDoublePrime) {
    rows.push(`${fn}''(${v}) & ${buildInterleavedCells(cfg.fDoublePrime, pCount).join(' & ')}`);
  }
  if (cfg.showMonotonicity) {
    rows.push(`${fn}(${v}) & ${buildInterleavedCells(cfg.fValues, pCount).join(' & ')}`);
  }
  if (cfg.showConcavity) {
    const concLabel = cfg.showMonotonicity ? '\\text{Κυρτ.}' : `${fn}(${v})`;
    rows.push(`${concLabel} & ${buildInterleavedCells(cfg.concavity, pCount).join(' & ')}`);
  }

  return `\\begin{array}{${colSpec}}\n  ${rows.join(' \\\\\n  \\hline\n  ')}\n\\end{array}`;
}

export function cycleValue(list, current, delta = 1) {
  const idx = list.indexOf(current);
  if (idx === -1) return list[0];
  return list[(idx + delta + list.length) % list.length];
}

let currentState = createPresetState('single-extremum');
let activeFocusTarget = null; // { kind: 'x' | 'fValues' | 'concavity', index: number }
let lastPreviewEngine = null;

const modal = () => $('#monotonicity-modal');

function getDisplayLabel(val) {
  return Object.prototype.hasOwnProperty.call(DISPLAY_LABELS, val) ? DISPLAY_LABELS[val] : (val || '·');
}

function getDisplayTitle(val) {
  return Object.prototype.hasOwnProperty.call(DISPLAY_TITLES, val) ? DISPLAY_TITLES[val] : val;
}

function renderLivePreview() {
  const previewEl = $('#mono-preview-render');
  if (!previewEl) return;
  const latex = buildMonotonicityLatex(currentState);
  lastPreviewEngine = getEngine();
  try {
    renderMath(latex, previewEl, { throwOnError: false, displayMode: true });
  } catch {
    previewEl.textContent = latex;
  }
}

function syncToolbarState() {
  const fnInput = $('#mono-fn-name');
  const varInput = $('#mono-var-name');
  if (fnInput && document.activeElement !== fnInput && fnInput.value !== currentState.fnName) {
    fnInput.value = currentState.fnName;
  }
  if (varInput && document.activeElement !== varInput && varInput.value !== currentState.varName) {
    varInput.value = currentState.varName;
  }

  const checkMap = [
    ['#mono-show-fprime', currentState.showFPrime],
    ['#mono-show-fdouble', currentState.showFDoublePrime],
    ['#mono-show-mono', currentState.showMonotonicity],
    ['#mono-show-conc', currentState.showConcavity],
    ['#mono-vertical-lines', currentState.verticalLines],
  ];
  for (const [sel, val] of checkMap) {
    const el = $(sel);
    if (el) el.checked = Boolean(val);
  }

  const interiorCount = Math.max(0, currentState.points.length - 2);
  const countBadge = $('#mono-points-count');
  if (countBadge) countBadge.textContent = String(interiorCount);

  const removeBtn = $('#mono-remove-point');
  const addBtn = $('#mono-add-point');
  if (removeBtn) removeBtn.disabled = currentState.points.length <= 2;
  if (addBtn) addBtn.disabled = currentState.points.length >= 8;
}

function makeCycleButton({ value, cycleList, ariaLabel, isPoint = false, onChange }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mono-cycle-btn' + (isPoint ? ' is-point' : ' is-interval') + (value ? '' : ' is-empty');
  btn.textContent = getDisplayLabel(value);
  btn.title = `${getDisplayTitle(value)} — Κλικ για αλλαγή`;
  btn.setAttribute('aria-label', `${ariaLabel}: ${getDisplayTitle(value)}`);

  const step = delta => {
    const nextVal = cycleValue(cycleList, value, delta);
    onChange(nextVal);
  };
  btn.addEventListener('click', () => step(1));
  btn.addEventListener('contextmenu', e => {
    e.preventDefault();
    step(-1);
  });
  return btn;
}

function makePointInput({ value, kind, index, placeholder = '' }) {
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'mono-cell-input';
  inp.value = value || '';
  inp.placeholder = placeholder;
  inp.dataset.monoKind = kind;
  inp.dataset.monoIndex = String(index);
  inp.setAttribute('autocomplete', 'off');
  inp.setAttribute('spellcheck', 'false');

  inp.addEventListener('focus', () => {
    activeFocusTarget = { kind, index };
  });
  inp.addEventListener('input', () => {
    if (kind === 'x') currentState.points[index] = inp.value;
    else if (kind === 'fValues') currentState.fValues.points[index] = inp.value;
    else if (kind === 'concavity') currentState.concavity.points[index] = inp.value;
    renderLivePreview();
  });
  return inp;
}

function renderGrid() {
  const table = $('#mono-grid-table');
  if (!table) return;
  syncToolbarState();

  const pCount = currentState.points.length;
  const fn = currentState.fnName || 'f';
  const v = currentState.varName || 'x';

  const tbody = document.createElement('tbody');

  // Row 1: Variable values (x)
  const trX = document.createElement('tr');
  trX.className = 'mono-row-x';
  const thX = document.createElement('th');
  thX.scope = 'row';
  thX.className = 'mono-row-label';
  thX.textContent = v;
  trX.appendChild(thX);

  for (let i = 0; i < pCount; i++) {
    const tdPt = document.createElement('td');
    tdPt.className = 'mono-cell mono-cell-point';
    tdPt.appendChild(makePointInput({
      value: currentState.points[i],
      kind: 'x',
      index: i,
      placeholder: i === 0 ? '-\\infty' : (i === pCount - 1 ? '+\\infty' : `${v}_${i}`),
    }));
    trX.appendChild(tdPt);

    if (i < pCount - 1) {
      const tdInt = document.createElement('td');
      tdInt.className = 'mono-cell mono-cell-interval mono-x-spacer';
      tdInt.textContent = '⋯';
      tdInt.setAttribute('aria-hidden', 'true');
      trX.appendChild(tdInt);
    }
  }
  tbody.appendChild(trX);

  // Helper for derivative rows (f' and f'')
  const appendCycleRow = (rowKey, labelText, rowData) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.className = 'mono-row-label';
    th.textContent = labelText;
    tr.appendChild(th);

    for (let i = 0; i < pCount; i++) {
      const tdPt = document.createElement('td');
      tdPt.className = 'mono-cell mono-cell-point';
      tdPt.appendChild(makeCycleButton({
        value: rowData.points[i] || '',
        cycleList: POINT_SIGN_CYCLE,
        isPoint: true,
        ariaLabel: `${labelText} στο ${currentState.points[i] || `σημείο ${i + 1}`}`,
        onChange: nextVal => {
          rowData.points[i] = nextVal;
          renderGrid();
          renderLivePreview();
        },
      }));
      tr.appendChild(tdPt);

      if (i < pCount - 1) {
        const tdInt = document.createElement('td');
        tdInt.className = 'mono-cell mono-cell-interval';
        tdInt.appendChild(makeCycleButton({
          value: rowData.intervals[i] || '',
          cycleList: INTERVAL_SIGN_CYCLE,
          isPoint: false,
          ariaLabel: `${labelText} στο διάστημα ${i + 1}`,
          onChange: nextVal => {
            rowData.intervals[i] = nextVal;
            renderGrid();
            renderLivePreview();
          },
        }));
        tr.appendChild(tdInt);
      }
    }
    tr.dataset.rowKey = rowKey;
    tbody.appendChild(tr);
  };

  if (currentState.showFPrime) {
    appendCycleRow('fprime', `${fn}'(${v})`, currentState.fPrime);
  }
  if (currentState.showFDoublePrime) {
    appendCycleRow('fdouble', `${fn}''(${v})`, currentState.fDoublePrime);
  }

  // Helper for function / concavity rows (interval cycle + editable point text)
  const appendMixedRow = (rowKey, kind, labelText, rowData, intervalCycle) => {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.className = 'mono-row-label';
    th.textContent = labelText;
    tr.appendChild(th);

    for (let i = 0; i < pCount; i++) {
      const tdPt = document.createElement('td');
      tdPt.className = 'mono-cell mono-cell-point';
      tdPt.appendChild(makePointInput({
        value: rowData.points[i],
        kind,
        index: i,
        placeholder: i === 0 || i === pCount - 1 ? '' : 'Τ.Μ./Τ.Ε.',
      }));
      tr.appendChild(tdPt);

      if (i < pCount - 1) {
        const tdInt = document.createElement('td');
        tdInt.className = 'mono-cell mono-cell-interval';
        tdInt.appendChild(makeCycleButton({
          value: rowData.intervals[i] || '',
          cycleList: intervalCycle,
          isPoint: false,
          ariaLabel: `${labelText} στο διάστημα ${i + 1}`,
          onChange: nextVal => {
            rowData.intervals[i] = nextVal;
            renderGrid();
            renderLivePreview();
          },
        }));
        tr.appendChild(tdInt);
      }
    }
    tr.dataset.rowKey = rowKey;
    tbody.appendChild(tr);
  };

  if (currentState.showMonotonicity) {
    appendMixedRow('mono', 'fValues', `${fn}(${v})`, currentState.fValues, INTERVAL_ARROW_CYCLE);
  }
  if (currentState.showConcavity) {
    const concLabel = currentState.showMonotonicity ? 'Κυρτ.' : `${fn}(${v})`;
    appendMixedRow('conc', 'concavity', concLabel, currentState.concavity, INTERVAL_CONCAVITY_CYCLE);
  }

  table.replaceChildren(tbody);

  // If no focus target yet, default to first interior fValues point (or first x point)
  if (!activeFocusTarget || activeFocusTarget.index >= pCount) {
    const midIdx = pCount > 2 ? 1 : 0;
    if (currentState.showMonotonicity) activeFocusTarget = { kind: 'fValues', index: midIdx };
    else if (currentState.showConcavity) activeFocusTarget = { kind: 'concavity', index: midIdx };
    else activeFocusTarget = { kind: 'x', index: midIdx };
  }
}

function applyChipValue(chipAction) {
  const pCount = currentState.points.length;
  let target = activeFocusTarget;
  if (!target || target.index < 0 || target.index >= pCount) {
    const midIdx = pCount > 2 ? 1 : 0;
    target = currentState.showMonotonicity
      ? { kind: 'fValues', index: midIdx }
      : (currentState.showConcavity ? { kind: 'concavity', index: midIdx } : { kind: 'x', index: midIdx });
  }

  let val = '';
  if (chipAction === 'fx') {
    const fn = currentState.fnName || 'f';
    const xAt = (currentState.points[target.index] || 'x_0').trim() || 'x_0';
    val = `${fn}(${xAt})`;
  } else {
    val = chipAction;
  }

  if (target.kind === 'x') currentState.points[target.index] = val;
  else if (target.kind === 'fValues') currentState.fValues.points[target.index] = val;
  else if (target.kind === 'concavity') currentState.concavity.points[target.index] = val;

  const inputEl = $(`#mono-grid-table input[data-mono-kind="${target.kind}"][data-mono-index="${target.index}"]`);
  if (inputEl) {
    inputEl.value = val;
    try { inputEl.focus({ preventScroll: true }); } catch { }
  }
  renderLivePreview();
}

export function refreshPreviewIfOpen() {
  const m = modal();
  if (!m?.classList.contains('active')) return;
  if (lastPreviewEngine !== getEngine()) {
    renderLivePreview();
  }
}

export function open(presetId = null) {
  if (presetId && MONOTONICITY_PRESETS[presetId]) {
    currentState = createPresetState(presetId);
    activeFocusTarget = null;
  }
  renderGrid();
  renderLivePreview();
  modal()?.classList.add('active');
}

export function init(ac) {
  const sig = ac.signal;
  window.__openMonotonicityBuilder = open;
  window.__refreshMonotonicityPreview = refreshPreviewIfOpen;

  const close = () => modal()?.classList.remove('active');
  on($('#close-monotonicity'), 'click', close, false, sig);
  on($('#cancel-monotonicity'), 'click', close, false, sig);
  on(modal(), 'click', e => {
    if (e.target === modal()) close();
  }, false, sig);

  // Preset buttons
  document.querySelectorAll('.mono-preset-btn[data-preset]').forEach(btn => {
    on(btn, 'click', () => {
      const id = btn.getAttribute('data-preset');
      currentState = createPresetState(id);
      activeFocusTarget = null;
      document.querySelectorAll('.mono-preset-btn').forEach(b => b.classList.toggle('is-active', b === btn));
      renderGrid();
      renderLivePreview();
    }, false, sig);
  });

  // Function & variable inputs
  on($('#mono-fn-name'), 'input', e => {
    currentState.fnName = e.target.value.trim() || 'f';
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-fn-name'), 'blur', e => {
    if (!e.target.value.trim()) e.target.value = currentState.fnName;
  }, false, sig);
  on($('#mono-var-name'), 'input', e => {
    currentState.varName = e.target.value.trim() || 'x';
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-var-name'), 'blur', e => {
    if (!e.target.value.trim()) e.target.value = currentState.varName;
  }, false, sig);

  // Row toggles
  const ensureAnyRowVisible = fallbackKey => {
    if (!currentState.showFPrime && !currentState.showFDoublePrime && !currentState.showMonotonicity && !currentState.showConcavity) {
      currentState[fallbackKey] = true;
    }
  };

  on($('#mono-show-fprime'), 'change', e => {
    currentState.showFPrime = e.target.checked;
    ensureAnyRowVisible('showFPrime');
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-show-fdouble'), 'change', e => {
    currentState.showFDoublePrime = e.target.checked;
    ensureAnyRowVisible('showFDoublePrime');
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-show-mono'), 'change', e => {
    currentState.showMonotonicity = e.target.checked;
    ensureAnyRowVisible('showMonotonicity');
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-show-conc'), 'change', e => {
    currentState.showConcavity = e.target.checked;
    ensureAnyRowVisible('showConcavity');
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-vertical-lines'), 'change', e => {
    currentState.verticalLines = e.target.checked;
    renderLivePreview();
  }, false, sig);

  // Point count steppers
  on($('#mono-add-point'), 'click', () => {
    currentState = addCriticalPoint(currentState);
    renderGrid();
    renderLivePreview();
  }, false, sig);
  on($('#mono-remove-point'), 'click', () => {
    currentState = removeCriticalPoint(currentState);
    renderGrid();
    renderLivePreview();
  }, false, sig);

  // Quick symbol chips for focused point cell
  document.querySelectorAll('.mono-chip-btn[data-chip]').forEach(btn => {
    on(btn, 'mousedown', e => e.preventDefault(), false, sig);
    on(btn, 'click', () => {
      applyChipValue(btn.getAttribute('data-chip'));
    }, false, sig);
  });

  // Copy raw LaTeX
  const copyBtn = $('#copy-monotonicity');
  if (copyBtn) {
    on(copyBtn, 'click', () => {
      const latex = buildMonotonicityLatex(currentState);
      copyText(latex, copyBtn);
    }, false, sig);
  }

  // Insert into active editor
  on($('#apply-monotonicity'), 'click', () => {
    const latex = buildMonotonicityLatex(currentState);
    const res = window.__insertSnippet?.(latex, '');
    const targetEl = res?.target || state.ta;
    if (res && typeof res.start === 'number' && targetEl) {
      const pos = res.start + (res.wrappedDollar ? 1 : 0) + latex.length;
      try { targetEl.setSelectionRange(pos, pos); } catch { }
    }
    if (targetEl?.id === 'notepad-input') window.__refreshNotepadCaret?.(true);
    else window.__refreshLatexCaret?.(true);
    close();
    window.__focusActiveEditor?.();
  }, false, sig);
}
