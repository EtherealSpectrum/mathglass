import { KEYS } from '../../core/constants.js';
import { $ } from '../../core/dom.js';
import { get, set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { isNewerVersion, compareVersions, parseSemVer } from './version-compare.js';
import {
  GITHUB_RELEASE_ENDPOINT,
  ensureHttpsUrl,
  detectRuntimePlatform,
  selectReleaseAsset,
  extractSha256ForAsset,
  fetchLatestRelease,
} from './github-api.js';
import { verifySha256, downloadReleaseAsset } from './downloader.js';
import { showUpdateBanner, hideUpdateBanner, isUpdateBannerOpen } from './notifier.js';

export const CURRENT_VERSION = '4.0.0';
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export {
  parseSemVer,
  compareVersions,
  isNewerVersion,
  GITHUB_RELEASE_ENDPOINT,
  ensureHttpsUrl,
  detectRuntimePlatform,
  selectReleaseAsset,
  extractSha256ForAsset,
  fetchLatestRelease,
  verifySha256,
  downloadReleaseAsset,
  showUpdateBanner,
  hideUpdateBanner,
  isUpdateBannerOpen,
};

/**
 * Formats localized update check status for Settings UI based on `local` vs remote release version.
 *
 * @param {string} localVersion
 * @param {{ version?: string, tagName?: string }} release
 * @returns {{ relation: 'ahead' | 'current' | 'behind', message: string, local: string, remote: string }}
 */
export function formatUpdateStatus(localVersion, release) {
  const local = String(localVersion || CURRENT_VERSION).replace(/^v/i, '');
  const remoteRaw = String(release?.tagName || release?.version || '').trim();
  const remote = remoteRaw.replace(/^v/i, '');
  const cmp = compareVersions(local, remote);
  if (cmp > 0) {
    return {
      relation: 'ahead',
      local,
      remote,
      message: `Τρέχουσα έκδοση: v${local} (νέα βρίσκεται υπό ανάπτυξη)`,
    };
  }
  if (cmp === 0) {
    return {
      relation: 'current',
      local,
      remote,
      message: `Έχετε την πιο πρόσφατη έκδοση (v${remote})`,
    };
  }
  return {
    relation: 'behind',
    local,
    remote,
    message: `Νέα έκδοση v${remote} διαθέσιμη: Λήψη`,
  };
}

/**
 * Determines whether an automatic startup update check should execute based on user setting and 24h cache.
 *
 * @param {{ enabled?: boolean, lastCheck?: number, now?: number, intervalMs?: number }} params
 * @returns {boolean}
 */
export function shouldAutoCheck({ enabled = true, lastCheck = 0, now = Date.now(), intervalMs = UPDATE_CHECK_INTERVAL_MS } = {}) {
  if (enabled === false) return false;
  const ts = Number(lastCheck) || 0;
  return (now - ts) >= intervalMs;
}

function setSettingsStatus(text, isError = false, downloadUrl = null, onDownloadClick = null) {
  const el = $('#updater-status-text');
  if (!el) return;
  el.classList.toggle('is-error', Boolean(isError));
  if (!downloadUrl) {
    el.textContent = text;
    return;
  }
  const idx = text.lastIndexOf('Λήψη');
  if (idx === -1) {
    el.textContent = text;
    return;
  }
  el.textContent = '';
  el.appendChild(document.createTextNode(text.slice(0, idx)));
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.textContent = 'Λήψη';
  link.className = 'updater-status-link';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.addEventListener('click', e => {
    if (typeof onDownloadClick === 'function') {
      e.preventDefault();
      onDownloadClick();
      return;
    }
    if (window.mathglassDesktop?.openExternal) {
      e.preventDefault();
      window.mathglassDesktop.openExternal(downloadUrl);
    }
  });
  el.appendChild(link);
}

/**
 * Checks GitHub Releases for a newer MathGlass version, displays banner if newer, and handles consented download.
 *
 * @param {{ manual?: boolean }} [options]
 * @returns {Promise<{ status: 'updated' | 'up-to-date' | 'skipped' | 'disabled' | 'error', version?: string }>}
 */
export async function checkForUpdates(options = {}) {
  const { manual = false } = options;
  const stored = await get([KEYS.updaterEnabled, KEYS.updaterLastCheck, KEYS.updaterSkippedVersion]);
  const enabled = stored[KEYS.updaterEnabled] ?? state.updaterEnabled ?? true;

  if (!manual && !shouldAutoCheck({ enabled, lastCheck: stored[KEYS.updaterLastCheck] })) {
    return { status: 'disabled' };
  }

  if (manual) setSettingsStatus('Έλεγχος για ενημερώσεις...');
  try {
    const release = await fetchLatestRelease();
    await set(KEYS.updaterLastCheck, Date.now());

    const statusInfo = formatUpdateStatus(CURRENT_VERSION, release);
    if (statusInfo.relation !== 'behind') {
      if (manual) setSettingsStatus(statusInfo.message);
      return { status: 'up-to-date', version: statusInfo.remote };
    }

    const skipped = stored[KEYS.updaterSkippedVersion];
    if (!manual && skipped && skipped === statusInfo.remote) {
      return { status: 'skipped', version: statusInfo.remote };
    }

    const isMobile = Boolean(
      document.documentElement.getAttribute('data-mobile') === 'true' ||
      window.MathGlassAndroid ||
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
      location.protocol === 'capacitor:'
    );
    const isDesktop = Boolean(window.mathglassDesktop?.isDesktop);
    let desktopCaps = null;
    if (isDesktop && typeof window.mathglassDesktop?.getUpdateCapabilities === 'function') {
      try {
        desktopCaps = await window.mathglassDesktop.getUpdateCapabilities();
      } catch { }
    }
    const platform = detectRuntimePlatform({
      isDesktop,
      isPortable: Boolean(desktopCaps?.isPortable),
      isMobile,
    });
    const desktopOs = desktopCaps?.platform || window.mathglassDesktop?.platform || 'win32';
    const asset = selectReleaseAsset(release, platform, desktopOs);
    const expectedSha = asset ? extractSha256ForAsset(release.notes, asset.name) : null;

    const triggerConsentedDownload = async (onProgressMsg) => {
      if (!asset) {
        if (window.mathglassDesktop?.openExternal) {
          window.mathglassDesktop.openExternal(release.htmlUrl);
        } else {
          const a = document.createElement('a');
          a.href = release.htmlUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.click();
        }
        onProgressMsg?.('Άνοιξε η σελίδα έκδοσης στο GitHub.');
        return;
      }
      const res = await downloadReleaseAsset(asset, expectedSha, {
        consentGranted: true,
        onProgress: msg => {
          if (msg) onProgressMsg?.(msg);
        },
      });
      onProgressMsg?.(res.instructions);
    };

    const canNativeAndroidDownload = Boolean(
      asset?.platform === 'android-apk' &&
      typeof window.MathGlassAndroid?.downloadAndInstallApk === 'function'
    );
    const canNativeDesktopUpdate = Boolean(
      isDesktop &&
      (asset?.platform === 'desktop-exe' || asset?.platform === 'desktop-zip') &&
      typeof window.mathglassDesktop?.downloadAndInstallUpdate === 'function'
    );
    const isExtContext = typeof location !== 'undefined' && location.protocol === 'chrome-extension:';
    const canExtensionDirectUpdate = Boolean(
      asset?.platform === 'extension-zip' &&
      isExtContext &&
      typeof window.showDirectoryPicker === 'function' &&
      window.top === window
    );
    const canImmediateUpdate = canNativeAndroidDownload || canNativeDesktopUpdate || canExtensionDirectUpdate;

    if (manual) {
      setSettingsStatus(
        statusInfo.message,
        false,
        asset?.url || release.htmlUrl,
        canImmediateUpdate
          ? () => {
              setSettingsStatus('Γίνεται λήψη & έλεγχος ακεραιότητας...');
              triggerConsentedDownload(msg => setSettingsStatus(msg)).catch(err => {
                setSettingsStatus(err?.message || 'Σφάλμα λήψης ενημέρωσης.', true);
              });
            }
          : null
      );
    }

    showUpdateBanner({
      version: statusInfo.remote,
      currentVersion: CURRENT_VERSION,
      notes: release.notes,
      htmlUrl: release.htmlUrl,
      actionLabel: canImmediateUpdate ? 'Άμεση ενημέρωση' : 'Λήψη',
    }, {
      onLater: () => set(KEYS.updaterSkippedVersion, statusInfo.remote),
      onDownload: async setBannerStatus => {
        await triggerConsentedDownload(msg => setBannerStatus(msg));
      },
    });

    return { status: 'updated', version: statusInfo.remote };
  } catch (err) {
    if (manual) setSettingsStatus(`Αδυναμία ελέγχου: ${err?.message || 'εκτός σύνδεσης'}`, true);
    return { status: 'error' };
  }
}

/**
 * Initializes auto-updater startup schedule (once per 24h) and exposes manual check hook for Settings.
 *
 * @param {AbortController} ac
 * @returns {void}
 */
export function init(ac) {
  window.__checkForUpdatesNow = () => checkForUpdates({ manual: true });
  const timer = setTimeout(() => {
    if (!ac.signal.aborted) checkForUpdates({ manual: false });
  }, 2400);
  ac.signal.addEventListener('abort', () => {
    clearTimeout(timer);
    hideUpdateBanner();
  }, { once: true });
}
