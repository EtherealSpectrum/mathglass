import { KEYS, DEFAULTS } from '../../core/constants.js';
import { clamp } from '../../core/dom.js';
import { set, mirrorGet } from '../../core/storage.js';
import { computeAutoScale } from '../../core/scale.js';

export const DONATE_URL = 'https://ko-fi.com/nikitask';

export const SCALE_PROP = {
  toolbar: 'toolbarScale',
  preview: 'previewScale',
  editor: 'editorScale',
  notepad: 'notepadScale',
  notepadPreview: 'notepadPreviewScale',
  headerBtn: 'headerBtnScale',
};

export const SCALE_KEY = {
  toolbar: { scale: KEYS.toolbarScale, auto: KEYS.toolbarScaleAuto },
  preview: { scale: KEYS.previewZoom, auto: KEYS.previewZoomAuto },
  editor: { scale: KEYS.editorScale, auto: KEYS.editorScaleAuto },
  notepad: { scale: KEYS.notepadScale, auto: KEYS.notepadScaleAuto },
  notepadPreview: { scale: KEYS.notepadPreviewScale, auto: KEYS.notepadPreviewScaleAuto },
  headerBtn: { scale: KEYS.headerBtnScale, auto: KEYS.headerBtnScaleAuto },
};

export const persist = (key, value) => set(key, value);

export const state = {
  ta: null,
  previewWrap: null,
  preview: null,
  alignLeft: false,
  previewEditEnabled: false,
  intuitiveNavEnabled: false,
  previewNavActive: false,
  previewClickCursorLock: false,
  notepadLayout: 'bottom',
  previewLayout: DEFAULTS.previewLayout,
  sansFont: DEFAULTS.sansFont,
  monoFont: DEFAULTS.monoFont,
  windowPreset: DEFAULTS.windowPreset,
  autoBracesEnabled: DEFAULTS.autoBraces,
  previewFollowEnabled: DEFAULTS.previewFollow,
  previewCaretEnabled: DEFAULTS.previewCaret,
  slotHintsEnabled: DEFAULTS.slotHints,
  updaterEnabled: DEFAULTS.updaterEnabled,
  firstRun: DEFAULTS.firstRun,
  toolbarScale: 1, toolbarScaleAuto: true,
  previewScale: 1.25, previewScaleAuto: true,
  editorScale: 1, editorScaleAuto: true,
  notepadScale: 1, notepadScaleAuto: true,
  notepadPreviewScale: 1.25, notepadPreviewScaleAuto: true,
  headerBtnScale: 1, headerBtnScaleAuto: true,
  recent: [],
  equationHistory: [],
  favoriteEquations: [],
  dataset: DEFAULTS.dataset,
  mathEngine: DEFAULTS.mathEngine,
  busytexFallbackEngine: DEFAULTS.busytexFallbackEngine,
  forumOverrideEnabled: DEFAULTS.forumOverrideEnabled,
  exportScale: DEFAULTS.exportScale,
  transparencyLevel: DEFAULTS.transparency,
  blurLevel: DEFAULTS.blurLevel,
  manualTheme: DEFAULTS.theme,
  themeLocked: false,
  transparencyDragActive: false,
  userScrolled: false,
  notepadUserScrolled: false,
  mobileKbdEnabled: DEFAULTS.mobileKbdEnabled,
  mobileKbdHeight: DEFAULTS.mobileKbdHeight,
  mobileKbdKeyScale: DEFAULTS.mobileKbdKeyScale,
  mobileKbdLayer: DEFAULTS.mobileKbdLayer,
  mobileKbdHaptic: DEFAULTS.mobileKbdHaptic,
  aiFeatureEnabled: DEFAULTS.aiFeatureEnabled,
  ocrFeatureEnabled: DEFAULTS.ocrFeatureEnabled,
};

/**
 * Opens the Ko-fi donation page cleanly using Desktop shell, browser extension tabs, or fallback link.
 * @returns {void}
 */
export function openDonatePage() {
  if (window.mathglassDesktop?.openExternal) {
    window.mathglassDesktop.openExternal(DONATE_URL);
    return;
  }
  const tabsApi = (typeof browser !== 'undefined' && browser.tabs?.create)
    ? browser.tabs
    : (typeof chrome !== 'undefined' && chrome.tabs?.create ? chrome.tabs : null);
  if (tabsApi) {
    try { tabsApi.create({ url: DONATE_URL }); return; } catch { }
  }
  const link = document.createElement('a');
  link.href = DONATE_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}

/**
 * Resolves initial scale values from stored settings or responsive viewport auto-calculation.
 * @param {Record<string, unknown>} r
 * @param {(kind: string, val: number, auto: boolean) => void} assign
 * @returns {void}
 */
export function loadScalesFromSnapshot(r, assign) {
  const LIMITS_MAP = {
    toolbar: [0.7, 2.4], preview: [0.5, 4.0], editor: [0.7, 3.0],
    notepad: [0.7, 3.0], notepadPreview: [0.5, 4.0], headerBtn: [0.8, 2.2],
  };
  const resolved = {};
  for (const kind of Object.keys(SCALE_PROP)) {
    const autoKey = SCALE_KEY[kind].auto;
    const valKey = SCALE_KEY[kind].scale;
    const auto = r[autoKey] ?? mirrorGet(autoKey, 'bool');
    const val = r[valKey] ?? mirrorGet(valKey, 'num');
    const [min, max] = LIMITS_MAP[kind];
    if (auto === true || (auto === undefined && typeof val !== 'number')) {
      resolved[kind] = { val: computeAutoScale(kind), auto: true };
    } else {
      resolved[kind] = { val: clamp(typeof val === 'number' ? val : computeAutoScale(kind), min, max), auto: false };
    }
  }
  const unifiedText = !resolved.editor.auto
    ? resolved.editor
    : (!resolved.notepad.auto ? resolved.notepad : resolved.editor);
  const unifiedPrev = !resolved.preview.auto
    ? resolved.preview
    : (!resolved.notepadPreview.auto ? resolved.notepadPreview : resolved.preview);
  resolved.editor = unifiedText;
  resolved.notepad = { ...unifiedText };
  resolved.preview = unifiedPrev;
  resolved.notepadPreview = { ...unifiedPrev };

  for (const kind of Object.keys(SCALE_PROP)) {
    assign(kind, resolved[kind].val, resolved[kind].auto);
  }
}
