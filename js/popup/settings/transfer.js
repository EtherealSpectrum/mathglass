import { KEYS, LIMITS, DEFAULTS, FONT_PRESETS, WINDOW_PRESETS, normalizeDatasetKey } from '../../core/constants.js';
import { $, clamp, isAiOcrSupported, isWebAppMode } from '../../core/dom.js';
import { get, mirrorGet } from '../../core/storage.js';
import { computeAutoScale } from '../../core/scale.js';
import { VALID_ENGINES, VALID_BUSYTEX_FALLBACKS, normalizeEngine, normalizeBusyTexFallbackEngine } from '../../core/math-engine.js';
import {
  MOBILE_KBD_LAYERS,
  setMobileKeyboardEnabled,
  setMobileKeyboardHeight,
  setMobileKeyboardKeyScale,
  setMobileKeyboardLayer,
  setMobileKeyboardHaptic,
} from '../editor/mobile-keyboard/index.js';
import { state, SCALE_PROP, persist } from './state.js';
import {
  isInlineMode,
  applyTheme,
  applyTransparency,
  applyBlurLevel,
  applyBlur,
  applyToolbarHidden,
  applyNotepadToolbarHidden,
  applyPreviewHidden,
  applyActionsHidden,
  applySettingsCollapsed,
  applyNotepadLayout,
  applyMathEngine,
  applyBusyTexFallbackEngine,
  applyForumOverrideEnabled,
  applyExportScale,
  applySansFont,
  applyMonoFont,
  applyWindowPreset,
  applyPreviewFollow,
  applyPreviewCaret,
  applyUpdaterEnabled,
  applyAiFeatureEnabled,
  applyOcrFeatureEnabled,
  setSize,
} from './visuals.js';
import { triggerDownload } from '../actions/shared.js';

export const SETTINGS_EXPORT_FORMAT = 'mathglass-settings';
export const SETTINGS_EXPORT_VERSION = 1;

export const EXPORTABLE_PREF_NAMES = [
  'theme',
  'inlineTheme',
  'transparency',
  'blurEnabled',
  'blurLevel',
  'texWrap',
  'textstyle',
  'displaystyle',
  'toolbarScale',
  'toolbarScaleAuto',
  'previewZoom',
  'previewZoomAuto',
  'editorScale',
  'editorScaleAuto',
  'notepadScale',
  'notepadScaleAuto',
  'notepadPreviewScale',
  'notepadPreviewScaleAuto',
  'headerBtnScale',
  'headerBtnScaleAuto',
  'alignLeft',
  'toolbarHidden',
  'notepadToolbarHidden',
  'previewHidden',
  'actionsHidden',
  'settingsCollapsed',
  'dataset',
  'notepadLayout',
  'previewLayout',
  'sansFont',
  'monoFont',
  'windowPreset',
  'previewFollow',
  'previewCaret',
  'updaterEnabled',
  'syntaxHighlight',
  'mathEngine',
  'busytexFallbackEngine',
  'forumOverrideEnabled',
  'exportScale',
  'mobileKbdEnabled',
  'mobileKbdHeight',
  'mobileKbdKeyScale',
  'mobileKbdLayer',
  'mobileKbdHaptic',
  'ambientMusicEnabled',
  'ambientMusicTrack',
  'ambientMusicVolume',
  'ambientMusicMuted',
  'ambientMusicShuffle',
  'ambientMusicLoopOne',
  'ambientMusicCustomOnly',
  'wallpaperActiveId',
  'wallpaperFit',
  'wallpaperDim',
  'wallpaperBlur',
  'wallpaperAdaptiveInk',
  'aiFeatureEnabled',
  'ocrFeatureEnabled',
];

export const EXPORTABLE_SETTING_KEYS = EXPORTABLE_PREF_NAMES.map(name => KEYS[name]);
const ALLOWED_KEY_SET = new Set(EXPORTABLE_SETTING_KEYS);
const PROP_TO_KEY = Object.fromEntries(EXPORTABLE_PREF_NAMES.map(name => [name, KEYS[name]]));

const VALID_WP_FITS = ['cover', 'contain', 'fill', 'none'];
const VALID_LAYOUTS = ['left', 'right', 'top', 'bottom'];

function readBool(val, fallback) {
  if (typeof val === 'boolean') return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  return fallback;
}

function readNum(val, min, max, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

/**
 * Validates and extracts recognized settings keys from a JSON string or parsed object.
 * @param {string | Record<string, unknown>} rawInput
 * @returns {{ ok: true, settings: Record<string, unknown>, keyCount: number } | { ok: false, error: string }}
 */
export function parseAndValidateSettingsPayload(rawInput) {
  let parsed = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'Το επιλεγμένο αρχείο JSON είναι κενό.' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'Μη έγκυρη μορφή JSON. Ελέγξτε το αρχείο ρυθμίσεων.' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Το αρχείο δεν περιέχει έγκυρο αντικείμενο ρυθμίσεων.' };
  }

  if (parsed.format !== undefined && parsed.format !== SETTINGS_EXPORT_FORMAT) {
    return { ok: false, error: 'Το αρχείο δεν είναι έγκυρο αντίγραφο ρυθμίσεων MathGlass.' };
  }

  const rawSource = (parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings))
    ? parsed.settings
    : parsed;

  const settings = {};
  for (const [rawKey, val] of Object.entries(rawSource)) {
    if (rawKey === '__proto__' || rawKey === 'constructor' || rawKey === 'prototype') continue;
    const mappedKey = ALLOWED_KEY_SET.has(rawKey) ? rawKey : PROP_TO_KEY[rawKey];
    if (!mappedKey || val === undefined) continue;
    if (mappedKey === KEYS.mathEngine && typeof val === 'string' && !VALID_ENGINES.includes(val)) continue;
    if (mappedKey === KEYS.busytexFallbackEngine && typeof val === 'string' && !VALID_BUSYTEX_FALLBACKS.includes(val)) continue;
    settings[mappedKey] = val;
  }

  const keyCount = Object.keys(settings).length;
  if (keyCount === 0) {
    return { ok: false, error: 'Δεν βρέθηκαν αναγνωρίσιμες ρυθμίσεις στο αρχείο JSON.' };
  }

  return { ok: true, settings, keyCount };
}

/**
 * Builds a complete, portable JSON payload containing current user preferences.
 * Excludes text drafts, equation history/favorites, window geometry, and session URLs.
 * @returns {Promise<{ format: string, version: number, exportedAt: string, settings: Record<string, unknown> }>}
 */
export async function buildSettingsExportPayload() {
  const stored = await get(EXPORTABLE_SETTING_KEYS).catch(() => ({}));
  const raw = {};
  for (const key of EXPORTABLE_SETTING_KEYS) {
    if (stored && stored[key] !== undefined) {
      raw[key] = stored[key];
    } else {
      const m = mirrorGet(key);
      if (m !== undefined) raw[key] = m;
    }
  }

  const hasDom = typeof document !== 'undefined';
  const wpSnap = typeof window !== 'undefined' ? window.__getWallpaperPrefsSnapshot?.() : null;
  const musicSnap = typeof window !== 'undefined' ? window.__getMusicPrefsSnapshot?.() : null;
  const syntaxSnap = typeof window !== 'undefined' ? window.__getSyntaxHighlightEnabled?.() : undefined;

  const settings = {
    [KEYS.theme]: state.manualTheme === 'light' ? 'light' : 'dark',
    [KEYS.inlineTheme]: isInlineMode()
      ? (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark')
      : (raw[KEYS.inlineTheme] === 'light' ? 'light' : DEFAULTS.inlineTheme),
    [KEYS.transparency]: clamp(Math.round(Number(state.transparencyLevel ?? raw[KEYS.transparency] ?? DEFAULTS.transparency)), 0, 100),
    [KEYS.blurEnabled]: hasDom ? document.documentElement.getAttribute('data-blur') !== 'false' : readBool(raw[KEYS.blurEnabled], DEFAULTS.blurEnabled),
    [KEYS.blurLevel]: clamp(Math.round(Number(state.blurLevel ?? DEFAULTS.blurLevel)), LIMITS.blurLevel.min, LIMITS.blurLevel.max),

    [KEYS.texWrap]: hasDom && $('#tex-toggle') ? Boolean($('#tex-toggle').checked) : readBool(raw[KEYS.texWrap], DEFAULTS.texWrap),
    [KEYS.textstyle]: hasDom && $('#inline-toggle') ? Boolean($('#inline-toggle').checked) : readBool(raw[KEYS.textstyle], DEFAULTS.textstyle),
    [KEYS.displaystyle]: hasDom && $('#displaystyle-toggle') ? Boolean($('#displaystyle-toggle').checked) : readBool(raw[KEYS.displaystyle], DEFAULTS.displaystyle),

    [KEYS.toolbarScale]: Number(state.toolbarScale) || 1,
    [KEYS.toolbarScaleAuto]: Boolean(state.toolbarScaleAuto),
    [KEYS.previewZoom]: Number(state.previewScale) || 1.25,
    [KEYS.previewZoomAuto]: Boolean(state.previewScaleAuto),
    [KEYS.editorScale]: Number(state.editorScale) || 1,
    [KEYS.editorScaleAuto]: Boolean(state.editorScaleAuto),
    [KEYS.notepadScale]: Number(state.notepadScale) || Number(state.editorScale) || 1,
    [KEYS.notepadScaleAuto]: Boolean(state.notepadScaleAuto ?? state.editorScaleAuto),
    [KEYS.notepadPreviewScale]: Number(state.notepadPreviewScale) || Number(state.previewScale) || 1.25,
    [KEYS.notepadPreviewScaleAuto]: Boolean(state.notepadPreviewScaleAuto ?? state.previewScaleAuto),
    [KEYS.headerBtnScale]: Number(state.headerBtnScale) || 1,
    [KEYS.headerBtnScaleAuto]: Boolean(state.headerBtnScaleAuto),

    [KEYS.alignLeft]: Boolean(state.alignLeft),
    [KEYS.toolbarHidden]: hasDom && $('#toolbars-container') ? $('#toolbars-container').classList.contains('hidden') : readBool(raw[KEYS.toolbarHidden], DEFAULTS.toolbarHidden),
    [KEYS.notepadToolbarHidden]: hasDom && $('#phpbb-toolbar') ? $('#phpbb-toolbar').classList.contains('hidden') : readBool(raw[KEYS.notepadToolbarHidden], DEFAULTS.notepadToolbarHidden),
    [KEYS.previewHidden]: hasDom && $('.preview-outer') ? $('.preview-outer').classList.contains('hidden') : readBool(raw[KEYS.previewHidden], DEFAULTS.previewHidden),
    [KEYS.actionsHidden]: hasDom && $('footer') ? $('footer').classList.contains('hidden') : readBool(raw[KEYS.actionsHidden], DEFAULTS.actionsHidden),
    [KEYS.settingsCollapsed]: hasDom && $('#toggle-group') ? $('#toggle-group').classList.contains('hidden') : readBool(raw[KEYS.settingsCollapsed], DEFAULTS.settingsCollapsed),

    [KEYS.dataset]: normalizeDatasetKey(state.dataset || DEFAULTS.dataset),
    [KEYS.notepadLayout]: state.notepadLayout || DEFAULTS.notepadLayout,
    [KEYS.previewLayout]: VALID_LAYOUTS.includes(state.previewLayout) ? state.previewLayout : DEFAULTS.previewLayout,
    [KEYS.sansFont]: Object.prototype.hasOwnProperty.call(FONT_PRESETS.sans, state.sansFont) ? state.sansFont : DEFAULTS.sansFont,
    [KEYS.monoFont]: Object.prototype.hasOwnProperty.call(FONT_PRESETS.mono, state.monoFont) ? state.monoFont : DEFAULTS.monoFont,
    [KEYS.windowPreset]: Object.prototype.hasOwnProperty.call(WINDOW_PRESETS, state.windowPreset) ? state.windowPreset : DEFAULTS.windowPreset,

    [KEYS.previewFollow]: Boolean(state.previewFollowEnabled),
    [KEYS.previewCaret]: Boolean(state.previewCaretEnabled),
    [KEYS.updaterEnabled]: Boolean(state.updaterEnabled),
    [KEYS.syntaxHighlight]: typeof syntaxSnap === 'boolean' ? syntaxSnap : readBool(raw[KEYS.syntaxHighlight], DEFAULTS.syntaxHighlight),

    [KEYS.mathEngine]: normalizeEngine(state.mathEngine || DEFAULTS.mathEngine),
    [KEYS.busytexFallbackEngine]: normalizeBusyTexFallbackEngine(state.busytexFallbackEngine || DEFAULTS.busytexFallbackEngine),
    [KEYS.forumOverrideEnabled]: Boolean(state.forumOverrideEnabled),
    [KEYS.exportScale]: Number(state.exportScale) || DEFAULTS.exportScale,

    [KEYS.mobileKbdEnabled]: state.mobileKbdEnabled !== false,
    [KEYS.mobileKbdHeight]: Number(state.mobileKbdHeight) || DEFAULTS.mobileKbdHeight,
    [KEYS.mobileKbdKeyScale]: Number(state.mobileKbdKeyScale) || DEFAULTS.mobileKbdKeyScale,
    [KEYS.mobileKbdLayer]: MOBILE_KBD_LAYERS.includes(state.mobileKbdLayer) ? state.mobileKbdLayer : DEFAULTS.mobileKbdLayer,
    [KEYS.mobileKbdHaptic]: state.mobileKbdHaptic !== false,

    [KEYS.ambientMusicEnabled]: musicSnap ? Boolean(musicSnap.enabled) : readBool(raw[KEYS.ambientMusicEnabled], DEFAULTS.ambientMusicEnabled),
    [KEYS.ambientMusicTrack]: musicSnap ? musicSnap.track : (raw[KEYS.ambientMusicTrack] ?? DEFAULTS.ambientMusicTrack),
    [KEYS.ambientMusicVolume]: musicSnap ? musicSnap.volume : readNum(raw[KEYS.ambientMusicVolume], 0, 1, DEFAULTS.ambientMusicVolume),
    [KEYS.ambientMusicMuted]: musicSnap ? Boolean(musicSnap.muted) : readBool(raw[KEYS.ambientMusicMuted], DEFAULTS.ambientMusicMuted),
    [KEYS.ambientMusicShuffle]: musicSnap ? Boolean(musicSnap.shuffle) : readBool(raw[KEYS.ambientMusicShuffle], DEFAULTS.ambientMusicShuffle),
    [KEYS.ambientMusicLoopOne]: musicSnap ? Boolean(musicSnap.loopOne) : readBool(raw[KEYS.ambientMusicLoopOne], DEFAULTS.ambientMusicLoopOne),
    [KEYS.ambientMusicCustomOnly]: musicSnap ? Boolean(musicSnap.customOnly) : readBool(raw[KEYS.ambientMusicCustomOnly], DEFAULTS.ambientMusicCustomOnly),

    [KEYS.wallpaperActiveId]: wpSnap ? String(wpSnap.activeId || '') : String(raw[KEYS.wallpaperActiveId] ?? DEFAULTS.wallpaperActiveId),
    [KEYS.wallpaperFit]: wpSnap && VALID_WP_FITS.includes(wpSnap.fit) ? wpSnap.fit : (VALID_WP_FITS.includes(raw[KEYS.wallpaperFit]) ? raw[KEYS.wallpaperFit] : DEFAULTS.wallpaperFit),
    [KEYS.wallpaperDim]: wpSnap ? clamp(Math.round(Number(wpSnap.dim) || 0), 0, 85) : Math.round(readNum(raw[KEYS.wallpaperDim], 0, 85, DEFAULTS.wallpaperDim)),
    [KEYS.wallpaperBlur]: wpSnap ? clamp(Math.round(Number(wpSnap.blur) || 0), 0, 24) : Math.round(readNum(raw[KEYS.wallpaperBlur], 0, 24, DEFAULTS.wallpaperBlur)),
    [KEYS.wallpaperAdaptiveInk]: true,
    ...(isAiOcrSupported()
      ? {
          [KEYS.aiFeatureEnabled]: Boolean(state.aiFeatureEnabled),
          [KEYS.ocrFeatureEnabled]: Boolean(state.ocrFeatureEnabled),
        }
      : {}),
  };

  return {
    format: SETTINGS_EXPORT_FORMAT,
    version: SETTINGS_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
  };
}

/**
 * Generates and downloads a formatted `.json` settings backup file.
 * @returns {Promise<{ payload: object, filename: string }>}
 */
export async function exportSettingsJsonFile() {
  const payload = await buildSettingsExportPayload();
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `mathglass-settings-${stamp}.json`;
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, filename);
  return { payload, filename };
}

/**
 * Applies validated imported settings to active state, storage, and all live UI modules.
 * @param {Record<string, unknown>} settings
 * @returns {{ appliedCount: number, warnings: string[] }}
 */
export function applyImportedSettings(settings) {
  if (!settings || typeof settings !== 'object') {
    return { appliedCount: 0, warnings: [] };
  }

  const inlineMode = isInlineMode();
  const isMobileApp = typeof document !== 'undefined' && document.documentElement.getAttribute('data-mobile') === 'true';
  const webAppMode = isWebAppMode();
  const warnings = [];
  let appliedCount = 0;
  let toolbarNeedsRebuild = false;

  const has = key => Object.prototype.hasOwnProperty.call(settings, key);

  // 1. Wallpaper first so adaptive theme lock updates cleanly before applying manual theme.
  if (has(KEYS.wallpaperActiveId) || has(KEYS.wallpaperFit) || has(KEYS.wallpaperDim) || has(KEYS.wallpaperBlur) || has(KEYS.wallpaperAdaptiveInk)) {
    const wpPrefs = {
      activeId: has(KEYS.wallpaperActiveId) ? String(settings[KEYS.wallpaperActiveId] || '') : window.__getWallpaperPrefsSnapshot?.()?.activeId ?? '',
      fit: has(KEYS.wallpaperFit) && VALID_WP_FITS.includes(settings[KEYS.wallpaperFit]) ? settings[KEYS.wallpaperFit] : (window.__getWallpaperPrefsSnapshot?.()?.fit ?? DEFAULTS.wallpaperFit),
      dim: has(KEYS.wallpaperDim) ? Math.round(readNum(settings[KEYS.wallpaperDim], 0, 85, DEFAULTS.wallpaperDim)) : (window.__getWallpaperPrefsSnapshot?.()?.dim ?? DEFAULTS.wallpaperDim),
      blur: has(KEYS.wallpaperBlur) ? Math.round(readNum(settings[KEYS.wallpaperBlur], 0, 24, DEFAULTS.wallpaperBlur)) : (window.__getWallpaperPrefsSnapshot?.()?.blur ?? DEFAULTS.wallpaperBlur),
      adaptiveInk: true,
    };
    if (typeof window !== 'undefined' && typeof window.__applyWallpaperPrefsSnapshot === 'function') {
      const wpRes = window.__applyWallpaperPrefsSnapshot(wpPrefs, true);
      if (wpRes?.missingCustomWallpaper) {
        warnings.push('Η προσαρμοσμένη ταπετσαρία του αρχείου δεν υπάρχει σε αυτή τη συσκευή.');
      }
    } else {
      persist(KEYS.wallpaperActiveId, wpPrefs.activeId);
      persist(KEYS.wallpaperFit, wpPrefs.fit);
      persist(KEYS.wallpaperDim, wpPrefs.dim);
      persist(KEYS.wallpaperBlur, wpPrefs.blur);
      persist(KEYS.wallpaperAdaptiveInk, true);
    }
    appliedCount++;
  }

  // 2. Theme, transparency, blur
  if (has(KEYS.inlineTheme)) {
    const nextInline = settings[KEYS.inlineTheme] === 'light' ? 'light' : 'dark';
    if (inlineMode) {
      applyTheme(nextInline, true);
    } else {
      persist(KEYS.inlineTheme, nextInline);
    }
    appliedCount++;
  }
  if (has(KEYS.theme)) {
    const nextTheme = settings[KEYS.theme] === 'light' ? 'light' : 'dark';
    if (!inlineMode) {
      state.manualTheme = nextTheme;
      persist(KEYS.theme, nextTheme);
      applyTheme(nextTheme, true);
    }
    appliedCount++;
  }
  if (has(KEYS.transparency)) {
    const tr = readNum(settings[KEYS.transparency], 0, 100, DEFAULTS.transparency);
    if (!inlineMode && !isMobileApp && !webAppMode) {
      applyTransparency(Math.round(tr), true);
    }
    appliedCount++;
  }
  if (has(KEYS.blurLevel)) {
    const bl = readNum(settings[KEYS.blurLevel], LIMITS.blurLevel.min, LIMITS.blurLevel.max, DEFAULTS.blurLevel);
    if (!inlineMode && !isMobileApp && !webAppMode) {
      applyBlurLevel(Math.round(bl), true);
    }
    appliedCount++;
  }
  if (has(KEYS.blurEnabled)) {
    const be = readBool(settings[KEYS.blurEnabled], DEFAULTS.blurEnabled);
    if (!inlineMode && !isMobileApp && !webAppMode) {
      applyBlur(be, true);
    }
    appliedCount++;
  }

  // 3. Dataset & math engine
  if (has(KEYS.dataset)) {
    const nextDataset = normalizeDatasetKey(String(settings[KEYS.dataset] || DEFAULTS.dataset));
    if (state.dataset !== nextDataset) {
      state.dataset = nextDataset;
      toolbarNeedsRebuild = true;
    }
    persist(KEYS.dataset, nextDataset);
    const dsSel = $('#toolbar-dataset-select');
    if (dsSel) dsSel.value = nextDataset;
    appliedCount++;
  }
  if (has(KEYS.busytexFallbackEngine)) {
    applyBusyTexFallbackEngine(String(settings[KEYS.busytexFallbackEngine] || DEFAULTS.busytexFallbackEngine), true);
    appliedCount++;
  }
  if (has(KEYS.mathEngine)) {
    const prevEng = state.mathEngine;
    applyMathEngine(String(settings[KEYS.mathEngine] || DEFAULTS.mathEngine), true);
    if (prevEng !== state.mathEngine) toolbarNeedsRebuild = false; // applyMathEngine already rebuilt toolbar
    appliedCount++;
  }
  if (toolbarNeedsRebuild) {
    window.__rebuildToolbar?.();
  }
  if (has(KEYS.forumOverrideEnabled)) {
    applyForumOverrideEnabled(readBool(settings[KEYS.forumOverrideEnabled], DEFAULTS.forumOverrideEnabled), true);
    appliedCount++;
  }
  if (has(KEYS.exportScale)) {
    applyExportScale(readNum(settings[KEYS.exportScale], LIMITS.exportScale.min, LIMITS.exportScale.max, DEFAULTS.exportScale), true);
    appliedCount++;
  }

  // 4. Layout & visibility toggles
  if (has(KEYS.alignLeft)) {
    state.alignLeft = readBool(settings[KEYS.alignLeft], DEFAULTS.alignLeft);
    persist(KEYS.alignLeft, state.alignLeft);
    if (state.previewWrap) state.previewWrap.classList.toggle('align-left', state.alignLeft);
    const al = $('#preview-inline-btn');
    if (al) {
      al.classList.toggle('active', state.alignLeft);
      al.setAttribute('aria-pressed', String(state.alignLeft));
    }
    appliedCount++;
  }
  if (has(KEYS.toolbarHidden)) {
    applyToolbarHidden(readBool(settings[KEYS.toolbarHidden], DEFAULTS.toolbarHidden), true);
    appliedCount++;
  }
  if (has(KEYS.notepadToolbarHidden)) {
    applyNotepadToolbarHidden(readBool(settings[KEYS.notepadToolbarHidden], DEFAULTS.notepadToolbarHidden), true);
    appliedCount++;
  }
  if (has(KEYS.previewHidden)) {
    applyPreviewHidden(readBool(settings[KEYS.previewHidden], DEFAULTS.previewHidden), true);
    appliedCount++;
  }
  if (has(KEYS.actionsHidden)) {
    applyActionsHidden(readBool(settings[KEYS.actionsHidden], DEFAULTS.actionsHidden), true);
    appliedCount++;
  }
  if (has(KEYS.settingsCollapsed)) {
    applySettingsCollapsed(readBool(settings[KEYS.settingsCollapsed], DEFAULTS.settingsCollapsed), true);
    appliedCount++;
  }
  if (has(KEYS.previewLayout) || has(KEYS.notepadLayout)) {
    const lay = has(KEYS.previewLayout) ? settings[KEYS.previewLayout] : settings[KEYS.notepadLayout];
    applyNotepadLayout(String(lay || DEFAULTS.previewLayout), true);
    appliedCount++;
  }

  // 5. Fonts & window preset
  if (has(KEYS.sansFont)) {
    applySansFont(String(settings[KEYS.sansFont] || DEFAULTS.sansFont), true);
    appliedCount++;
  }
  if (has(KEYS.monoFont)) {
    applyMonoFont(String(settings[KEYS.monoFont] || DEFAULTS.monoFont), true);
    appliedCount++;
  }
  if (has(KEYS.windowPreset)) {
    applyWindowPreset(String(settings[KEYS.windowPreset] || DEFAULTS.windowPreset), !inlineMode, !inlineMode);
    appliedCount++;
  }

  // 6. Editor & formatting switches
  for (const [sel, key, defVal] of [
    ['#tex-toggle', KEYS.texWrap, DEFAULTS.texWrap],
    ['#inline-toggle', KEYS.textstyle, DEFAULTS.textstyle],
    ['#displaystyle-toggle', KEYS.displaystyle, DEFAULTS.displaystyle],
  ]) {
    if (!has(key)) continue;
    const checked = readBool(settings[key], defVal);
    const el = $(sel);
    if (el) el.checked = checked;
    persist(key, checked);
    appliedCount++;
  }
  if (has(KEYS.syntaxHighlight)) {
    const synOn = readBool(settings[KEYS.syntaxHighlight], DEFAULTS.syntaxHighlight);
    if (typeof window !== 'undefined' && typeof window.__setSyntaxHighlightEnabled === 'function') {
      window.__setSyntaxHighlightEnabled(synOn, true);
    } else {
      persist(KEYS.syntaxHighlight, synOn);
    }
    appliedCount++;
  }
  if (has(KEYS.previewFollow)) {
    applyPreviewFollow(readBool(settings[KEYS.previewFollow], DEFAULTS.previewFollow), true);
    appliedCount++;
  }
  if (has(KEYS.previewCaret)) {
    applyPreviewCaret(readBool(settings[KEYS.previewCaret], DEFAULTS.previewCaret), true);
    appliedCount++;
  }
  if (has(KEYS.updaterEnabled)) {
    applyUpdaterEnabled(readBool(settings[KEYS.updaterEnabled], DEFAULTS.updaterEnabled), true);
    appliedCount++;
  }
  if (isAiOcrSupported()) {
    if (has(KEYS.aiFeatureEnabled)) {
      applyAiFeatureEnabled(readBool(settings[KEYS.aiFeatureEnabled], DEFAULTS.aiFeatureEnabled), true);
      appliedCount++;
    }
    if (has(KEYS.ocrFeatureEnabled)) {
      applyOcrFeatureEnabled(readBool(settings[KEYS.ocrFeatureEnabled], DEFAULTS.ocrFeatureEnabled), true);
      appliedCount++;
    }
  }

  // 7. Scales (keeping editor/notepad & preview/notepadPreview unified as in loadScalesFromSnapshot)
  const scalePairs = [
    ['toolbar', KEYS.toolbarScale, KEYS.toolbarScaleAuto],
    ['headerBtn', KEYS.headerBtnScale, KEYS.headerBtnScaleAuto],
    ['editor', KEYS.editorScale, KEYS.editorScaleAuto],
    ['preview', KEYS.previewZoom, KEYS.previewZoomAuto],
  ];
  for (const [kind, valKey, autoKey] of scalePairs) {
    const altValKey = kind === 'editor' ? KEYS.notepadScale : (kind === 'preview' ? KEYS.notepadPreviewScale : null);
    const altAutoKey = kind === 'editor' ? KEYS.notepadScaleAuto : (kind === 'preview' ? KEYS.notepadPreviewScaleAuto : null);
    const hasScaleVal = has(valKey) || (altValKey && has(altValKey));
    const hasScaleAuto = has(autoKey) || (altAutoKey && has(altAutoKey));
    if (!hasScaleVal && !hasScaleAuto) continue;

    const autoRaw = has(autoKey) ? settings[autoKey] : (altAutoKey ? settings[altAutoKey] : undefined);
    const isAuto = autoRaw !== undefined ? readBool(autoRaw, false) : Boolean(state[`${SCALE_PROP[kind]}Auto`]);
    const L = LIMITS[kind];
    const numRaw = has(valKey) ? settings[valKey] : (altValKey ? settings[altValKey] : undefined);
    const targetVal = isAuto
      ? computeAutoScale(kind)
      : readNum(numRaw, L.min, L.max, state[SCALE_PROP[kind]]);
    setSize(kind, targetVal, isAuto);
    appliedCount++;
  }

  // 8. Mobile keyboard preferences
  if (has(KEYS.mobileKbdEnabled)) {
    setMobileKeyboardEnabled(readBool(settings[KEYS.mobileKbdEnabled], DEFAULTS.mobileKbdEnabled), true);
    appliedCount++;
  }
  if (has(KEYS.mobileKbdHeight)) {
    setMobileKeyboardHeight(readNum(settings[KEYS.mobileKbdHeight], LIMITS.mobileKbdHeight.min, LIMITS.mobileKbdHeight.max, DEFAULTS.mobileKbdHeight), true);
    appliedCount++;
  }
  if (has(KEYS.mobileKbdKeyScale)) {
    setMobileKeyboardKeyScale(readNum(settings[KEYS.mobileKbdKeyScale], LIMITS.mobileKbdKeyScale.min, LIMITS.mobileKbdKeyScale.max, DEFAULTS.mobileKbdKeyScale), true);
    appliedCount++;
  }
  if (has(KEYS.mobileKbdLayer)) {
    const layer = String(settings[KEYS.mobileKbdLayer] || DEFAULTS.mobileKbdLayer);
    setMobileKeyboardLayer(MOBILE_KBD_LAYERS.includes(layer) ? layer : DEFAULTS.mobileKbdLayer, true);
    appliedCount++;
  }
  if (has(KEYS.mobileKbdHaptic)) {
    setMobileKeyboardHaptic(readBool(settings[KEYS.mobileKbdHaptic], DEFAULTS.mobileKbdHaptic), true);
    appliedCount++;
  }

  // 9. Ambient music preferences
  const hasMusicKeys = [
    KEYS.ambientMusicEnabled,
    KEYS.ambientMusicTrack,
    KEYS.ambientMusicVolume,
    KEYS.ambientMusicMuted,
    KEYS.ambientMusicShuffle,
    KEYS.ambientMusicLoopOne,
    KEYS.ambientMusicCustomOnly,
  ].some(has);
  if (hasMusicKeys) {
    const curMusic = window.__getMusicPrefsSnapshot?.() || {};
    const musicPrefs = {
      enabled: has(KEYS.ambientMusicEnabled) ? readBool(settings[KEYS.ambientMusicEnabled], DEFAULTS.ambientMusicEnabled) : (curMusic.enabled ?? DEFAULTS.ambientMusicEnabled),
      track: has(KEYS.ambientMusicTrack) ? settings[KEYS.ambientMusicTrack] : (curMusic.track ?? DEFAULTS.ambientMusicTrack),
      volume: has(KEYS.ambientMusicVolume) ? readNum(settings[KEYS.ambientMusicVolume], 0, 1, DEFAULTS.ambientMusicVolume) : (curMusic.volume ?? DEFAULTS.ambientMusicVolume),
      muted: has(KEYS.ambientMusicMuted) ? readBool(settings[KEYS.ambientMusicMuted], DEFAULTS.ambientMusicMuted) : (curMusic.muted ?? DEFAULTS.ambientMusicMuted),
      shuffle: has(KEYS.ambientMusicShuffle) ? readBool(settings[KEYS.ambientMusicShuffle], DEFAULTS.ambientMusicShuffle) : (curMusic.shuffle ?? DEFAULTS.ambientMusicShuffle),
      loopOne: has(KEYS.ambientMusicLoopOne) ? readBool(settings[KEYS.ambientMusicLoopOne], DEFAULTS.ambientMusicLoopOne) : (curMusic.loopOne ?? DEFAULTS.ambientMusicLoopOne),
      customOnly: has(KEYS.ambientMusicCustomOnly) ? readBool(settings[KEYS.ambientMusicCustomOnly], DEFAULTS.ambientMusicCustomOnly) : (curMusic.customOnly ?? DEFAULTS.ambientMusicCustomOnly),
    };
    if (typeof window !== 'undefined' && typeof window.__applyMusicPrefsSnapshot === 'function') {
      const mRes = window.__applyMusicPrefsSnapshot(musicPrefs, true);
      if (mRes?.missingCustomTrack) {
        warnings.push('Το προσαρμοσμένο κομμάτι μουσικής του αρχείου δεν υπάρχει σε αυτή τη συσκευή.');
      }
    } else {
      persist(KEYS.ambientMusicEnabled, musicPrefs.enabled);
      persist(KEYS.ambientMusicTrack, musicPrefs.track);
      persist(KEYS.ambientMusicVolume, musicPrefs.volume);
      persist(KEYS.ambientMusicMuted, musicPrefs.muted);
      persist(KEYS.ambientMusicShuffle, musicPrefs.shuffle);
      persist(KEYS.ambientMusicLoopOne, musicPrefs.loopOne);
      persist(KEYS.ambientMusicCustomOnly, musicPrefs.customOnly);
    }
    appliedCount++;
  }

  // 10. Final live refresh
  if (typeof window !== 'undefined') {
    window.__renderPreview?.(false);
    window.__renderHybridPreview?.(true, false);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.();
    window.__refreshLatexCaret?.();
    window.__reportNaturalSize?.(80);
  }

  return { appliedCount, warnings };
}
