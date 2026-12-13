import { $ } from '../../../core/dom.js';
import { state } from '../../settings/index.js';
import { isDarkHexColor } from '../export-canvas.js';

export const BASE_PX = 16;
export const MIN_PX = 10;
export const MAX_PX = 48;

export const PDF_PAPER_PTS = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  a5: [419.53, 595.28],
};

export const TEX_PAPER_WIDTHS = {
  a4paper: 595,
  letterpaper: 612,
  a5paper: 420,
};

export const TEX_MARGIN_PADS = {
  default: 44,
  '1.5cm': 24,
  '2.5cm': 44,
  '3.5cm': 64,
};

export const SCALED_EXPORT_FORMATS = new Set([
  'png',
  'png-transparent',
  'pdf',
  'svg',
  'tex',
  'html',
]);

export const FORMAT_LABELS = {
  png: 'Εικόνα PNG (.png)',
  'png-transparent': 'PNG (Διαφανές φόντο)',
  pdf: 'Έγγραφο PDF (.pdf)',
  svg: 'Διανυσματικό SVG (.svg)',
  tex: 'Πηγαίο LaTeX (.tex)',
  html: 'Ιστοσελίδα HTML (.html)',
};

export const HTML_THEMES = {
  light: { bg: '#ffffff', ink: '#111827', soft: '#475569', line: '#cbd5e1' },
  sepia: { bg: '#faf6ee', ink: '#292524', soft: '#57534e', line: '#d6cfc2' },
  dark: { bg: '#0f172a', ink: '#f8fafc', soft: '#94a3b8', line: '#334155' },
};

export function createDefaultModalOpts(mode, format) {
  const isTransparentFmt = format === 'png-transparent';
  const defaultPad = format === 'svg' ? 12 : (format === 'pdf' ? 24 : (format === 'html' ? 24 : (mode === 'notepad' ? 28 : 24)));
  return {
    previewViewMode: 'fit', // 'fit' | 'scale'
    pageWidthPx: format === 'html' ? 780 : 720,
    paddingPx: defaultPad,
    resolutionScale: 3,
    aspectLocked: true,
    customDims: null, // { w, h } | null
    targetFitMode: 'contain', // 'contain' | 'center'
    autoDims: { w: 0, h: 0 },
    natLayout: { w: 100, h: 60 },
    bgMode: isTransparentFmt ? 'transparent' : 'white',
    bgColor: '#ffffff',
    alignLeft: Boolean(state.alignLeft),
    pdfPaper: 'auto',
    pdfOrient: 'portrait',
    texOutputMode: 'snippet',
    texDelimiter: 'bare',
    texClass: 'article',
    texPaper: 'a4paper',
    texMargins: 'default',
    texLang: 'el-en',
    htmlTheme: 'light',
    htmlTitle: mode === 'editor' ? 'MathGlass — Εξίσωση LaTeX' : 'MathGlass — Σημειωματάριο phpBB',
  };
}

export const exportModalState = {
  initialized: false,
  currentPx: BASE_PX,
  currentMode: 'editor',
  currentFormat: 'png',
  showTexCode: false,
  lastModalBusyTexEditor: null, // { tex: string, res: object, scale: number }
  pendingConfirm: null,
  renderSeq: 0,
  busyTexDebounceTimer: null,
  stageResizeObserver: null,
  modalOpts: createDefaultModalOpts('editor', 'png'),
};

export function clampPx(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return BASE_PX;
  return Math.max(MIN_PX, Math.min(MAX_PX, n));
}

export function clampInt(val, min, max, fallback) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function isImageFormat(fmt = exportModalState.currentFormat) {
  return fmt === 'png' || fmt === 'png-transparent' || fmt === 'svg';
}

export function isPngFormat(fmt = exportModalState.currentFormat) {
  return fmt === 'png' || fmt === 'png-transparent';
}

export function getSourceText(mode) {
  if (mode === 'notepad') return $('#notepad-input')?.value || '';
  return state.ta?.value || '';
}

export function getFixedPdfPaperPx() {
  const { currentFormat, modalOpts } = exportModalState;
  if (currentFormat !== 'pdf' || modalOpts.pdfPaper === 'auto') return null;
  const pts = PDF_PAPER_PTS[modalOpts.pdfPaper];
  if (!pts) return null;
  const [ptW, ptH] = modalOpts.pdfOrient === 'landscape' ? [pts[1], pts[0]] : [pts[0], pts[1]];
  const pxPerPt = 96 / 72;
  return {
    ptW,
    ptH,
    pxW: Math.round(ptW * pxPerPt),
    pxH: Math.round(ptH * pxPerPt),
    marginPx: Math.round(modalOpts.paddingPx * pxPerPt),
  };
}

export function getPreviewPaletteAndBg() {
  const { currentFormat, modalOpts } = exportModalState;
  if (currentFormat === 'html') {
    const p = HTML_THEMES[modalOpts.htmlTheme] || HTML_THEMES.light;
    return {
      isTransparent: false,
      bgCss: p.bg,
      darkBg: modalOpts.htmlTheme === 'dark',
      ink: p.ink,
      soft: p.soft,
      line: p.line,
    };
  }
  if (isImageFormat()) {
    const isTrans = modalOpts.bgMode === 'transparent';
    const bgCss = isTrans ? 'transparent' : (modalOpts.bgMode === 'custom' ? modalOpts.bgColor : '#ffffff');
    const darkBg = Boolean(!isTrans && bgCss !== '#ffffff' && isDarkHexColor(bgCss));
    return {
      isTransparent: isTrans,
      bgCss,
      darkBg,
      ink: darkBg ? '#f8fafc' : '#111827',
      soft: darkBg ? '#cbd5e1' : '#475569',
      line: darkBg ? '#334155' : '#cbd5e1',
    };
  }
  return {
    isTransparent: false,
    bgCss: '#ffffff',
    darkBg: false,
    ink: '#111827',
    soft: '#475569',
    line: '#cbd5e1',
  };
}

export function collectExportOptions(finalPx) {
  const { modalOpts } = exportModalState;
  const dims = isImageFormat() ? modalOpts.customDims : null;
  return {
    fontPx: finalPx,
    pageWidthPx: modalOpts.pageWidthPx,
    paddingPx: modalOpts.paddingPx,
    marginPt: modalOpts.paddingPx,
    resolutionScale: modalOpts.resolutionScale,
    targetWidth: dims ? dims.w : null,
    targetHeight: dims ? dims.h : null,
    targetFitMode: modalOpts.targetFitMode,
    bgMode: modalOpts.bgMode === 'transparent' ? 'transparent' : 'white',
    bgColor: modalOpts.bgMode === 'transparent'
      ? 'transparent'
      : (modalOpts.bgMode === 'custom' ? modalOpts.bgColor : '#ffffff'),
    alignLeft: modalOpts.alignLeft,
    pdfPaper: modalOpts.pdfPaper,
    pdfOrient: modalOpts.pdfOrient,
    texOutputMode: modalOpts.texOutputMode,
    texDelimiter: modalOpts.texDelimiter,
    texClass: modalOpts.texClass,
    texPaper: modalOpts.texPaper,
    texMargins: modalOpts.texMargins,
    texLang: modalOpts.texLang,
    htmlTheme: modalOpts.htmlTheme,
    htmlTitle: modalOpts.htmlTitle,
  };
}
