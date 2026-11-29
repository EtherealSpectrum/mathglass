import { ensureHttpsUrl } from './github-api.js';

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

/**
 * Downloads a release asset over HTTPS after explicit user consent, verifies optional SHA-256 checksum,
 * and triggers browser/desktop save flow cleanly.
 *
 * @param {{ name: string, url: string, platform?: string }} asset
 * @param {string | null} expectedSha256
 * @param {{ consentGranted?: boolean, fetchImpl?: typeof fetch, subtle?: SubtleCrypto }} [options]
 * @returns {Promise<{ ok: boolean, checksumVerified: boolean | null, instructions: string }>}
 */
export async function downloadReleaseAsset(asset, expectedSha256 = null, options = {}) {
  if (!options.consentGranted) {
    throw new Error('Απαιτείται επιβεβαίωση χρήστη πριν τη λήψη ενημέρωσης.');
  }
  const safeUrl = ensureHttpsUrl(asset?.url);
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
      : 'Η λήψη ολοκληρώθηκε. Αποσυμπιέστε το .zip και κάντε Reload στο chrome://extensions.';

  return { ok: true, checksumVerified, instructions };
}
