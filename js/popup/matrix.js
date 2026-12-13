import { $, on } from '../core/dom.js';
import { render as renderMath, getEngine } from '../core/math-engine.js';
import { state } from './settings/index.js';

let savedCols = 3;
let previewsRenderedEngine = null;
const modal = () => $('#matrix-modal');

function colsVisibility(type) {
  const c = $('#matrix-cols'); if (!c) return;
  const aligned = type === 'aligned';
  if (aligned) { const v = parseInt(c.value, 10); if (v > 0) savedCols = v; c.value = 2; }
  else if (c.disabled) c.value = savedCols;
  c.disabled = aligned;
  c.parentElement.style.opacity = aligned ? '0.35' : '';
  c.parentElement.style.pointerEvents = aligned ? 'none' : '';
}

function ensureMatrixPreviewsRendered(force = false) {
  const eng = getEngine();
  if (!force && previewsRenderedEngine === eng) return;
  previewsRenderedEngine = eng;
  document.querySelectorAll('.matrix-preview[data-latex]').forEach(el => {
    try { renderMath(el.getAttribute('data-latex'), el, { throwOnError: false, displayMode: false, symbolAtlas: true }); } catch { }
  });
}

export function open(type) {
  ensureMatrixPreviewsRendered();
  const r = document.querySelector(`input[name="matrix-type"][value="${type}"]`);
  if (r) r.checked = true;
  $('#matrix-rows').value = 3;
  $('#matrix-cols').value = type === 'cases' ? 2 : 3;
  colsVisibility(type);
  modal().classList.add('active');
}

export function init(ac) {
  const sig = ac.signal;
  window.__openMatrixBuilder = open;
  window.__refreshMatrixPreviews = () => {
    previewsRenderedEngine = null;
    if (modal()?.classList?.contains('active')) ensureMatrixPreviewsRendered(true);
  };
  const close = () => modal().classList.remove('active');
  on($('#close-matrix'), 'click', close, false, sig);
  on($('#cancel-matrix'), 'click', close, false, sig);
  on($('#open-monotonicity-from-matrix'), 'click', () => {
    close();
    window.__openMonotonicityBuilder?.();
  }, false, sig);
  document.querySelectorAll('input[name="matrix-type"]').forEach(r =>
    on(r, 'change', () => colsVisibility(r.value), false, sig));
  on($('#apply-matrix'), 'click', () => {
    const type = document.querySelector('input[name="matrix-type"]:checked')?.value || 'matrix';
    const rows = Math.max(1, Math.min(10, parseInt($('#matrix-rows').value, 10) || 3));
    const cols = Math.max(1, Math.min(10, parseInt($('#matrix-cols').value, 10) || 3));
    let latex;
    if (type === 'aligned') {
      latex = '\\begin{aligned}\n' + Array.from({ length: rows }, (_, r) => '&= ' + (r < rows - 1 ? '\\\\\n' : '\n')).join('') + '\\end{aligned}';
    } else {
      latex = `\\begin{${type}}\n` + Array.from({ length: rows }, () => Array.from({ length: cols }, () => '').join(' & ') + ' \\\\\n').join('') + `\\end{${type}}`;
    }
    const res = window.__insertSnippet(latex, '');
    const firstPos = res.start + (res.wrappedDollar ? 1 : 0) + latex.indexOf('\n') + 1;
    const targetEl = res.target || state.ta;
    targetEl?.setSelectionRange(firstPos, firstPos);
    if (targetEl?.id === 'notepad-input') window.__refreshNotepadCaret?.(true);
    else window.__refreshLatexCaret?.(true);
    close();
  }, false, sig);
}
