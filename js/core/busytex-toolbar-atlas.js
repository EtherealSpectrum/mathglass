// Pre-rendered BusyTeX (pdfLaTeX) alpha-mask sprite atlas loader & renderer for UI toolbar symbols.

function resolveAtlasAssetUrl(filename) {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.url) {
      return new URL(`../../lib/busytex/${filename}`, import.meta.url).href;
    }
  } catch { }
  const base = (typeof document !== 'undefined' && document.baseURI)
    || (typeof globalThis !== 'undefined' && globalThis.location && globalThis.location.href)
    || '';
  if (base) {
    try {
      return new URL(`lib/busytex/${filename}`, base).href;
    } catch { }
  }
  return `lib/busytex/${filename}`;
}

let atlasManifest = null;
let atlasPngUrl = '';
let loadPromise = null;

function applyAtlasCssVars(manifest, pngUrl) {
  if (typeof document === 'undefined' || !document.documentElement?.style) return;
  if (!manifest || !manifest.width || !manifest.height || !manifest.pxPerEm || !pngUrl) return;
  const pxPerEm = Number(manifest.pxPerEm) || 40;
  const wEm = (manifest.width / pxPerEm).toFixed(4);
  const hEm = (manifest.height / pxPerEm).toFixed(4);
  const safeUrl = String(pngUrl).replace(/"/g, '\\"');
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--mg-bt-atlas-url', `url("${safeUrl}")`);
  rootStyle.setProperty('--mg-bt-atlas-w', `${wEm}em`);
  rootStyle.setProperty('--mg-bt-atlas-h', `${hEm}em`);
}

async function fetchJsonAsset(url) {
  if (typeof fetch === 'function') {
    try {
      const res = await fetch(url);
      if (res && res.ok) {
        return await res.json();
      }
    } catch {
      // Fall through to XHR for file:// origins in Electron/Android if needed
    }
  }
  if (typeof XMLHttpRequest === 'function') {
    return await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.onload = () => {
        if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch (err) {
            reject(err);
          }
        } else {
          reject(new Error(`HTTP ${xhr.status} loading ${url}`));
        }
      };
      xhr.onerror = () => reject(new Error(`Network error loading ${url}`));
      xhr.send();
    });
  }
  throw new Error('Cannot load BusyTeX toolbar atlas JSON in this environment.');
}

async function preloadImageAsset(url) {
  if (typeof Image !== 'function') return;
  await new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(done, done);
      } else {
        done();
      }
    };
    img.onerror = done;
    img.src = url;
    if (img.complete) {
      if (typeof img.decode === 'function') {
        img.decode().then(done, done);
      } else {
        done();
      }
    }
  });
}

export function isBusyTexToolbarAtlasLoaded() {
  return Boolean(atlasManifest && atlasManifest.glyphs && atlasPngUrl);
}

export async function loadBusyTexToolbarAtlas() {
  if (isBusyTexToolbarAtlasLoaded()) {
    applyAtlasCssVars(atlasManifest, atlasPngUrl);
    return atlasManifest;
  }
  if (loadPromise) return loadPromise;

  const jsonUrl = resolveAtlasAssetUrl('toolbar-atlas.json');
  const pngUrl = resolveAtlasAssetUrl('toolbar-atlas.png');

  loadPromise = (async () => {
    const [manifest] = await Promise.all([
      fetchJsonAsset(jsonUrl),
      preloadImageAsset(pngUrl),
    ]);
    if (!manifest || typeof manifest !== 'object' || !manifest.glyphs) {
      throw new Error('Invalid BusyTeX toolbar atlas manifest.');
    }
    atlasManifest = manifest;
    atlasPngUrl = pngUrl;
    applyAtlasCssVars(manifest, pngUrl);
    return manifest;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
}

export function getBusyTexToolbarGlyph(tex, fallbackTex = null) {
  if (!isBusyTexToolbarAtlasLoaded()) return null;
  const glyphs = atlasManifest.glyphs;
  const primary = String(tex ?? '');
  let entry = glyphs[primary];
  if (!entry && fallbackTex !== null && fallbackTex !== undefined) {
    const secondary = String(fallbackTex);
    if (secondary !== primary) entry = glyphs[secondary];
  }
  return Array.isArray(entry) && entry.length >= 5 ? entry : null;
}

export function renderBusyTexAtlasMarkup(tex, fallbackTex = null) {
  const entry = getBusyTexToolbarGlyph(tex, fallbackTex);
  if (!entry) return null;
  const pxPerEm = Number(atlasManifest?.pxPerEm) || 40;
  const [x, y, w, h, depthEm] = entry;
  const wEm = (w / pxPerEm).toFixed(4);
  const hEm = (h / pxPerEm).toFixed(4);
  const xEm = (x / pxPerEm).toFixed(4);
  const yEm = (y / pxPerEm).toFixed(4);
  const vAlign = (-Number(depthEm || 0)).toFixed(4);
  return `<span class="mg-bt-atlas-sym" aria-hidden="true" style="width:${wEm}em;height:${hEm}em;vertical-align:${vAlign}em;--mg-bt-pos:-${xEm}em -${yEm}em;"></span>`;
}

export function setBusyTexToolbarAtlasForTest(manifest, pngUrl = 'lib/busytex/toolbar-atlas.png') {
  atlasManifest = manifest || null;
  atlasPngUrl = manifest ? pngUrl : '';
  loadPromise = null;
  if (manifest) applyAtlasCssVars(manifest, atlasPngUrl);
}
