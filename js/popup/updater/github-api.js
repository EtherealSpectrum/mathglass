export const GITHUB_REPO = 'EtherealSpectrum/mathglass';
export const GITHUB_RELEASE_ENDPOINT = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;

/**
 * Ensures a URL is strictly HTTPS (rejects insecure HTTP or arbitrary schemes).
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function ensureHttpsUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || ''));
  if (parsed.protocol !== 'https:') {
    throw new Error(`Απορρίφθηκε μη ασφαλές πρωτόκολλο (${parsed.protocol}) — απαιτείται HTTPS.`);
  }
  return parsed.toString();
}

/**
 * Detects the active runtime platform bucket for selecting GitHub release assets.
 *
 * @param {{ isDesktop?: boolean, isPortable?: boolean, isMobile?: boolean, isAndroid?: boolean }} [env]
 * @returns {'desktop-exe' | 'desktop-zip' | 'android-apk' | 'extension-zip'}
 */
export function detectRuntimePlatform(env = {}) {
  if (env.isDesktop) {
    return env.isPortable ? 'desktop-zip' : 'desktop-exe';
  }
  if (env.isMobile || env.isAndroid) {
    return 'android-apk';
  }
  return 'extension-zip';
}

/**
 * Selects the matching HTTPS release asset for the active MathGlass platform.
 *
 * @param {{ assets?: Array<{ name: string, browser_download_url: string, size?: number }> }} release
 * @param {'desktop-exe' | 'desktop-zip' | 'android-apk' | 'extension-zip'} [platform]
 * @returns {{ name: string, url: string, size: number, platform: string } | null}
 */
export function selectReleaseAsset(release, platform = 'extension-zip', osPlatform = 'win32') {
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const winPatterns = {
    'desktop-exe': [
      /^MathGlass-Desktop-.*-win-x64\.exe$/i,
      /Desktop.*\.exe$/i,
      /^MathGlass-Desktop-.*-win-x64\.zip$/i,
      /Desktop.*\.zip$/i,
    ],
    'desktop-zip': [
      /^MathGlass-Desktop-.*-win-x64\.zip$/i,
      /Desktop.*\.zip$/i,
      /^MathGlass-Desktop-.*-win-x64\.exe$/i,
      /Desktop.*\.exe$/i,
    ],
  };
  const macPatterns = [
    /^MathGlass-Desktop-.*-mac-.*\.zip$/i,
    /Desktop.*mac.*\.zip$/i,
    /^MathGlass-Desktop-.*-mac-.*\.dmg$/i,
    /Desktop.*\.dmg$/i,
  ];
  const linuxPatterns = [
    /^MathGlass-Desktop-.*-linux-.*\.AppImage$/i,
    /Desktop.*\.AppImage$/i,
    /^MathGlass-Desktop-.*-linux-.*\.zip$/i,
    /Desktop.*linux.*\.zip$/i,
    /^MathGlass-Desktop-.*-linux-.*\.deb$/i,
  ];
  const patterns = {
    'desktop-exe': osPlatform === 'darwin' ? macPatterns : (osPlatform === 'linux' ? linuxPatterns : winPatterns['desktop-exe']),
    'desktop-zip': osPlatform === 'darwin' ? macPatterns : (osPlatform === 'linux' ? linuxPatterns : winPatterns['desktop-zip']),
    'android-apk': [
      /^MathGlass-Android-.*-universal\.apk$/i,
      /^MathGlass-Android-.*\.apk$/i,
      /Android.*\.apk$/i,
    ],
    'extension-zip': [
      /^MathGlass-Web-Extension-.*\.zip$/i,
      /Web-Extension.*\.zip$/i,
    ],
  };

  const candidates = patterns[platform] || patterns['extension-zip'];
  for (const re of candidates) {
    const match = assets.find(a => a && typeof a.name === 'string' && re.test(a.name) && a.browser_download_url);
    if (match) {
      return {
        name: match.name,
        url: ensureHttpsUrl(match.browser_download_url),
        size: Number(match.size) || 0,
        platform,
      };
    }
  }
  return null;
}

/**
 * Extracts an expected SHA-256 hex digest for a given release asset from a GitHub release markdown body.
 * Supports formats like `<64-hex>  AssetName`, `AssetName: sha256:<64-hex>`, or standalone `SHA256: <64-hex>`.
 *
 * @param {string} releaseBody
 * @param {string} assetName
 * @returns {string | null}
 */
export function extractSha256ForAsset(releaseBody, assetName) {
  const body = String(releaseBody || '');
  if (!body) return null;
  const escapedName = String(assetName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (escapedName) {
    const lineFirst = new RegExp(`([a-f0-9]{64})\\s+\\*?${escapedName}`, 'i');
    const m1 = body.match(lineFirst);
    if (m1) return m1[1].toLowerCase();

    const nameFirst = new RegExp(`${escapedName}[^\\n]*?([a-f0-9]{64})`, 'i');
    const m2 = body.match(nameFirst);
    if (m2) return m2[1].toLowerCase();
  }
  const generic = body.match(/sha-?256\s*[:=]\s*`?([a-f0-9]{64})`?/i);
  return generic ? generic[1].toLowerCase() : null;
}

/**
 * Fetches latest release metadata from GitHub Releases REST API over HTTPS.
 *
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ version: string, tagName: string, name: string, notes: string, htmlUrl: string, assets: Array<object> }>}
 */
export async function fetchLatestRelease(options = {}) {
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') throw new Error('Δεν βρέθηκε υποστήριξη δικτύου (fetch).');

  const url = ensureHttpsUrl(GITHUB_RELEASE_ENDPOINT);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 8000);
  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const tagName = String(data.tag_name || '').trim();
    const version = tagName.replace(/^v/i, '');
    return {
      version,
      tagName: tagName || `v${version}`,
      name: String(data.name || tagName || ''),
      notes: String(data.body || ''),
      htmlUrl: ensureHttpsUrl(data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`),
      assets: Array.isArray(data.assets) ? data.assets : [],
    };
  } finally {
    clearTimeout(timer);
  }
}
