import { DEFAULTS } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';
import { state } from './state.js';
import { notifyPopupState } from '../toolbar/position.js';

export const AUTO_THEME_TRANSPARENCY_MIN = 90;
export const SAMPLER_MAX_PANEL_ALPHA = 0.11;

/**
 * Returns whether manual theme selection is locked due to >= 90% transparency.
 * @param {number} [level]
 * @returns {boolean}
 */
export function isTransparencyThemeLocked(level = state.transparencyLevel) {
  return Number(level) >= AUTO_THEME_TRANSPARENCY_MIN;
}

/**
 * Returns whether manual theme selection is locked due to an active custom wallpaper.
 * @returns {boolean}
 */
export function isWallpaperThemeLocked() {
  return Boolean(
    wallpaperAdaptiveState.active ||
    (typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-custom-wallpaper') === 'true')
  );
}

/**
 * Returns whether manual theme selection is currently locked (>= 90% transparency or active wallpaper).
 * @param {number} [level]
 * @returns {boolean}
 */
export function isThemeLocked(level = state.transparencyLevel) {
  return isTransparencyThemeLocked(level) || isWallpaperThemeLocked();
}

/**
 * Computes adaptive character ink polarity ('dark' | 'light' | null) for an active custom wallpaper.
 * Mirrors high-transparency (>= 90%) adaptive contrast across any transparent state (> 0%).
 * @param {{ avgLum?: number, dim?: number, transparencyLevel?: number, enabled?: boolean, prevPolarity?: 'dark'|'light'|null }} opts
 * @returns {'dark'|'light'|null}
 */
export function computeWallpaperAdaptivePolarity(opts = {}) {
  const level = clamp(Math.round(Number(opts.transparencyLevel) || 0), 0, 100);
  if (level >= AUTO_THEME_TRANSPARENCY_MIN) return null;
  if (opts.enabled === false) return null;

  const avgLum = clamp(Number(opts.avgLum ?? 0.5), 0, 1);
  const dim = clamp(Number(opts.dim ?? 0), 0, 100);
  const effLum = clamp(avgLum * (1 - dim / 100), 0, 1);

  if (opts.prevPolarity === 'dark') {
    return effLum < 0.38 ? 'light' : 'dark';
  }
  return effLum > 0.45 ? 'dark' : 'light';
}

/**
 * Syncs blur & live background sampler state with the Electron Desktop host.
 * @returns {void}
 */
export function syncDesktopVisualState() {
  if (typeof window === 'undefined' || !window.mathglassDesktop) return;
  const root = document.documentElement;
  const blur = root.getAttribute('data-blur') !== 'false';
  const transparent = root.getAttribute('data-transparent') === 'true';
  const themeLocked = isTransparencyThemeLocked();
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
      blurLevel: state.blurLevel,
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
  notifyPopupState();
}

/**
 * Keeps `#theme-toggle` always visible, sets `data-theme-locked` on `:root`,
 * and disables/mutes the button when locked (>= 90% transparency or active wallpaper).
 * @param {boolean} [locked]
 * @param {boolean} [_deferButtonHide]
 * @returns {boolean}
 */
export function syncThemeLockUi(locked, _deferButtonHide = false) {
  const transparencyLocked = isTransparencyThemeLocked();
  const wallpaperLocked = isWallpaperThemeLocked();
  const isLocked = typeof locked === 'boolean'
    ? (locked || wallpaperLocked)
    : (transparencyLocked || wallpaperLocked);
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
    if (!isLocked) {
      btn.title = 'Εναλλαγή θέματος (Alt+T)';
    } else if (wallpaperLocked && !transparencyLocked) {
      btn.title = 'Εναλλαγή θέματος — Κλειδωμένο (αυτόματο θέμα από την ταπετσαρία)';
    } else {
      btn.title = 'Εναλλαγή θέματος — Κλειδωμένο (αυτόματο θέμα στο 90%–100%)';
    }
  }
  return isLocked;
}

let lastLuminancePayload = null;
let lastPixelSampleAt = 0;
let wallpaperAdaptiveState = {
  active: false,
  enabled: true,
  avgLum: 0.5,
  dim: 0,
  prevPolarity: null,
};

function applyPolarityDom(polarity) {
  const root = document.documentElement;
  if (polarity === 'dark' || polarity === 'light') {
    const targetTheme = polarity === 'dark' ? 'light' : 'dark';
    const curPol = root.getAttribute('data-adaptive-ink');
    const curTheme = root.getAttribute('data-theme');
    if (curPol !== polarity) root.setAttribute('data-adaptive-ink', polarity);
    if (curTheme !== targetTheme) applyDomTheme(targetTheme);
  } else {
    if (root.hasAttribute('data-adaptive-ink')) {
      root.removeAttribute('data-adaptive-ink');
    }
    const targetManual = state.manualTheme || DEFAULTS.theme;
    if (!isThemeLocked() && root.getAttribute('data-theme') !== targetManual) {
      applyDomTheme(targetManual);
    }
  }
}

/**
 * Updates live custom-wallpaper luminance state and synchronizes adaptive ink + theme surface.
 * Below 90% transparency, wallpaper luminance controls character polarity.
 * At 90%–100% transparency, backdrop luminance behind the panel takes precedence.
 * @param {{ active?: boolean, enabled?: boolean, avgLum?: number, dim?: number }} [next]
 * @returns {'dark'|'light'|null}
 */
export function setWallpaperAdaptiveState(next = {}) {
  const wasActive = wallpaperAdaptiveState.active;
  wallpaperAdaptiveState = {
    active: Boolean(next.active),
    enabled: next.enabled !== false,
    avgLum: clamp(Number(next.avgLum ?? wallpaperAdaptiveState.avgLum ?? 0.5), 0, 1),
    dim: clamp(Number(next.dim ?? wallpaperAdaptiveState.dim ?? 0), 0, 100),
    prevPolarity: next.active ? wallpaperAdaptiveState.prevPolarity : null,
  };
  syncThemeLockUi(isThemeLocked(), false);

  if (isTransparencyThemeLocked()) {
    wallpaperAdaptiveState.prevPolarity = null;
    if (lastLuminancePayload) {
      applyAdaptiveInk(lastLuminancePayload);
    }
    return null;
  }

  if (wallpaperAdaptiveState.active) {
    const polarity = computeWallpaperAdaptivePolarity({
      avgLum: wallpaperAdaptiveState.avgLum,
      dim: wallpaperAdaptiveState.dim,
      transparencyLevel: state.transparencyLevel,
      enabled: wallpaperAdaptiveState.enabled,
      prevPolarity: wallpaperAdaptiveState.prevPolarity,
    });
    wallpaperAdaptiveState.prevPolarity = polarity;
    applyPolarityDom(polarity);
    return polarity;
  }

  if (wasActive) {
    applyPolarityDom(null);
  }
  return null;
}

/**
 * Returns whether wallpaper luminance is currently driving adaptive ink/theme polarity.
 * @returns {boolean}
 */
export function isWallpaperAdaptiveActive() {
  return Boolean(!isTransparencyThemeLocked() && wallpaperAdaptiveState.active);
}

/**
 * Re-applies active wallpaper adaptive polarity & theme surface without altering manualTheme.
 * @returns {'dark'|'light'|null}
 */
export function reapplyWallpaperAdaptive() {
  if (!isWallpaperAdaptiveActive()) return null;
  const wpPolarity = computeWallpaperAdaptivePolarity({
    avgLum: wallpaperAdaptiveState.avgLum,
    dim: wallpaperAdaptiveState.dim,
    transparencyLevel: state.transparencyLevel,
    enabled: wallpaperAdaptiveState.enabled,
    prevPolarity: wallpaperAdaptiveState.prevPolarity,
  });
  wallpaperAdaptiveState.prevPolarity = wpPolarity;
  applyPolarityDom(wpPolarity);
  return wpPolarity;
}

/**
 * Applies adaptive ink contrast AND automatic Dark/Light theme switching at >= 90% transparency
 * (using what lies behind the panel) or below 90% when an active wallpaper drives adaptive contrast.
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

  if (!isTransparencyThemeLocked() && wallpaperAdaptiveState.active) {
    const wpPolarity = computeWallpaperAdaptivePolarity({
      avgLum: wallpaperAdaptiveState.avgLum,
      dim: wallpaperAdaptiveState.dim,
      transparencyLevel: state.transparencyLevel,
      enabled: wallpaperAdaptiveState.enabled,
      prevPolarity: wallpaperAdaptiveState.prevPolarity,
    });
    wallpaperAdaptiveState.prevPolarity = wpPolarity;
    applyPolarityDom(wpPolarity);
    return;
  }

  const canAuto = isTransparent && isTransparencyThemeLocked();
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
 * At >= 90%, switches from wallpaper-driven ink to backdrop-driven ink.
 * @param {number} level
 * @returns {void}
 */
export function onTransparencyLevelChange(level) {
  const prevTranspLocked = isTransparencyThemeLocked(state.transparencyLevel);
  state.transparencyLevel = level;
  const locked = isTransparencyThemeLocked(level);
  syncThemeLockUi(isThemeLocked(level), false);

  if (!locked) {
    lastLuminancePayload = null;
    lastPixelSampleAt = 0;
    if (wallpaperAdaptiveState.active) {
      const wpPolarity = computeWallpaperAdaptivePolarity({
        avgLum: wallpaperAdaptiveState.avgLum,
        dim: wallpaperAdaptiveState.dim,
        transparencyLevel: level,
        enabled: wallpaperAdaptiveState.enabled,
        prevPolarity: wallpaperAdaptiveState.prevPolarity,
      });
      wallpaperAdaptiveState.prevPolarity = wpPolarity;
      applyPolarityDom(wpPolarity);
      return;
    }
    document.documentElement.removeAttribute('data-adaptive-ink');
    if (prevTranspLocked || document.documentElement.getAttribute('data-theme') !== state.manualTheme) {
      applyDomTheme(state.manualTheme || DEFAULTS.theme);
    }
    return;
  }

  wallpaperAdaptiveState.prevPolarity = null;
  if (lastLuminancePayload) {
    applyAdaptiveInk(lastLuminancePayload);
  } else if (!prevTranspLocked && document.documentElement.hasAttribute('data-adaptive-ink')) {
    document.documentElement.removeAttribute('data-adaptive-ink');
  }
}
