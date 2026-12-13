import { ensureHttpsUrl } from './github-api.js';
import { prepareExtensionDirHandle, applyExtensionZipToHandle } from './zip-extract.js';

function bufferToHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Computes and verifies a SHA-256 checksum against an expected lowercase hex digest using WebCrypto.
 *
 * @param {ArrayBuffer | Uint8Array} data - Downloaded binary payload.
 * @param {string} expectedHex - Expected 64-char SHA-256 hex digest.
 * @param {SubtleCrypto} [subtle] - Optional SubtleCrypto override (defaults to `globalThis.crypto.subtle`).
 * @returns {Promise<{ verified: boolean, actualHex: string, expectedHex: string }>}
 */
export async function verifySha256(data, expectedHex, subtle = globalThis.crypto?.subtle) {
  const normExpected = String(expectedHex || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normExpected)) {
    throw new Error('Μη έγκυρο SHA-256 checksum.');
  }
  if (!subtle || typeof subtle.digest !== 'function') {
    throw new Error('Δεν είναι διαθέσιμο το WebCrypto SHA-256.');
  }
  const digest = await subtle.digest('SHA-256', data);
  const actualHex = bufferToHex(digest);
  return {
    verified: actualHex === normExpected,
    actualHex,
    expectedHex: normExpected,
  };
}

function downloadAndInstallViaAndroidBridge(androidBridge, safeUrl, assetName, expectedSha256, options = {}) {
  const win = options.windowObj || (typeof globalThis.window !== 'undefined' ? globalThis.window : null);
  const timeoutMs = Number(options.androidTimeoutMs) > 0 ? Number(options.androidTimeoutMs) : 120000;
  const expected = expectedSha256 ? String(expectedSha256).trim().toLowerCase() : '';
  if (expected && !/^[a-f0-9]{64}$/.test(expected)) {
    return Promise.reject(new Error('Μη έγκυρο SHA-256 checksum.'));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const prevHandler = win ? win.__onMathGlassAndroidUpdateEvent : undefined;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (win) {
        if (prevHandler) win.__onMathGlassAndroidUpdateEvent = prevHandler;
        else delete win.__onMathGlassAndroidUpdateEvent;
      }
    };

    const finishOk = (instructions) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        ok: true,
        nativeInstaller: true,
        checksumVerified: expected ? true : null,
        instructions,
      });
    };

    const finishErr = (msg) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(msg || 'Σφάλμα κατά τη λήψη της ενημέρωσης Android.'));
    };

    if (win) {
      win.__onMathGlassAndroidUpdateEvent = evt => {
        const status = String(evt?.status || '');
        const message = String(evt?.message || '');
        if (status === 'downloading') {
          if (message) options.onProgress?.(message);
          return;
        }
        if (status === 'installer_launched' || status === 'permission_required') {
          finishOk(message || 'Το πρόγραμμα εγκατάστασης Android άνοιξε.');
          return;
        }
        if (status === 'error') {
          finishErr(message);
        }
      };
    }

    timer = setTimeout(() => {
      finishErr('Λήξη χρονικού ορίου λήψης του πακέτου Android (.apk).');
    }, timeoutMs);

    try {
      const res = androidBridge.downloadAndInstallApk(safeUrl, assetName || 'MathGlass-Android-update.apk', expected);
      if (res === 'invalid_url') {
        finishErr('Απορρίφθηκε μη έγκυρη ή μη ασφαλής διεύθυνση .apk.');
      } else if (res === 'busy') {
        finishErr('Βρίσκεται ήδη σε εξέλιξη λήψη ενημέρωσης.');
      } else if (res === true || res === 'installer_launched') {
        finishOk('Το πρόγραμμα εγκατάστασης Android άνοιξε.');
      }
    } catch (err) {
      finishErr(err?.message);
    }
  });
}

async function downloadAndInstallViaDesktopBridge(desktopBridge, safeUrl, asset, expectedSha256, options = {}) {
  const expected = expectedSha256 ? String(expectedSha256).trim().toLowerCase() : '';
  if (expected && !/^[a-f0-9]{64}$/.test(expected)) {
    throw new Error('Μη έγκυρο SHA-256 checksum.');
  }

  let unsub = null;
  if (typeof desktopBridge.onUpdateEvent === 'function') {
    unsub = desktopBridge.onUpdateEvent(evt => {
      const msg = String(evt?.message || '').trim();
      if (msg) options.onProgress?.(msg);
    });
  }

  try {
    const res = await desktopBridge.downloadAndInstallUpdate({
      url: safeUrl,
      fileName: asset?.name || 'MathGlass-Desktop-update',
      platform: asset?.platform || 'desktop-exe',
      expectedSha256: expected,
    });
    return {
      ok: Boolean(res?.ok !== false),
      nativeInstaller: true,
      immediateUpdate: Boolean(res?.immediateUpdate),
      relaunching: Boolean(res?.relaunching),
      checksumVerified: expected ? true : null,
      instructions: String(res?.instructions || 'Η ενημέρωση εγκαταστάθηκε επί τόπου. Επανεκκίνηση...'),
    };
  } finally {
    try { unsub?.(); } catch { }
  }
}

/**
 * Downloads a release asset over HTTPS after explicit user consent, verifies optional SHA-256 checksum,
 * and triggers Android native APK installer, Desktop in-place updater, Extension folder updater, or browser save flow cleanly.
 *
 * @param {{ name: string, url: string, platform?: string }} asset
 * @param {string | null} expectedSha256
 * @param {{ consentGranted?: boolean, fetchImpl?: typeof fetch, subtle?: SubtleCrypto, androidBridge?: object, desktopBridge?: object, windowObj?: object, androidTimeoutMs?: number, onProgress?: (msg: string) => void, enableExtensionInPlace?: boolean, showDirectoryPickerFn?: Function, runtimeApi?: object }} [options]
 * @returns {Promise<{ ok: boolean, checksumVerified: boolean | null, instructions: string, nativeInstaller?: boolean, immediateUpdate?: boolean, relaunching?: boolean }>}
 */
export async function downloadReleaseAsset(asset, expectedSha256 = null, options = {}) {
  if (!options.consentGranted) {
    throw new Error('Απαιτείται επιβεβαίωση χρήστη πριν τη λήψη ενημέρωσης.');
  }
  const safeUrl = ensureHttpsUrl(asset?.url);

  const androidBridge = options.androidBridge ?? globalThis.window?.MathGlassAndroid;
  if (asset?.platform === 'android-apk' && typeof androidBridge?.downloadAndInstallApk === 'function') {
    return await downloadAndInstallViaAndroidBridge(androidBridge, safeUrl, asset.name, expectedSha256, options);
  }

  const desktopBridge = options.desktopBridge ?? globalThis.window?.mathglassDesktop;
  if (
    (asset?.platform === 'desktop-exe' || asset?.platform === 'desktop-zip') &&
    typeof desktopBridge?.downloadAndInstallUpdate === 'function'
  ) {
    return await downloadAndInstallViaDesktopBridge(desktopBridge, safeUrl, asset, expectedSha256, options);
  }

  // Acquire extension directory permission while user click gesture is still fresh
  let extDirHandle = null;
  const isExtEnv = options.enableExtensionInPlace ?? (
    typeof globalThis.location !== 'undefined' &&
    globalThis.location.protocol === 'chrome-extension:'
  );
  if (asset?.platform === 'extension-zip' && isExtEnv) {
    const prep = await prepareExtensionDirHandle(options);
    if (prep?.handle) extDirHandle = prep.handle;
  }

  options.onProgress?.('Γίνεται λήψη & έλεγχος ακεραιότητας...');
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') throw new Error('Μη διαθέσιμο fetch.');

  const res = await fetchFn(safeUrl, { method: 'GET' });
  if (!res.ok) throw new Error(`Αποτυχία λήψης (${res.status})`);
  const buf = await res.arrayBuffer();

  let checksumVerified = null;
  if (expectedSha256) {
    const check = await verifySha256(buf, expectedSha256, options.subtle);
    if (!check.verified) {
      throw new Error(`Αποτυχία επαλήθευσης SHA-256 για το ${asset.name}.`);
    }
    checksumVerified = true;
  }

  if (extDirHandle) {
    const applied = await applyExtensionZipToHandle(buf, extDirHandle, options);
    if (applied.applied) {
      return {
        ok: true,
        nativeInstaller: true,
        immediateUpdate: true,
        checksumVerified,
        instructions: applied.reloaded
          ? 'Η ενημέρωση ολοκληρώθηκε επί τόπου! Η επέκταση επαναφορτώνεται...'
          : 'Τα αρχεία της επέκτασης ενημερώθηκαν επί τόπου! Κάντε Reload στο chrome://extensions.',
      };
    }
  }

  if (typeof document !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    const blobUrl = URL.createObjectURL(new Blob([buf]));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = asset.name || 'mathglass-update';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(blobUrl);
    }, 1000);
  }

  const instructions = asset.platform === 'desktop-exe'
    ? 'Η λήψη ολοκληρώθηκε. Εκτελέστε το installer για αυτόματη αναβάθμιση.'
    : asset.platform === 'desktop-zip'
      ? 'Η λήψη ολοκληρώθηκε. Αποσυμπιέστε το portable αρχείο .zip στον φάκελό σας.'
      : asset.platform === 'android-apk'
        ? 'Η λήψη του .apk ολοκληρώθηκε. Ανοίξτε το αρχείο από τις Λήψεις για να εγκαταστήσετε τη νέα έκδοση.'
        : 'Η λήψη ολοκληρώθηκε. Αποσυμπιέστε το .zip στον φάκελο του MathGlass και κάντε Reload στο chrome://extensions.';

  return { ok: true, checksumVerified, instructions };
}
