export const KEYS = {
  theme:                   'latex_theme',
  transparency:            'latex_transparency_level',
  blurEnabled:             'latex_blur_enabled',
  texWrap:                 'latex_tex_toggle',
  textstyle:               'latex_inline_toggle',
  displaystyle:            'latex_displaystyle_toggle',
  toolbarScale:            'latex_toolbar_scale',
  toolbarScaleAuto:        'latex_toolbar_scale_auto',
  previewZoom:             'latex_preview_zoom',
  previewZoomAuto:         'latex_preview_zoom_auto',
  editorScale:             'latex_editor_font_scale',
  editorScaleAuto:         'latex_editor_font_auto',
  alignLeft:               'latex_preview_align_left',
  previewHeight:           'latex_preview_height',
  toolbarHidden:           'latex_toolbar_hidden',
  notepadToolbarHidden:    'latex_notepad_toolbar_hidden',
  previewHidden:           'latex_preview_hidden',
  actionsHidden:           'latex_actions_hidden',
  settingsCollapsed:       'latex_settings_collapsed',
  dataset:                 'latex_toolbar_dataset',
  recent:                  'latex_recent_symbols',
  geometry:                'latex_panel_geometry',
  draft:                   'latex_editor_text',
  notepadText:             'latex_notepad_text',
  notepadHeight:           'latex_notepad_preview_height',
  notepadWidth:            'latex_notepad_preview_width',
  notepadBottomHeight:     'latex_notepad_bottom_height',
  notepadLayout:           'latex_notepad_layout',
  notepadScale:            'latex_notepad_font_scale',
  notepadScaleAuto:        'latex_notepad_font_auto',
  notepadPreviewScale:     'latex_notepad_preview_scale',
  notepadPreviewScaleAuto: 'latex_notepad_preview_auto',
  notepadToolbarScale:     'latex_notepad_toolbar_scale',
  notepadToolbarScaleAuto: 'latex_notepad_toolbar_scale_auto',
  headerBtnScale:          'latex_header_btn_scale',
  headerBtnScaleAuto:      'latex_header_btn_scale_auto',
  notepadAutoDollar:       'latex_notepad_auto_dollar',
  syntaxHighlight:         'latex_syntax_highlight',
  previewEdit:             'latex_preview_edit_enabled',
  previewClickLock:        'latex_preview_click_cursor_lock',
  autoBraces:              'latex_auto_braces_enabled',
  previewFollow:           'latex_preview_follow_enabled',
  previewCaret:            'latex_preview_caret_enabled',
  slotHints:               'latex_slot_hints_enabled',
  sansFont:                'latex_sans_font',
  monoFont:                'latex_mono_font',
  windowPreset:            'latex_window_preset',
  equationHistory:         'latex_equation_history',
  favoriteEquations:       'latex_favorite_equations',
  updaterEnabled:          'latex_updater_enabled',
  updaterLastCheck:        'latex_updater_last_check',
  updaterSkippedVersion:   'latex_updater_skipped',
  firstRun:                'latex_first_run',
  previewLayout:           'latex_preview_layout',
};

export const MSG = {
  PANEL_SCROLL:       'latex-panel-scroll',
  PANEL_NATURAL_SIZE: 'latex-panel-natural-size',
  PANEL_WILL_CLOSE:   'latex-panel-will-close',
  PANEL_SAVE_DRAFT:   'latex-panel-save-draft',
  PANEL_ACTION:       'latex-panel-action',
  PANEL_POPUP_STATE:  'latex-panel-popup-state',
  INSERT_INTO_PAGE:   'latex-insert-into-page',
  INJECT_TRACKER:     'latex-inject-tracker',
};

export const LIMITS = {
  toolbar:        { min: 0.7,  max: 2.4, step: 0.1 },
  preview:        { min: 0.5,  max: 3.5, step: 0.1 },
  editor:         { min: 0.7,  max: 3.0, step: 0.1 },
  notepad:        { min: 0.75, max: 3.0, step: 0.1 },
  notepadPreview: { min: 0.65, max: 3.2, step: 0.1 },
  headerBtn:      { min: 0.8,  max: 2.2, step: 0.1 },
  recentMax: 12,
  equationHistoryMax: 15,
  previewMaxRatio: 0.65,
};

export const FONT_PRESETS = {
  sans: {
    default: '"Segoe UI", "Noto Sans", system-ui, -apple-system, Helvetica, Arial, sans-serif',
    segoe:   '"Segoe UI", system-ui, sans-serif',
    arial:   'Arial, "Helvetica Neue", Helvetica, sans-serif',
    verdana: 'Verdana, Geneva, Tahoma, sans-serif',
    tahoma:  'Tahoma, Geneva, sans-serif',
    georgia: 'Georgia, "Times New Roman", serif',
  },
  mono: {
    default:   'Consolas, "Cascadia Code", "DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
    consolas:  'Consolas, "Cascadia Code", "Courier New", monospace',
    fira:      '"Fira Code", "Cascadia Mono", Consolas, monospace',
    courier:   '"Courier New", Courier, monospace',
  },
};

export const WINDOW_PRESETS = {
  default:  { width: 920, height: 700, maximize: false },
  compact:  { width: 660,  height: 540,  maximize: false },
  normal:   { width: 920,  height: 700,  maximize: false },
  wide:     { width: 1120, height: 780,  maximize: false },
  xlarge:   { width: 1320, height: 880,  maximize: false },
  maximize: { width: 0,    height: 0,    maximize: true },
};

export const DEFAULTS = {
  theme: 'dark',
  transparency: 35,
  blurEnabled: true,
  toolbarHidden: false,
  notepadToolbarHidden: false,
  previewHidden: false,
  actionsHidden: false,
  settingsCollapsed: false,
  alignLeft: false,
  syntaxHighlight: true,
  texWrap: true,
  textstyle: true,
  displaystyle: true,
  notepadAutoDollar: true,
  previewEdit: false,
  previewClickLock: false,
  notepadLayout: 'right',
  previewLayout: 'bottom',
  sansFont: 'default',
  monoFont: 'default',
  windowPreset: 'default',
  autoBraces: true,
  previewFollow: true,
  previewCaret: true,
  slotHints: true,
  updaterEnabled: true,
  firstRun: true,
  dataset: 'advanced',
  geometry: { left: 80, top: 80, width: 580, height: 660 },
};

const DATASET_LEGACY_MAP = {
  basic: 'basic',
  codecogs_alike: 'advanced',
  advanced: 'advanced',
  science: 'stem',
  stem: 'stem',
};

/**
 * Normalizes legacy and current toolbar dataset identifiers to canonical keys (`basic`, `advanced`, `stem`).
 * @param {string} key
 * @returns {'basic' | 'advanced' | 'stem'}
 */
export function normalizeDatasetKey(key) {
  return DATASET_LEGACY_MAP[key] || 'advanced';
}

