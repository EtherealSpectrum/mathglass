import { DEFAULTS } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';
import { state } from './state.js';

export const AUTO_THEME_TRANSPARENCY_MIN = 90;
export const SAMPLER_MAX_PANEL_ALPHA = 0.11;

/**
 * Returns whether manual theme selection is locked due to >= 90% transparency.
 * @param {number} [level]
 * @returns {boolean}
 */
export function isThemeLocked(level = state.transparencyLevel) {
  return Number(level) >= AUTO_THEME_TRANSPARENCY_MIN;
}

/**
 * Syncs blur & live background sampler state with the Electron Desktop host.
 * @returns {void}
 */
export function syncDesktopVisualState() {
  const root = document.documentElement;
  const blur = root.getAttribute('data-blur') !== 'false';
  const transparent = root.getAttribute('data-transparent') === 'true';
  const themeLocked = root.getAttribute('data-theme-locked') === 'true' || isThemeLocked();
  const alphaRaw = parseFloat(root.style.getPropertyValue('--panel-alpha'));
  const panelAlpha = Number.isFinite(alphaRaw) ? clamp(alphaRaw, 0, 1) : (transparent ? 0.65 : 1);
  const theme = root.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const panelRgb = theme === 'light' ? [245, 246, 248] : [28, 31, 38];
  const headerEl = typeof document.querySelector === 'function' ? document.querySelector('.standalone-header') : null;
  const headerHeight = headerEl && typeof headerEl.getBoundingClientRect === 'function'
    ? Math.round(headerEl.getBoundingClientRect().height || 0)
    : 0;
  const readerMode = Boolean(
    typeof document !== 'undefined' && (
      document.body?.classList?.contains('notepad-reader-mode') ||
      document.body?.classList?.contains('editor-reader-mode')
    )
  );
  const samplerEnabled = transparent && panelAlpha <= SAMPLER_MAX_PANEL_ALPHA;
  try {
    window.mathglassDesktop?.setBlur?.({
      blur,
      transparent,
      themeLocked,
      panelAlpha,
      headerHeight,
      readerMode,
    });
  } catch { }
  try {
    window.mathglassDesktop?.setSamplerConfig?.({
      transparent,
      enabled: samplerEnabled,
      panelAlpha,
      panelRgb,
    });
  } catch { }
}

/**
 * Applies `data-theme` to DOM and refreshes KaTeX previews/carets without touching saved storage.
 * @param {'dark'|'light'} theme
 * @returns {void}
 */
export function applyDomTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  syncDesktopVisualState();
  try { window.MathGlassAndroid?.setForumTheme?.(t === 'light'); } catch { }
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  window.__refreshNotepadCaret?.();
  window.__refreshLatexCaret?.();
}

/**
 * Keeps `#theme-toggle` always visible, sets `data-theme-locked` on `:root`,
 * and disables/mutes the button when locked (>= 90% transparency).
 * @param {boolean} [locked]
 * @param {boolean} [_deferButtonHide]
 * @returns {boolean}
 */
export function syncThemeLockUi(locked = isThemeLocked(), _deferButtonHide = false) {
  const isLocked = Boolean(locked);
  state.themeLocked = isLocked;
  const root = document.documentElement;
  if (isLocked) root.setAttribute('data-theme-locked', 'true');
  else root.removeAttribute('data-theme-locked');
  const btn = $('#theme-toggle');
  if (btn) {
    btn.hidden = false;
    btn.setAttribute('aria-hidden', 'false');
    btn.disabled = isLocked;
    btn.setAttribute('aria-disabled', String(isLocked));
    btn.title = isLocked
      ? 'Εναλλαγή θέματος — Κλειδωμένο (αυτόματο θέμα στο 90%–100%)'
      : 'Εναλλαγή θέματος';
  }
  return isLocked;
}

let lastLuminancePayload = null;
let lastPixelSampleAt = 0;

/**
 * Applies adaptive ink contrast AND automatic Dark/Light theme switching at >= 90% transparency.
 * @param {{ active?: boolean, polarity?: 'dark'|'light'|null, source?: 'pixel'|'dom' }} [payload]
 * @returns {void}
 */
export function applyAdaptiveInk(payload) {
  const root = document.documentElement;
  const isTransparent = root.getAttribute('data-transparent') === 'true';
  const source = payload?.source === 'pixel' ? 'pixel' : 'dom';
  const now = Date.now();
  if (source === 'dom' && payload?.active !== false && now - lastPixelSampleAt < 10000) {
    return;
  }
  if (source === 'pixel' && payload?.active !== false) {
    lastPixelSampleAt = now;
  }
  if (payload && payload.active !== false && (payload.polarity === 'dark' || payload.polarity === 'light')) {
    lastLuminancePayload = { active: true, polarity: payload.polarity, source };
  } else if (payload && payload.active === false) {
    lastLuminancePayload = null;
    lastPixelSampleAt = 0;
  }
  const canAuto = isTransparent && isThemeLocked();
  const polarity = (canAuto && payload && payload.active !== false && (payload.polarity === 'dark' || payload.polarity === 'light'))
    ? payload.polarity
    : null;
  if (polarity) {
    const targetTheme = polarity === 'dark' ? 'light' : 'dark';
    const curPol = root.getAttribute('data-adaptive-ink');
    const curTheme = root.getAttribute('data-theme');
    if (curPol !== polarity) root.setAttribute('data-adaptive-ink', polarity);
    if (curTheme !== targetTheme) applyDomTheme(targetTheme);
  } else if (root.hasAttribute('data-adaptive-ink')) {
    root.removeAttribute('data-adaptive-ink');
  }
}

/**
 * Updates theme-lock state when transparency changes and restores saved theme below 90%.
 * @param {number} level
 * @returns {void}
 */
export function onTransparencyLevelChange(level) {
  const prevLocked = Boolean(state.themeLocked);
  state.transparencyLevel = level;
  const locked = syncThemeLockUi(isThemeLocked(level), false);
  if (!locked) {
    lastLuminancePayload = null;
    lastPixelSampleAt = 0;
    document.documentElement.removeAttribute('data-adaptive-ink');
    if (prevLocked || document.documentElement.getAttribute('data-theme') !== state.manualTheme) {
      applyDomTheme(state.manualTheme || DEFAULTS.theme);
    }
  } else if (lastLuminancePayload) {
    applyAdaptiveInk(lastLuminancePayload);
  }
}
