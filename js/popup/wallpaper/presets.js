import { DEFAULTS } from '../../core/constants.js';
import { clamp } from '../../core/dom.js';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;
const VALID_FITS = ['cover', 'contain', 'fill', 'none'];
export const MAX_SAVED_WALLPAPERS = 6;

export const BUILTIN_WALLPAPERS = [
  {
    id: 'preset-drop-green',
    name: 'Σταγόνα νερού (Πράσινο)',
    artist: 'Quadronet_Webdesign',
    src: 'assets/wallpapers/drop-green.jpg',
    creditUrl: 'https://pixabay.com/photos/drop-splash-impact-ripples-water-1004250/',
    avgLum: 0.62,
    width: 1920,
    height: 1280,
    isPreset: true,
  },
  {
    id: 'preset-waterdrop-blue',
    name: 'Κυματισμός νερού (Μπλε)',
    artist: 'sulox32',
    src: 'assets/wallpapers/waterdrop-blue.jpg',
    creditUrl: 'https://pixabay.com/photos/waterdrop-moment-water-pool-waves-2256201/',
    avgLum: 0.36,
    width: 1920,
    height: 1280,
    isPreset: true,
  },
  {
    id: 'preset-field-sunset-kite',
    name: 'Ηλιοβασίλεμα & χαρταετός',
    artist: 'xuanduongvan87',
    src: 'assets/wallpapers/field-sunset-kite.jpg',
    creditUrl: 'https://pixabay.com/photos/field-child-bike-kite-sunset-fun-6558125/',
    avgLum: 0.28,
    width: 1920,
    height: 1280,
    isPreset: true,
  },
  {
    id: 'preset-motocross-sunset',
    name: 'Μοτοκρός στο ηλιοβασίλεμα',
    artist: 'ShiftGraphiX',
    src: 'assets/wallpapers/motocross-sunset.jpg',
    creditUrl: 'https://pixabay.com/photos/sunset-silhouette-bike-sky-3102709/',
    avgLum: 0.32,
    width: 1920,
    height: 1280,
    isPreset: true,
  },
  {
    id: 'preset-rose-drops',
    name: 'Κόκκινο τριαντάφυλλο',
    artist: 'AliceKeyStudio',
    src: 'assets/wallpapers/rose-drops.jpg',
    creditUrl: 'https://pixabay.com/photos/rose-flower-dew-dewdrops-droplets-1642970/',
    avgLum: 0.14,
    width: 1920,
    height: 1319,
    isPreset: true,
  },
];

export const wpState = {
  activeId: DEFAULTS.wallpaperActiveId,
  fit: DEFAULTS.wallpaperFit,
  dim: DEFAULTS.wallpaperDim,
  blur: DEFAULTS.wallpaperBlur,
  adaptiveInk: DEFAULTS.wallpaperAdaptiveInk,
  statusMsg: '',
  statusIsError: false,
};

let customWallpapers = [];
const wpUrlMap = new Map();

export function getCustomWallpapers() {
  return customWallpapers;
}

export function setCustomWallpapers(next) {
  customWallpapers = Array.isArray(next) ? next : [];
}

export function isInlineEmbedded() {
  if (typeof document === 'undefined' || typeof location === 'undefined') return false;
  return document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search);
}

export function isHttpServerMode() {
  return (
    typeof location !== 'undefined' &&
    (location.protocol === 'http:' || location.protocol === 'https:') &&
    typeof fetch === 'function'
  );
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isAcceptedImageFile(file) {
  if (!file || typeof file !== 'object') return false;
  const type = String(file.type || '').toLowerCase();
  if (type.startsWith('image/')) return true;
  return IMAGE_EXT_RE.test(String(file.name || ''));
}

export function normalizeFitMode(fit) {
  return VALID_FITS.includes(fit) ? fit : DEFAULTS.wallpaperFit;
}

export function normalizeDim(dim) {
  const n = Math.round(Number(dim));
  if (!Number.isFinite(n)) return DEFAULTS.wallpaperDim;
  return clamp(n, 0, 85);
}

export function normalizeWpBlur(blur) {
  const n = Math.round(Number(blur));
  if (!Number.isFinite(n)) return DEFAULTS.wallpaperBlur;
  return clamp(n, 0, 24);
}

/**
 * Computes average perceptual luminance [0, 1] from an RGBA pixel buffer.
 * Transparent pixels composite over mid-neutral (0.5).
 * @param {Uint8ClampedArray | Array<number>} rgba
 * @returns {number}
 */
export function computeLuminanceFromRgba(rgba) {
  if (!rgba || rgba.length < 4) return 0.5;
  const count = Math.floor(rgba.length / 4);
  if (count <= 0) return 0.5;
  let sum = 0;
  for (let i = 0; i < count * 4; i += 4) {
    const a = (rgba[i + 3] ?? 255) / 255;
    const r = ((rgba[i] ?? 0) / 255) * a + 0.5 * (1 - a);
    const g = ((rgba[i + 1] ?? 0) / 255) * a + 0.5 * (1 - a);
    const b = ((rgba[i + 2] ?? 0) / 255) * a + 0.5 * (1 - a);
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return clamp(sum / count, 0, 1);
}

export function getAllWallpapers() {
  return [...customWallpapers, ...BUILTIN_WALLPAPERS];
}

export function getActiveRecord() {
  if (!wpState.activeId) return null;
  return getAllWallpapers().find(w => w.id === wpState.activeId) || null;
}

function resolvePresetSrc(record) {
  const clean = String(record?.src || '').replace(/^\/+/, '');
  if (!clean) return '';
  if (typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:')) {
    return `/${clean}`;
  }
  return clean;
}

export function getWallpaperUrl(record) {
  if (!record?.id) return '';
  if (record.isPreset) return resolvePresetSrc(record);
  if (record.url) return record.url;
  if (wpUrlMap.has(record.id)) return wpUrlMap.get(record.id);
  if (record.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(record.blob);
    wpUrlMap.set(record.id, url);
    return url;
  }
  return '';
}

export function revokeWallpaperUrl(id) {
  const url = wpUrlMap.get(id);
  if (url) {
    try { URL.revokeObjectURL(url); } catch { }
    wpUrlMap.delete(id);
  }
}

export function revokeAllWallpaperUrls() {
  for (const id of Array.from(wpUrlMap.keys())) {
    revokeWallpaperUrl(id);
  }
}

export async function analyzeImageBlob(blob) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { avgLum: 0.5, width: 0, height: 0 };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { avgLum: 0.5, width: w, height: h };
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    const avgLum = computeLuminanceFromRgba(data);
    return { avgLum, width: w, height: h };
  } catch {
    return { avgLum: 0.5, width: 0, height: 0 };
  } finally {
    try { URL.revokeObjectURL(url); } catch { }
  }
}

export function analyzeLoadedImageElement(img) {
  if (typeof document === 'undefined' || !img) return null;
  try {
    const size = 48;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const data = ctx.getImageData(0, 0, size, size).data;
    return computeLuminanceFromRgba(data);
  } catch {
    return null;
  }
}

export async function uploadWallpaperToServer(file, cleanName, metrics) {
  if (!isHttpServerMode()) return null;
  try {
    const res = await fetch('/api/assets/wallpapers', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'wallpaper.png'),
        'X-Wallpaper-Name': encodeURIComponent(cleanName || 'Ταπετσαρία'),
        'X-Wallpaper-Lum': String(metrics?.avgLum ?? 0.5),
        'X-Wallpaper-Width': String(metrics?.width ?? 0),
        'X-Wallpaper-Height': String(metrics?.height ?? 0),
      },
      body: file,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.item ? { ...data.item, storedOnServer: true } : null;
  } catch {
    return null;
  }
}

export async function fetchServerWallpapers() {
  if (!isHttpServerMode()) return null;
  try {
    const res = await fetch('/api/assets/wallpapers');
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data?.items)) return [];
    return data.items.map(item => ({ ...item, storedOnServer: true }));
  } catch {
    return null;
  }
}
