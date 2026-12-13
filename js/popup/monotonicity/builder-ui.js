import { $, on } from '../../core/dom.js';
import { render as renderMath, getEngine, ENGINE_BUSYTEX } from '../../core/math-engine.js';
import { compileBusyTex, buildBusyTexHtmlMarkup } from '../../core/busytex/index.js';
import { copyText } from '../actions/clipboard.js';
import { state } from '../settings/index.js';
import {
  INTERVAL_SIGN_CYCLE,
  POINT_SIGN_CYCLE,
  INTERVAL_ARROW_CYCLE,
  INTERVAL_CONCAVITY_CYCLE,
  MONOTONICITY_PRESETS,
  createPresetState,
  addCriticalPoint,
  removeCriticalPoint,
  buildMonotonicityLatex,
  cycleValue,
  getDisplayLabel,
  getDisplayTitle,
} from './model.js';

let currentState = createPresetState('single-extremum');
let activeFocusTarget = null;
let lastPreviewEngine = null;
let monoBusytexSeq = 0;

const modal = () => $('#monotonicity-modal');

function renderLivePreview() {
  const previewEl = $('#mono-preview-render');
  if (!previewEl) return;
  const latex = buildMonotonicityLatex(currentState);
  const engine = getEngine();
  lastPreviewEngine = engine;
  const seq = ++monoBusytexSeq;
  try {
    renderMath(latex, previewEl, { throwOnError: false, displayMode: true });
  } catch {
    previewEl.textContent = latex;
  }

  if (engine === ENGINE_BUSYTEX) {
    compileBusyTex(latex, { displayMode: true }).then(btRes => {
      if (seq !== monoBusytexSeq || getEngine() !== ENGINE_BUSYTEX) return;
      if (!previewEl.isConnected || !modal()?.classList.contains('active')) return;
      if (btRes?.ok && btRes.dataUrl) {
        previewEl.innerHTML = buildBusyTexHtmlMarkup(btRes, true, false, '');
      }
    }).catch(() => { });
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

  document.querySelectorAll('.mono-chip-btn[data-chip]').forEach(btn => {
    on(btn, 'mousedown', e => e.preventDefault(), false, sig);
    on(btn, 'click', () => {
      applyChipValue(btn.getAttribute('data-chip'));
    }, false, sig);
  });

  const copyBtn = $('#copy-monotonicity');
  if (copyBtn) {
    on(copyBtn, 'click', () => {
      const latex = buildMonotonicityLatex(currentState);
      copyText(latex, copyBtn);
    }, false, sig);
  }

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
