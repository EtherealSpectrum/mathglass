import { state } from './state.js';
import { isTransparencyThemeLocked, applyAdaptiveInk } from './adaptive-theme.js';

const LOW_THRESH = 0.45;
const HIGH_THRESH = 0.55;

function clampByte(n) {
  return Math.max(0, Math.min(255, n));
}

function unblendChannel(measured, panelChannel, panelAlpha) {
  const a = Math.max(0, Math.min(1, Number(panelAlpha) || 0));
  if (a <= 0 || a >= 0.88) return clampByte(measured);
  return clampByte((measured - a * panelChannel) / (1 - a));
}

/**
 * Resolves `'light'` or `'dark'` adaptive ink with 0.45..0.55 hysteresis.
 * @param {number|null} lum
 * @param {'light'|'dark'|null} [prev]
 * @returns {'light'|'dark'}
 */
export function resolveExtPolarity(lum, prev = null) {
  if (!Number.isFinite(lum)) return prev || 'light';
  if (lum >= HIGH_THRESH) return 'dark';
  if (lum <= LOW_THRESH) return 'light';
  if (prev === 'dark' || prev === 'light') return prev;
  return lum >= 0.5 ? 'dark' : 'light';
}

/**
 * Creates a temporal polarity stabilizer that settles immediately on the first sample,
 * then locks with wider hysteresis (0.40..0.60), consecutive confirmation frames for borderline
 * luminance, a short post-switch cooldown, and optional instant switching on decisive dark/light jumps.
 *
 * @param {{ confirmCount?: number, cooldownMs?: number, lowThresh?: number, highThresh?: number, strongLowThresh?: number|null, strongHighThresh?: number|null }} [opts]
 */
export function createPolarityStabilizer(opts = {}) {
  const confirmCount = Math.max(1, Number(opts.confirmCount) || 2);
  const cooldownMs = Math.max(0, Number.isFinite(Number(opts.cooldownMs)) ? Number(opts.cooldownMs) : 650);
  const lowThresh = Number.isFinite(Number(opts.lowThresh)) ? Number(opts.lowThresh) : 0.40;
  const highThresh = Number.isFinite(Number(opts.highThresh)) ? Number(opts.highThresh) : 0.60;
  const strongLowThresh = opts.strongLowThresh !== undefined && opts.strongLowThresh !== null && Number.isFinite(Number(opts.strongLowThresh))
    ? Number(opts.strongLowThresh)
    : null;
  const strongHighThresh = opts.strongHighThresh !== undefined && opts.strongHighThresh !== null && Number.isFinite(Number(opts.strongHighThresh))
    ? Number(opts.strongHighThresh)
    : null;

  let settled = null;
  let pending = null;
  let streak = 0;
  let lastSwitchAt = 0;

  return {
    update(lum, now = Date.now()) {
      if (!Number.isFinite(lum)) return settled || 'light';
      if (settled === null) {
        settled = resolveExtPolarity(lum, null);
        pending = null;
        streak = 0;
        lastSwitchAt = now;
        return settled;
      }

      let candidate = settled;
      if (settled === 'light' && lum >= highThresh) candidate = 'dark';
      else if (settled === 'dark' && lum <= lowThresh) candidate = 'light';

      if (candidate === settled) {
        pending = null;
        streak = 0;
        return settled;
      }

      if (now - lastSwitchAt < cooldownMs) {
        pending = null;
        streak = 0;
        return settled;
      }

      const isDecisive = (candidate === 'dark' && strongHighThresh !== null && lum >= strongHighThresh) ||
        (candidate === 'light' && strongLowThresh !== null && lum <= strongLowThresh);

      if (isDecisive) {
        settled = candidate;
        pending = null;
        streak = 0;
        lastSwitchAt = now;
        return settled;
      }

      if (pending === candidate) streak += 1;
      else {
        pending = candidate;
        streak = 1;
      }

      if (streak >= confirmCount) {
        settled = candidate;
        pending = null;
        streak = 0;
        lastSwitchAt = now;
      }
      return settled;
    },
    getPolarity() {
      return settled;
    },
    reset() {
      settled = null;
      pending = null;
      streak = 0;
      lastSwitchAt = 0;
    },
  };
}

/**
 * Computes unblended median luminance over a downsampled RGBA pixel buffer.
 * @param {Uint8ClampedArray|Uint8Array} rgba
 * @param {number} width
 * @param {number} height
 * @param {{ panelAlpha?: number, panelRgb?: [number, number, number] }} [opts]
 * @returns {number|null}
 */
export function analyzeExtRgbaLuminance(rgba, width, height, opts = {}) {
  if (!rgba || width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  const panelAlpha = Number.isFinite(Number(opts.panelAlpha)) ? Math.max(0, Math.min(1, Number(opts.panelAlpha))) : 0;
  const pr = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[0]) || 0 : 28;
  const pg = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[1]) || 0 : 31;
  const pb = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[2]) || 0 : 38;
  const samples = [];
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    const r = unblendChannel(rgba[idx], pr, panelAlpha);
    const g = unblendChannel(rgba[idx + 1], pg, panelAlpha);
    const b = unblendChannel(rgba[idx + 2], pb, panelAlpha);
    samples.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  }
  if (!samples.length) return null;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

/**
 * Starts pixel-accurate background sampling via captureVisibleTab inside the Web Extension floating iframe.
 * @param {AbortSignal} sig
 * @returns {{ updateHostRect: (d: object) => void, nudge: () => void }}
 */
export function createExtBackdropSampler(sig) {
  let hostRect = null;
  const stabilizer = createPolarityStabilizer({
    confirmCount: 1,
    cooldownMs: 0,
    lowThresh: 0.42,
    highThresh: 0.58,
    strongLowThresh: 0.42,
    strongHighThresh: 0.58,
  });
  let timer = null;
  let inFlight = false;
  let lastAttemptAt = 0;
  let canvas = null;
  let ctx = null;

  const isExtIframe = typeof window !== 'undefined' && window.parent !== window &&
    (location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:');

  function getRuntime() {
    if (typeof browser !== 'undefined' && browser.runtime?.sendMessage) return browser.runtime;
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) return chrome.runtime;
    return null;
  }

  function clearTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function decodeAndSample(dataUrl) {
    return new Promise(resolve => {
      if (!dataUrl || !hostRect || hostRect.width < 40 || hostRect.height < 60) { resolve(null); return; }
      const img = new Image();
      img.onload = () => {
        try {
          const vw = Math.max(1, hostRect.vw || window.innerWidth || img.naturalWidth);
          const vh = Math.max(1, hostRect.vh || window.innerHeight || img.naturalHeight);
          const sxScale = img.naturalWidth / vw;
          const syScale = img.naturalHeight / vh;
          const sx = Math.max(0, (hostRect.left + hostRect.width * 0.08) * sxScale);
          const sw = Math.max(8, hostRect.width * 0.84 * sxScale);
          const topPad = Math.max(48, hostRect.height * 0.24);
          const botPad = Math.min(hostRect.height * 0.30, 124);
          const sy = Math.max(0, (hostRect.top + topPad) * syScale);
          const sh = Math.max(16, (hostRect.height - topPad - botPad) * syScale);
          if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.width = 24;
            canvas.height = 16;
            ctx = canvas.getContext('2d', { willReadFrequently: true });
          }
          if (!ctx) { resolve(null); return; }
          ctx.clearRect(0, 0, 24, 16);
          ctx.drawImage(img, sx, sy, Math.min(sw, img.naturalWidth - sx), Math.min(sh, img.naturalHeight - sy), 0, 0, 24, 16);
          const data = ctx.getImageData(0, 0, 24, 16).data;
          const level = Number(state.transparencyLevel) || 0;
          const panelAlpha = level > 0 ? Math.max(0, Math.min(1, 1 - level / 100)) : 1;
          const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
          const panelRgb = theme === 'light' ? [245, 246, 248] : [28, 31, 38];
          resolve(analyzeExtRgbaLuminance(data, 24, 16, { panelAlpha, panelRgb }));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function sampleOnce(forceImmediate = false) {
    if (!isExtIframe || !isTransparencyThemeLocked() || !hostRect || hostRect.minimized || inFlight) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    const minGap = forceImmediate ? 0 : 90;
    if (now - lastAttemptAt < minGap) return;
    const rt = getRuntime();
    if (!rt) return;
    inFlight = true;
    lastAttemptAt = now;
    try {
      const resp = await new Promise(resolve => {
        try {
          const p = rt.sendMessage({ action: 'latex-capture-visible-tab', force: Boolean(forceImmediate) }, r => resolve(r || null));
          if (p && typeof p.then === 'function') p.then(resolve, () => resolve(null));
        } catch {
          resolve(null);
        }
      });
      if (!resp?.ok || !resp.dataUrl || !isTransparencyThemeLocked()) {
        if (resp?.reason === 'capture-unsupported') {
          try {
            window.parent.postMessage({ type: 'latex-panel-ext-polarity', active: false, supported: false }, '*');
          } catch { }
        }
        return;
      }
      if (resp.cached && stabilizer.getPolarity() !== null && !forceImmediate) return;
      const lum = await decodeAndSample(resp.dataUrl);
      if (lum === null || !isTransparencyThemeLocked()) return;
      const polarity = stabilizer.update(lum, Date.now());
      applyAdaptiveInk({ active: true, polarity, luminance: lum, source: 'pixel' });
      try {
        window.parent.postMessage({ type: 'latex-panel-ext-polarity', active: true, polarity, luminance: lum }, '*');
      } catch { }
    } finally {
      inFlight = false;
    }
  }

  function syncLoop() {
    if (isExtIframe && isTransparencyThemeLocked() && hostRect && !hostRect.minimized) {
      if (!timer) timer = setInterval(() => { void sampleOnce(false); }, 110);
    } else {
      clearTimer();
      stabilizer.reset();
    }
  }

  sig?.addEventListener('abort', clearTimer, { once: true });

  return {
    updateHostRect(d) {
      if (!d?.rect) return;
      const prev = hostRect;
      hostRect = { ...d.rect, minimized: Boolean(d.minimized) };
      syncLoop();
      const movedOrResized = !prev ||
        prev.minimized !== hostRect.minimized ||
        Math.abs(prev.left - hostRect.left) > 2 ||
        Math.abs(prev.top - hostRect.top) > 2 ||
        Math.abs(prev.width - hostRect.width) > 2 ||
        Math.abs(prev.height - hostRect.height) > 2;
      if (isTransparencyThemeLocked() && !hostRect.minimized && (stabilizer.getPolarity() === null || movedOrResized)) {
        void sampleOnce(true);
      }
    },
    nudge(immediate = false) {
      syncLoop();
      if (isTransparencyThemeLocked()) void sampleOnce(Boolean(immediate) || stabilizer.getPolarity() === null);
    },
  };
}
