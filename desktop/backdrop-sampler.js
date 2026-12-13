const DEFAULT_LOW_THRESH = 0.45;
const DEFAULT_HIGH_THRESH = 0.55;

function clampByte(n) {
  return Math.max(0, Math.min(255, n));
}

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

/**
 * Recovers original background channel behind a translucent panel overlay.
 * Compositor model: measured = alpha * panel + (1 - alpha) * background.
 *
 * @param {number} measured
 * @param {number} panelChannel
 * @param {number} panelAlpha
 * @returns {number}
 */
function unblendChannel(measured, panelChannel, panelAlpha) {
  const a = clamp01(Number(panelAlpha) || 0);
  if (a <= 0 || a >= 0.88) return clampByte(measured);
  return clampByte((measured - a * panelChannel) / (1 - a));
}

/**
 * Computes perceived relative luminance in [0, 1] from 8-bit RGB channels.
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
function computePixelLuminance(r, g, b) {
  return clamp01((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
}

/**
 * Computes median luminance of a BGRA bitmap inside `cropRect` (excluding edges & UI margins).
 * Median naturally filters thin foreground text strokes so `setContentProtection` is unnecessary.
 *
 * @param {Uint8Array|Buffer} bitmap - NativeImage BGRA pixel buffer.
 * @param {number} imgW
 * @param {number} imgH
 * @param {{ x: number, y: number, width: number, height: number }} cropRect
 * @param {{ panelAlpha?: number, panelRgb?: [number, number, number], cols?: number, rows?: number }} [opts]
 * @returns {number|null}
 */
function analyzeBgraRegionLuminance(bitmap, imgW, imgH, cropRect, opts = {}) {
  if (!bitmap || imgW <= 0 || imgH <= 0 || !cropRect) return null;
  const x0 = Math.max(0, Math.floor(cropRect.x));
  const y0 = Math.max(0, Math.floor(cropRect.y));
  const x1 = Math.min(imgW, Math.ceil(cropRect.x + cropRect.width));
  const y1 = Math.min(imgH, Math.ceil(cropRect.y + cropRect.height));
  const rw = x1 - x0;
  const rh = y1 - y0;
  if (rw < 4 || rh < 4 || bitmap.length < imgW * imgH * 4) return null;

  const panelAlpha = Number.isFinite(Number(opts.panelAlpha)) ? clamp01(Number(opts.panelAlpha)) : 0;
  const pr = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[0]) || 0 : 0;
  const pg = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[1]) || 0 : 0;
  const pb = Array.isArray(opts.panelRgb) ? Number(opts.panelRgb[2]) || 0 : 0;

  // Sample inner region (skip top 14% header bar and bottom 8% margin)
  const sampleLeft = x0 + Math.floor(rw * 0.08);
  const sampleRight = x1 - Math.floor(rw * 0.08);
  const sampleTop = y0 + Math.floor(rh * 0.14);
  const sampleBottom = y1 - Math.floor(rh * 0.08);
  const sw = Math.max(1, sampleRight - sampleLeft);
  const sh = Math.max(1, sampleBottom - sampleTop);

  const cols = Math.min(opts.cols || 18, sw);
  const rows = Math.min(opts.rows || 12, sh);
  const samples = [];

  for (let r = 0; r < rows; r++) {
    const py = Math.min(imgH - 1, sampleTop + Math.floor(((r + 0.5) * sh) / rows));
    for (let c = 0; c < cols; c++) {
      const px = Math.min(imgW - 1, sampleLeft + Math.floor(((c + 0.5) * sw) / cols));
      const idx = (py * imgW + px) * 4;
      const b = unblendChannel(bitmap[idx], pb, panelAlpha);
      const g = unblendChannel(bitmap[idx + 1], pg, panelAlpha);
      const red = unblendChannel(bitmap[idx + 2], pr, panelAlpha);
      samples.push(computePixelLuminance(red, g, b));
    }
  }

  if (samples.length === 0) return null;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)];
}

/**
 * Resolves `'light'` or `'dark'` adaptive ink with Schmitt-trigger hysteresis
 * (`0.45..0.55`) to prevent flickering over mid-gray wallpapers.
 *
 * @param {number|null} luminance
 * @param {'light'|'dark'|null} [prevPolarity]
 * @returns {'light'|'dark'}
 */
function resolveAdaptiveInkPolarity(luminance, prevPolarity = null) {
  if (!Number.isFinite(luminance)) return prevPolarity || 'light';
  if (luminance >= DEFAULT_HIGH_THRESH) return 'dark';
  if (luminance <= DEFAULT_LOW_THRESH) return 'light';
  if (prevPolarity === 'dark' || prevPolarity === 'light') return prevPolarity;
  return luminance >= 0.5 ? 'dark' : 'light';
}

/**
 * Live desktop screen-capture background sampler for transparent mode.
 *
 * @param {{ desktopCapturer?: object, screen?: object, getWindow: () => object|null }} deps
 */
const SAMPLER_MAX_PANEL_ALPHA = 0.11;

function createBackdropSampler({ desktopCapturer, screen, getWindow }) {
  let config = { transparent: false, enabled: false, panelAlpha: 1, panelRgb: [28, 31, 38] };
  let lastEmittedActive = null;
  let lastEmittedPolarity = null;
  let timer = null;
  let nudgeTimer = null;
  let inFlight = false;
  let lastCaptureAt = 0;
  const MIN_AUTO_CAPTURE_GAP_MS = 280;

  function isSamplingEnabled() {
    return Boolean(config.transparent && config.enabled !== false && config.panelAlpha <= SAMPLER_MAX_PANEL_ALPHA);
  }

  function clearTimers() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; }
  }

  function emit(active, polarity, luminance = null) {
    if (active === lastEmittedActive && polarity === lastEmittedPolarity) return;
    lastEmittedActive = active;
    lastEmittedPolarity = polarity;
    const win = getWindow?.();
    if (!win || win.isDestroyed() || !win.webContents) return;
    try {
      win.webContents.send('mathglass:bg-luminance', { active, polarity, luminance });
    } catch { }
  }

  function getPollIntervalMs() {
    return config.panelAlpha <= 0.25 ? 650 : 1200;
  }

  function scheduleNext() {
    if (timer) clearTimeout(timer);
    if (!isSamplingEnabled()) return;
    timer = setTimeout(() => {
      if (Date.now() - lastCaptureAt < MIN_AUTO_CAPTURE_GAP_MS) {
        scheduleNext();
        return;
      }
      void sampleOnce();
    }, getPollIntervalMs());
  }

  async function sampleOnce() {
    if (!isSamplingEnabled()) {
      emit(false, null, null);
      return;
    }
    if (inFlight) return;
    const win = getWindow?.();
    if (
      !win ||
      win.isDestroyed() ||
      (typeof win.isMinimized === 'function' && win.isMinimized()) ||
      (typeof win.isVisible === 'function' && !win.isVisible())
    ) {
      scheduleNext();
      return;
    }
    if (!desktopCapturer || typeof desktopCapturer.getSources !== 'function' || !screen) return;

    inFlight = true;
    lastCaptureAt = Date.now();
    try {
      const bounds = win.getBounds();
      const display = screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay();
      const db = display?.bounds || { x: 0, y: 0, width: 1280, height: 800 };
      const thumbW = Math.max(120, Math.min(240, Math.round(db.width * 0.125)));
      const thumbH = Math.max(80, Math.min(160, Math.round(db.height * 0.125)));
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: thumbW, height: thumbH },
      });
      if (!Array.isArray(sources) || sources.length === 0) return;

      const source = sources.find(s => String(s.display_id) === String(display.id)) || sources[0];
      const thumb = source?.thumbnail;
      if (!thumb || (typeof thumb.isEmpty === 'function' && thumb.isEmpty())) return;

      const size = thumb.getSize();
      const bitmap = thumb.toBitmap();
      const scaleX = size.width / Math.max(1, db.width);
      const scaleY = size.height / Math.max(1, db.height);
      const cropRect = {
        x: (bounds.x - db.x) * scaleX,
        y: (bounds.y - db.y) * scaleY,
        width: bounds.width * scaleX,
        height: bounds.height * scaleY,
      };
      const lum = analyzeBgraRegionLuminance(bitmap, size.width, size.height, cropRect, {
        panelAlpha: config.panelAlpha,
        panelRgb: config.panelRgb,
      });
      if (lum !== null) {
        const polarity = resolveAdaptiveInkPolarity(lum, lastEmittedPolarity);
        emit(true, polarity, lum);
      }
    } catch {
      // Screen capture can fail transiently if permissions are restricted or display sleeps.
    } finally {
      inFlight = false;
      scheduleNext();
    }
  }

  function updateConfig(next = {}) {
    const wasEnabled = isSamplingEnabled();
    const prevAlpha = config.panelAlpha;
    if (typeof next.transparent === 'boolean') config.transparent = next.transparent;
    if (typeof next.enabled === 'boolean') config.enabled = next.enabled;
    else if (Number.isFinite(Number(next.panelAlpha))) config.enabled = Number(next.panelAlpha) <= SAMPLER_MAX_PANEL_ALPHA;
    if (Number.isFinite(Number(next.panelAlpha))) config.panelAlpha = clamp01(Number(next.panelAlpha));
    if (Array.isArray(next.panelRgb) && next.panelRgb.length >= 3) {
      config.panelRgb = next.panelRgb.slice(0, 3).map(v => clampByte(Number(v) || 0));
    }
    const nowEnabled = isSamplingEnabled();
    if (!nowEnabled) {
      clearTimers();
      emit(false, null, null);
      return;
    }
    if (!wasEnabled || Math.abs(prevAlpha - config.panelAlpha) > 0.005) {
      nudge(0);
    }
  }

  function nudge(delayMs = 0) {
    if (!isSamplingEnabled()) return;
    if (nudgeTimer) {
      clearTimeout(nudgeTimer);
      nudgeTimer = null;
    }
    const elapsed = Date.now() - lastCaptureAt;
    const effectiveDelay = delayMs > 0 ? Math.max(delayMs, Math.max(0, MIN_AUTO_CAPTURE_GAP_MS - elapsed)) : 0;
    if (effectiveDelay <= 0) {
      void sampleOnce();
      return;
    }
    nudgeTimer = setTimeout(() => {
      nudgeTimer = null;
      void sampleOnce();
    }, effectiveDelay);
  }

  function stop() {
    clearTimers();
    lastCaptureAt = 0;
    lastEmittedActive = null;
    lastEmittedPolarity = null;
  }

  return {
    updateConfig,
    nudge,
    sampleOnce,
    stop,
  };
}

module.exports = {
  unblendChannel,
  computePixelLuminance,
  analyzeBgraRegionLuminance,
  resolveAdaptiveInkPolarity,
  createBackdropSampler,
};
