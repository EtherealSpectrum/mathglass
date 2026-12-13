import { $ } from '../../../core/dom.js';
import { applyExportScale } from '../../settings/visuals.js';
import { getActiveExportScale } from '../export-canvas.js';
import {
  BASE_PX,
  SCALED_EXPORT_FORMATS,
  FORMAT_LABELS,
  exportModalState,
  createDefaultModalOpts,
  clampPx,
  collectExportOptions,
} from './state.js';
import { removePreviewStyleTag } from './viewport.js';
import {
  syncViewButtons,
  syncControlsVisibilityAndValues,
  syncExportFontModalUi,
  bindExportFontModalControls,
} from './controls-sync.js';

export { SCALED_EXPORT_FORMATS };

export function closeExportFontModal() {
  exportModalState.renderSeq++;
  clearTimeout(exportModalState.busyTexDebounceTimer);
  exportModalState.busyTexDebounceTimer = null;
  exportModalState.lastModalBusyTexEditor = null;
  const modal = $('#export-font-modal');
  if (modal) modal.classList.remove('active');
  const sheet = $('#export-print-sheet');
  if (sheet) sheet.innerHTML = '';
  removePreviewStyleTag();
  exportModalState.pendingConfirm = null;
}

function confirmExportFontModal() {
  const numInput = $('#export-font-number');
  const rawPx = numInput ? Number(numInput.value) : exportModalState.currentPx;
  const finalPx = clampPx(Number.isFinite(rawPx) && numInput?.value !== '' ? rawPx : exportModalState.currentPx);
  const cb = exportModalState.pendingConfirm;
  const payload = collectExportOptions(finalPx);

  applyExportScale(finalPx / BASE_PX, true);
  closeExportFontModal();
  if (typeof cb === 'function') cb(payload);
}

export function initExportFontModal(sig) {
  if (exportModalState.initialized) return;
  const modal = $('#export-font-modal');
  if (!modal) return;
  exportModalState.initialized = true;
  bindExportFontModalControls(modal, sig, {
    onClose: closeExportFontModal,
    onConfirm: confirmExportFontModal,
  });
}

export function openExportFontModal({ mode, format, label, onConfirm }) {
  const modal = $('#export-font-modal');
  if (!modal) {
    if (typeof onConfirm === 'function') onConfirm({});
    return;
  }

  exportModalState.currentMode = mode || (document.body.classList.contains('notepad-open') ? 'notepad' : 'editor');
  exportModalState.currentFormat = format || 'png';
  exportModalState.showTexCode = false;
  exportModalState.lastModalBusyTexEditor = null;
  exportModalState.modalOpts = createDefaultModalOpts(exportModalState.currentMode, exportModalState.currentFormat);

  const fmtLabelEl = $('#export-font-format-label');
  const displayLabel = label || FORMAT_LABELS[exportModalState.currentFormat] || String(exportModalState.currentFormat || '');
  if (fmtLabelEl) {
    fmtLabelEl.textContent = `Μορφή: ${displayLabel}`;
  }

  exportModalState.pendingConfirm = onConfirm;
  const initialPx = clampPx(getActiveExportScale() * BASE_PX);
  syncViewButtons();
  syncControlsVisibilityAndValues();
  modal.classList.add('active');
  syncExportFontModalUi(initialPx, true);
}
