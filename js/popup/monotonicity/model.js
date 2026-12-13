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
  const insertIdx = next.points.length - 1;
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
  const removeIdx = next.points.length - 2;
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

export function getDisplayLabel(val) {
  return Object.prototype.hasOwnProperty.call(DISPLAY_LABELS, val) ? DISPLAY_LABELS[val] : (val || '·');
}

export function getDisplayTitle(val) {
  return Object.prototype.hasOwnProperty.call(DISPLAY_TITLES, val) ? DISPLAY_TITLES[val] : val;
}
