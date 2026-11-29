import { state } from './state.js';
import { isThemeLocked, applyAdaptiveInk } from './adaptive-theme.js';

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
  let lastPolarity = null;
  let timer = null;
  let inFlight = false;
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
          const topPad = Math.max(46, hostRect.height * 0.24);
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

  async function sampleOnce() {
    if (!isExtIframe || !isThemeLocked() || !hostRect || hostRect.minimized || inFlight) return;
    const rt = getRuntime();
    if (!rt) return;
    inFlight = true;
    try {
      const resp = await new Promise(resolve => {
        try {
          const p = rt.sendMessage({ action: 'latex-capture-visible-tab' }, r => resolve(r || null));
          if (p && typeof p.then === 'function') p.then(resolve, () => resolve(null));
        } catch {
          resolve(null);
        }
      });
      if (!resp?.ok || !resp.dataUrl || !isThemeLocked()) return;
      const lum = await decodeAndSample(resp.dataUrl);
      if (lum === null || !isThemeLocked()) return;
      const polarity = resolveExtPolarity(lum, lastPolarity);
      lastPolarity = polarity;
      applyAdaptiveInk({ active: true, polarity, luminance: lum, source: 'pixel' });
      try {
        window.parent.postMessage({ type: 'latex-panel-ext-polarity', active: true, polarity, luminance: lum }, '*');
      } catch { }
    } finally {
      inFlight = false;
    }
  }

  function syncLoop() {
    if (isExtIframe && isThemeLocked() && hostRect && !hostRect.minimized) {
      if (!timer) timer = setInterval(() => { void sampleOnce(); }, 780);
    } else {
      clearTimer();
      lastPolarity = null;
    }
  }

  sig?.addEventListener('abort', clearTimer, { once: true });

  return {
    updateHostRect(d) {
      if (!d?.rect) return;
      hostRect = { ...d.rect, minimized: Boolean(d.minimized) };
      syncLoop();
      if (isThemeLocked() && !hostRect.minimized) void sampleOnce();
    },
    nudge() {
      syncLoop();
      if (isThemeLocked()) void sampleOnce();
    },
  };
}
