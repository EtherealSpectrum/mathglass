import { $ } from '../../../core/dom.js';
import {
  getEngine,
  getBusyTexFallbackEngine,
  getMathJaxCss,
  ENGINE_BUSYTEX,
  BUSYTEX_FALLBACK_NONE,
} from '../../../core/math-engine.js';
import { PHPBB_EXPORT_CSS } from '../export-css.js';
import {
  BASE_PX,
  exportModalState,
  isImageFormat,
  isPngFormat,
  getFixedPdfPaperPx,
} from './state.js';

export function mountPreviewStyleTag() {
  let st = document.getElementById('mg-export-preview-style');
  if (!st) {
    st = document.createElement('style');
    st.id = 'mg-export-preview-style';
    document.head.appendChild(st);
  }
  const eng = getEngine();
  const styleEng = eng === ENGINE_BUSYTEX ? getBusyTexFallbackEngine() : eng;
  let extraCss = '';
  try {
    if (styleEng && styleEng !== BUSYTEX_FALLBACK_NONE) {
      extraCss = `\n${getMathJaxCss(styleEng)}`;
    }
  } catch { }
  st.textContent = `${PHPBB_EXPORT_CSS}${extraCss}`;
  return st;
}

export function removePreviewStyleTag() {
  document.getElementById('mg-export-preview-style')?.remove();
}

export function syncDimInputsFromState(updateValues = true) {
  if (!isImageFormat()) return;
  const wInput = $('#export-dim-w');
  const hInput = $('#export-dim-h');
  const target = exportModalState.modalOpts.customDims || exportModalState.modalOpts.autoDims;
  if (updateValues) {
    if (wInput && target.w > 0) wInput.value = String(Math.round(target.w));
    if (hInput && target.h > 0) hInput.value = String(Math.round(target.h));
  }
}

export function updateDimsReadout() {
  const dimsEl = $('#export-preview-dims');
  if (!dimsEl) return;
  const { currentPx, currentMode, currentFormat, modalOpts } = exportModalState;
  const exportScale = currentPx / BASE_PX;
  const pct = Math.round(exportScale * 100);
  const { w: natW, h: natH } = modalOpts.natLayout;

  const viewTag = modalOpts.previewViewMode === 'scale' ? ' · 1:1' : '';
  if (currentFormat === 'pdf') {
    const fixedPdf = getFixedPdfPaperPx();
    if (fixedPdf) {
      const pages = Math.max(1, Math.ceil((natH - 2) / Math.max(120, fixedPdf.pxH)));
      const label = modalOpts.pdfPaper.toUpperCase();
      dimsEl.textContent = `PDF ${label}: ${Math.round(fixedPdf.ptW)} × ${Math.round(fixedPdf.ptH)} pt · ${pages} σελ. · ${pct}%${viewTag}`;
    } else {
      const ptW = Math.max(120, Math.round((natW * 72) / 96));
      const ptH = Math.max(80, Math.round((natH * 72) / 96));
      dimsEl.textContent = `PDF: ${ptW} × ${ptH} pt · ${pct}%${viewTag}`;
    }
  } else if (currentFormat === 'tex') {
    const paperTag = (currentMode === 'notepad' || modalOpts.texOutputMode === 'document')
      ? modalOpts.texPaper.replace('paper', '').toUpperCase()
      : 'Έκφραση';
    dimsEl.textContent = `LaTeX (${paperTag}) · ${pct}% (${currentPx} px)${viewTag}`;
  } else if (currentFormat === 'html') {
    dimsEl.textContent = `HTML: ${natW} × ${natH} px · ${pct}%${viewTag}`;
  } else if (isPngFormat()) {
    const outDims = modalOpts.customDims || modalOpts.autoDims;
    dimsEl.textContent = `PNG (${modalOpts.resolutionScale}x): ${outDims.w} × ${outDims.h} px · ${pct}%${viewTag}`;
  } else {
    const outDims = modalOpts.customDims || modalOpts.autoDims;
    dimsEl.textContent = `SVG: ${outDims.w} × ${outDims.h} px · ${pct}%${viewTag}`;
  }
}

export function applyPreviewViewportZoom() {
  const slot = $('#export-print-canvas-slot');
  const sheet = $('#export-print-sheet');
  const stage = $('#export-print-stage');
  if (!slot || !sheet) return;

  const { currentMode, currentFormat, showTexCode, modalOpts } = exportModalState;

  sheet.style.transform = 'none';
  sheet.style.width = '';
  sheet.style.height = '';
  slot.style.width = 'auto';
  slot.style.height = 'auto';

  const natW = Math.max(40, Math.ceil(sheet.scrollWidth || sheet.offsetWidth || 100));
  const natH = Math.max(40, Math.ceil(sheet.scrollHeight || sheet.offsetHeight || 60));
  modalOpts.natLayout = { w: natW, h: natH };

  const outMult = isPngFormat() ? modalOpts.resolutionScale : 1;
  modalOpts.autoDims = {
    w: Math.max(32, Math.round(natW * outMult)),
    h: Math.max(32, Math.round(natH * outMult)),
  };
  syncDimInputsFromState(!modalOpts.customDims);

  const stageW = stage?.clientWidth || 0;
  const stageH = stage?.clientHeight || 0;
  const availW = stageW > 60 ? Math.max(180, stageW - 32) : 540;
  const availH = stageH > 60 ? Math.max(160, stageH - 32) : 420;

  let frameW = natW;
  let frameH = natH;
  if (isImageFormat() && modalOpts.customDims) {
    frameW = Math.max(32, modalOpts.customDims.w / outMult);
    frameH = Math.max(32, modalOpts.customDims.h / outMult);
  }

  let zoom = 1;
  const fixedPdf = getFixedPdfPaperPx();
  const isDocumentFlow = currentMode === 'notepad' || currentFormat === 'pdf' || currentFormat === 'tex' || currentFormat === 'html';

  if (modalOpts.previewViewMode === 'scale') {
    zoom = 1;
  } else if (currentFormat === 'tex' && showTexCode) {
    zoom = Math.min(1, availW / frameW);
  } else if (fixedPdf) {
    zoom = frameH <= fixedPdf.pxH + 4
      ? Math.min(1, availW / frameW, availH / frameH)
      : Math.min(1, availW / frameW);
  } else if (isDocumentFlow && !(isImageFormat() && modalOpts.customDims)) {
    // Κρατάμε σταθερό το πλάτος σελίδας προσαρμοσμένο στο viewport ώστε να μην μεγαλώνει η σελίδα όταν αλλάζουν τα px.
    zoom = Math.min(1, availW / frameW);
  } else {
    zoom = Math.min(1, availW / frameW, availH / frameH);
  }

  const displayW = Math.max(1, Math.round(frameW * zoom));
  const displayH = Math.max(1, Math.round(frameH * zoom));

  if (isImageFormat() && modalOpts.customDims) {
    const rawFit = Math.min(frameW / natW, frameH / natH);
    const innerFit = modalOpts.targetFitMode === 'center' ? Math.min(1, rawFit) : rawFit;
    const totalScale = zoom * innerFit;
    const dx = Math.max(0, (displayW - natW * totalScale) / 2);
    const dy = Math.max(0, (displayH - natH * totalScale) / 2);
    sheet.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${totalScale.toFixed(4)})`;
    slot.style.width = `${displayW}px`;
    slot.style.height = `${displayH}px`;
  } else {
    if (zoom < 0.998) {
      sheet.style.transform = `scale(${zoom.toFixed(4)})`;
    } else {
      sheet.style.transform = 'none';
    }
    slot.style.width = `${Math.max(1, Math.round(natW * zoom))}px`;
    slot.style.height = `${Math.max(1, Math.round(natH * zoom))}px`;
  }

  updateDimsReadout();
}
