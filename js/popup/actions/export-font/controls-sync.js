import { $, on } from '../../../core/dom.js';
import {
  MIN_PX,
  MAX_PX,
  exportModalState,
  clampPx,
  clampInt,
  isImageFormat,
  isPngFormat,
} from './state.js';
import {
  syncDimInputsFromState,
  updateDimsReadout,
  applyPreviewViewportZoom,
} from './viewport.js';
import { renderExportPreview } from './preview-sheet.js';

export function syncViewButtons() {
  const texBtn = $('#export-tex-code-btn');
  if (texBtn) {
    const isTex = exportModalState.currentFormat === 'tex';
    texBtn.hidden = !isTex;
    texBtn.classList.toggle('active', isTex && exportModalState.showTexCode);
    texBtn.setAttribute('aria-pressed', String(isTex && exportModalState.showTexCode));
  }
}

function syncSegmentedActive(selector, attr, val) {
  const modal = $('#export-font-modal');
  if (!modal) return;
  modal.querySelectorAll(selector).forEach(btn => {
    const match = btn.getAttribute(attr) === String(val);
    btn.classList.toggle('active', match);
    btn.setAttribute('aria-pressed', String(match));
  });
}

export function syncControlsVisibilityAndValues() {
  const { currentMode, currentFormat, modalOpts } = exportModalState;
  const isImg = isImageFormat();
  const isPng = isPngFormat();
  const isPdf = currentFormat === 'pdf';
  const isTex = currentFormat === 'tex';
  const isHtml = currentFormat === 'html';
  const isEditor = currentMode === 'editor';
  const isNotepad = currentMode === 'notepad';

  const showPageWidth = (isNotepad && (isImg || isHtml || (isPdf && modalOpts.pdfPaper === 'auto'))) || (isEditor && isHtml);
  const showTexDoc = isTex && (isNotepad || modalOpts.texOutputMode === 'document');
  const showPageSec = showPageWidth || isPdf || isTex;

  const dimsSec = $('#export-opt-dims-sec');
  if (dimsSec) dimsSec.hidden = !isImg;
  const resRow = $('#export-opt-res-row');
  if (resRow) resRow.hidden = !isPng;
  const dimFitRow = $('#export-dim-fit-row');
  if (dimFitRow) dimFitRow.hidden = !(isImg && Boolean(modalOpts.customDims));

  const pageSec = $('#export-opt-page-sec');
  if (pageSec) pageSec.hidden = !showPageSec;
  const pageWidthRow = $('#export-page-width-row');
  if (pageWidthRow) pageWidthRow.hidden = !showPageWidth;
  const pdfRow = $('#export-pdf-paper-row');
  if (pdfRow) pdfRow.hidden = !isPdf;
  const pdfOrientRow = $('#export-pdf-orient-row');
  if (pdfOrientRow) pdfOrientRow.hidden = !(isPdf && modalOpts.pdfPaper !== 'auto');

  const texModeRow = $('#export-tex-mode-row');
  if (texModeRow) texModeRow.hidden = !(isTex && isEditor);
  const texDelimRow = $('#export-tex-delim-row');
  if (texDelimRow) texDelimRow.hidden = !(isTex && isEditor && modalOpts.texOutputMode === 'snippet');
  const texDocRow = $('#export-tex-doc-row');
  if (texDocRow) texDocRow.hidden = !showTexDoc;

  const styleSec = $('#export-opt-style-sec');
  if (styleSec) styleSec.hidden = isTex;
  const padRow = $('#export-pad-row');
  if (padRow) padRow.hidden = isTex;
  const padUnit = $('#export-pad-unit');
  if (padUnit) padUnit.textContent = isPdf ? 'pt' : 'px';

  const bgRow = $('#export-bg-row');
  if (bgRow) bgRow.hidden = !isImg;
  const bgColorEl = $('#export-bg-color');
  if (bgColorEl) bgColorEl.hidden = !(isImg && modalOpts.bgMode === 'custom');

  const htmlRow = $('#export-html-row');
  if (htmlRow) htmlRow.hidden = !isHtml;
  const alignRow = $('#export-align-row');
  if (alignRow) alignRow.hidden = !(isEditor && !isTex);

  const pwInput = $('#export-page-width');
  if (pwInput && Number(pwInput.value) !== modalOpts.pageWidthPx) {
    pwInput.value = String(modalOpts.pageWidthPx);
  }
  const padSlider = $('#export-pad-slider');
  const padInput = $('#export-pad-input');
  if (padSlider && Number(padSlider.value) !== modalOpts.paddingPx) {
    padSlider.value = String(Math.min(80, modalOpts.paddingPx));
  }
  if (padInput && Number(padInput.value) !== modalOpts.paddingPx) {
    padInput.value = String(modalOpts.paddingPx);
  }
  if (bgColorEl && bgColorEl.value !== modalOpts.bgColor) {
    bgColorEl.value = modalOpts.bgColor;
  }

  const pdfPaperEl = $('#export-pdf-paper');
  if (pdfPaperEl) pdfPaperEl.value = modalOpts.pdfPaper;
  const texDelimEl = $('#export-tex-delim');
  if (texDelimEl) texDelimEl.value = modalOpts.texDelimiter;
  const texClassEl = $('#export-tex-class');
  if (texClassEl) texClassEl.value = modalOpts.texClass;
  const texPaperEl = $('#export-tex-paper');
  if (texPaperEl) texPaperEl.value = modalOpts.texPaper;
  const texMarginsEl = $('#export-tex-margins');
  if (texMarginsEl) texMarginsEl.value = modalOpts.texMargins;
  const texLangEl = $('#export-tex-lang');
  if (texLangEl) texLangEl.value = modalOpts.texLang;

  const htmlTitleEl = $('#export-html-title');
  if (htmlTitleEl && htmlTitleEl.value !== modalOpts.htmlTitle) {
    htmlTitleEl.value = modalOpts.htmlTitle;
  }

  const lockBtn = $('#export-dim-lock');
  if (lockBtn) {
    lockBtn.classList.toggle('active', modalOpts.aspectLocked);
    lockBtn.setAttribute('aria-pressed', String(modalOpts.aspectLocked));
    lockBtn.textContent = modalOpts.aspectLocked ? '🔒' : '🔓';
  }

  syncSegmentedActive('[data-preview-view]', 'data-preview-view', modalOpts.previewViewMode);
  syncSegmentedActive('[data-export-fit]', 'data-export-fit', modalOpts.targetFitMode);
  syncSegmentedActive('[data-export-res]', 'data-export-res', modalOpts.resolutionScale);
  syncSegmentedActive('[data-pdf-orient]', 'data-pdf-orient', modalOpts.pdfOrient);
  syncSegmentedActive('[data-tex-out]', 'data-tex-out', modalOpts.texOutputMode);
  syncSegmentedActive('[data-export-bg]', 'data-export-bg', modalOpts.bgMode);
  syncSegmentedActive('[data-html-theme]', 'data-html-theme', modalOpts.htmlTheme);
  syncSegmentedActive('[data-export-align]', 'data-export-align', modalOpts.alignLeft ? 'left' : 'center');
}

export function syncExportFontModalUi(px, updateNumberInput = true) {
  const clamped = clampPx(px);
  exportModalState.currentPx = clamped;

  const modal = $('#export-font-modal');
  if (!modal) return;

  modal.querySelectorAll('.mg-export-size-preset[data-export-px]').forEach(btn => {
    const isSelected = Number(btn.getAttribute('data-export-px')) === clamped;
    btn.classList.toggle('active', isSelected);
    btn.setAttribute('aria-pressed', String(isSelected));
  });

  const slider = $('#export-font-slider');
  if (slider && Number(slider.value) !== clamped) {
    slider.value = String(clamped);
  }

  const numInput = $('#export-font-number');
  if (numInput && updateNumberInput && Number(numInput.value) !== clamped) {
    numInput.value = String(clamped);
  }

  renderExportPreview();
}

function handleDimEdit(axis, rawVal) {
  const val = clampInt(rawVal, 32, 8000, 0);
  if (!val) return;
  const { modalOpts } = exportModalState;
  const curW = modalOpts.customDims?.w || modalOpts.autoDims.w || val;
  const curH = modalOpts.customDims?.h || modalOpts.autoDims.h || val;
  const baseRatio = (modalOpts.autoDims.w > 0 && modalOpts.autoDims.h > 0)
    ? (modalOpts.autoDims.h / modalOpts.autoDims.w)
    : (curW > 0 ? curH / curW : 1);

  if (axis === 'w') {
    const nextH = modalOpts.aspectLocked
      ? clampInt(Math.round(val * baseRatio), 32, 8000, curH)
      : curH;
    modalOpts.customDims = { w: val, h: nextH };
    const hInput = $('#export-dim-h');
    if (hInput) hInput.value = String(nextH);
  } else {
    const nextW = modalOpts.aspectLocked
      ? clampInt(Math.round(val / Math.max(0.05, baseRatio)), 32, 8000, curW)
      : curW;
    modalOpts.customDims = { w: nextW, h: val };
    const wInput = $('#export-dim-w');
    if (wInput) wInput.value = String(nextW);
  }
  syncControlsVisibilityAndValues();
  applyPreviewViewportZoom();
}

export function bindExportFontModalControls(modal, sig, { onClose, onConfirm }) {
  on($('#close-export-font'), 'click', onClose, false, sig);
  on($('#cancel-export-font'), 'click', onClose, false, sig);
  on($('#confirm-export-font'), 'click', onConfirm, false, sig);

  on(modal, 'click', e => {
    if (e.target === modal) onClose();
  }, false, sig);

  modal.querySelectorAll('.mg-export-size-preset[data-export-px]').forEach(btn => {
    on(btn, 'click', () => {
      const px = Number(btn.getAttribute('data-export-px'));
      syncExportFontModalUi(px, true);
    }, false, sig);
  });

  const slider = $('#export-font-slider');
  if (slider) {
    on(slider, 'input', () => {
      syncExportFontModalUi(slider.value, true);
    }, false, sig);
  }

  const numInput = $('#export-font-number');
  if (numInput) {
    on(numInput, 'input', () => {
      const val = numInput.value.trim();
      if (!val) return;
      const parsed = Number(val);
      if (Number.isFinite(parsed) && parsed >= MIN_PX && parsed <= MAX_PX) {
        syncExportFontModalUi(parsed, false);
      }
    }, false, sig);
    on(numInput, 'change', () => {
      syncExportFontModalUi(numInput.value, true);
    }, false, sig);
    on(numInput, 'keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    }, false, sig);
  }

  const dimW = $('#export-dim-w');
  const dimH = $('#export-dim-h');
  if (dimW) {
    on(dimW, 'input', () => handleDimEdit('w', dimW.value), false, sig);
    on(dimW, 'change', () => {
      handleDimEdit('w', dimW.value);
      syncDimInputsFromState(true);
    }, false, sig);
  }
  if (dimH) {
    on(dimH, 'input', () => handleDimEdit('h', dimH.value), false, sig);
    on(dimH, 'change', () => {
      handleDimEdit('h', dimH.value);
      syncDimInputsFromState(true);
    }, false, sig);
  }
  on($('#export-dim-lock'), 'click', () => {
    exportModalState.modalOpts.aspectLocked = !exportModalState.modalOpts.aspectLocked;
    syncControlsVisibilityAndValues();
  }, false, sig);
  on($('#export-dim-reset'), 'click', () => {
    exportModalState.modalOpts.customDims = null;
    syncControlsVisibilityAndValues();
    syncDimInputsFromState(true);
    applyPreviewViewportZoom();
  }, false, sig);

  modal.querySelectorAll('[data-preview-view]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.previewViewMode = btn.getAttribute('data-preview-view') === 'scale' ? 'scale' : 'fit';
      syncControlsVisibilityAndValues();
      applyPreviewViewportZoom();
    }, false, sig);
  });

  modal.querySelectorAll('[data-export-fit]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.targetFitMode = btn.getAttribute('data-export-fit') === 'center' ? 'center' : 'contain';
      syncControlsVisibilityAndValues();
      applyPreviewViewportZoom();
    }, false, sig);
  });

  modal.querySelectorAll('[data-export-res]').forEach(btn => {
    on(btn, 'click', () => {
      const { modalOpts } = exportModalState;
      const nextRes = clampInt(btn.getAttribute('data-export-res'), 1, 4, 3);
      if (nextRes === modalOpts.resolutionScale) return;
      if (modalOpts.customDims) {
        const ratio = nextRes / Math.max(1, modalOpts.resolutionScale);
        modalOpts.customDims = {
          w: clampInt(Math.round(modalOpts.customDims.w * ratio), 32, 8000, modalOpts.customDims.w),
          h: clampInt(Math.round(modalOpts.customDims.h * ratio), 32, 8000, modalOpts.customDims.h),
        };
      }
      modalOpts.resolutionScale = nextRes;
      syncControlsVisibilityAndValues();
      syncDimInputsFromState(true);
      applyPreviewViewportZoom();
    }, false, sig);
  });

  const pwInput = $('#export-page-width');
  if (pwInput) {
    const applyPageW = () => {
      exportModalState.modalOpts.pageWidthPx = clampInt(pwInput.value, 360, 1600, 720);
      renderExportPreview();
    };
    on(pwInput, 'input', () => {
      const v = Number(pwInput.value);
      if (Number.isFinite(v) && v >= 360 && v <= 1600) {
        exportModalState.modalOpts.pageWidthPx = Math.round(v);
        renderExportPreview();
      }
    }, false, sig);
    on(pwInput, 'change', () => {
      applyPageW();
      pwInput.value = String(exportModalState.modalOpts.pageWidthPx);
    }, false, sig);
  }

  on($('#export-pdf-paper'), 'change', e => {
    exportModalState.modalOpts.pdfPaper = e.target.value || 'auto';
    syncControlsVisibilityAndValues();
    renderExportPreview();
  }, false, sig);
  modal.querySelectorAll('[data-pdf-orient]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.pdfOrient = btn.getAttribute('data-pdf-orient') === 'landscape' ? 'landscape' : 'portrait';
      syncControlsVisibilityAndValues();
      renderExportPreview();
    }, false, sig);
  });

  modal.querySelectorAll('[data-tex-out]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.texOutputMode = btn.getAttribute('data-tex-out') === 'document' ? 'document' : 'snippet';
      syncControlsVisibilityAndValues();
      renderExportPreview();
    }, false, sig);
  });
  on($('#export-tex-delim'), 'change', e => {
    exportModalState.modalOpts.texDelimiter = e.target.value || 'bare';
    renderExportPreview();
  }, false, sig);
  on($('#export-tex-class'), 'change', e => {
    exportModalState.modalOpts.texClass = e.target.value || 'article';
    renderExportPreview();
  }, false, sig);
  on($('#export-tex-paper'), 'change', e => {
    exportModalState.modalOpts.texPaper = e.target.value || 'a4paper';
    renderExportPreview();
  }, false, sig);
  on($('#export-tex-margins'), 'change', e => {
    exportModalState.modalOpts.texMargins = e.target.value || 'default';
    renderExportPreview();
  }, false, sig);
  on($('#export-tex-lang'), 'change', e => {
    exportModalState.modalOpts.texLang = e.target.value || 'el-en';
    renderExportPreview();
  }, false, sig);

  const padSlider = $('#export-pad-slider');
  const padInput = $('#export-pad-input');
  const applyPadding = val => {
    exportModalState.modalOpts.paddingPx = clampInt(val, 0, 96, 24);
    if (padSlider) padSlider.value = String(Math.min(80, exportModalState.modalOpts.paddingPx));
    if (padInput) padInput.value = String(exportModalState.modalOpts.paddingPx);
    renderExportPreview();
  };
  if (padSlider) {
    on(padSlider, 'input', () => applyPadding(padSlider.value), false, sig);
  }
  if (padInput) {
    on(padInput, 'input', () => {
      const v = Number(padInput.value);
      if (Number.isFinite(v) && v >= 0 && v <= 96) {
        exportModalState.modalOpts.paddingPx = Math.round(v);
        if (padSlider) padSlider.value = String(Math.min(80, exportModalState.modalOpts.paddingPx));
        renderExportPreview();
      }
    }, false, sig);
    on(padInput, 'change', () => applyPadding(padInput.value), false, sig);
  }

  modal.querySelectorAll('[data-export-bg]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.bgMode = btn.getAttribute('data-export-bg') || 'white';
      syncControlsVisibilityAndValues();
      renderExportPreview();
    }, false, sig);
  });
  on($('#export-bg-color'), 'input', e => {
    exportModalState.modalOpts.bgColor = e.target.value || '#ffffff';
    exportModalState.modalOpts.bgMode = 'custom';
    syncControlsVisibilityAndValues();
    renderExportPreview();
  }, false, sig);

  modal.querySelectorAll('[data-html-theme]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.htmlTheme = btn.getAttribute('data-html-theme') || 'light';
      syncControlsVisibilityAndValues();
      renderExportPreview();
    }, false, sig);
  });
  on($('#export-html-title'), 'input', e => {
    exportModalState.modalOpts.htmlTitle = e.target.value;
    updateDimsReadout();
  }, false, sig);

  modal.querySelectorAll('[data-export-align]').forEach(btn => {
    on(btn, 'click', () => {
      exportModalState.modalOpts.alignLeft = btn.getAttribute('data-export-align') === 'left';
      syncControlsVisibilityAndValues();
      renderExportPreview();
    }, false, sig);
  });

  on($('#export-tex-code-btn'), 'click', () => {
    exportModalState.showTexCode = !exportModalState.showTexCode;
    syncViewButtons();
    renderExportPreview();
  }, false, sig);

  const stage = $('#export-print-stage');
  if (stage && typeof ResizeObserver === 'function') {
    exportModalState.stageResizeObserver = new ResizeObserver(() => {
      if (modal.classList.contains('active')) {
        applyPreviewViewportZoom();
      }
    });
    exportModalState.stageResizeObserver.observe(stage);
    sig?.addEventListener('abort', () => exportModalState.stageResizeObserver?.disconnect(), { once: true });
  }
  on(window, 'resize', () => {
    if (modal.classList.contains('active')) applyPreviewViewportZoom();
  }, false, sig);
}
