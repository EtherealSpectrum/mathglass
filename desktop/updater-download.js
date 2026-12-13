const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFile } = require('child_process');

const MAX_REDIRECTS = 8;
const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB

/**
 * Verifies that a hostname belongs to GitHub Releases or GitHub CDN asset hosts.
 * @param {string} hostname
 * @returns {boolean}
 */
function isTrustedGitHubDownloadHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase();
  return (
    h === 'github.com' ||
    h.endsWith('.github.com') ||
    h === 'githubusercontent.com' ||
    h.endsWith('.githubusercontent.com') ||
    h.endsWith('.githubassets.com')
  );
}

/**
 * Ensures a download or redirect URL is strict HTTPS on a trusted GitHub host.
 * @param {string} rawUrl
 * @returns {URL}
 */
function ensureTrustedHttpsUrl(rawUrl) {
  const parsed = new URL(String(rawUrl || '').trim());
  if (parsed.protocol !== 'https:' || !isTrustedGitHubDownloadHost(parsed.hostname)) {
    throw new Error('Απορρίφθηκε μη αξιόπιστη ή μη ασφαλής διεύθυνση ενημέρωσης.');
  }
  return parsed;
}

/**
 * Sanitizes a release asset filename safely.
 * @param {string} raw
 * @param {string} [fallback='MathGlass-update.bin']
 * @returns {string}
 */
function sanitizeAssetFileName(raw, fallback = 'MathGlass-update.bin') {
  const base = String(raw || '').trim().split(/[\\/]+/).pop() || '';
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '');
  return cleaned || fallback;
}

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, ...opts }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || stdout || err.message || '').trim();
        reject(new Error(detail || `Αποτυχία εκτέλεσης ${cmd}`));
      } else {
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    });
  });
}

function openTrustedResponse({ url, net }) {
  return new Promise((resolve, reject) => {
    const req = (net && typeof net.request === 'function')
      ? net.request({ method: 'GET', url, redirect: 'manual' })
      : https.request(url, {
          method: 'GET',
          headers: {
            'User-Agent': 'MathGlass-Desktop',
            Accept: 'application/octet-stream',
          },
        });

    if (typeof req.setHeader === 'function') {
      try {
        req.setHeader('User-Agent', 'MathGlass-Desktop');
        req.setHeader('Accept', 'application/octet-stream');
      } catch { }
    }

    req.on('response', res => resolve(res));
    req.on('error', err => reject(err));
    req.end();
  });
}

async function downloadVerifiedAsset({
  url,
  destPath,
  expectedSha256 = '',
  net = null,
  onProgress = null,
}) {
  let currentUrl = ensureTrustedHttpsUrl(url);
  const partPath = `${destPath}.part`;
  const normExpected = String(expectedSha256 || '').trim().toLowerCase();
  if (normExpected && !/^[a-f0-9]{64}$/.test(normExpected)) {
    throw new Error('Μη έγκυρο SHA-256 checksum.');
  }

  let res = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    res = await openTrustedResponse({ url: currentUrl.toString(), net });
    const status = Number(res.statusCode || 0);
    if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) {
      const locHeader = res.headers?.location;
      const location = Array.isArray(locHeader) ? locHeader[0] : locHeader;
      try { res.resume?.(); } catch { }
      if (!location || !String(location).trim()) {
        throw new Error('Κενή ανακατεύθυνση λήψης.');
      }
      currentUrl = ensureTrustedHttpsUrl(new URL(String(location).trim(), currentUrl).toString());
      res = null;
      continue;
    }
    if (status !== 200) {
      try { res.resume?.(); } catch { }
      throw new Error(`Αποτυχία λήψης (HTTP ${status}).`);
    }
    break;
  }

  if (!res) {
    throw new Error('Υπέρβαση ορίου ανακατευθύνσεων.');
  }

  const lenHeader = res.headers?.['content-length'];
  const totalBytes = Number(Array.isArray(lenHeader) ? lenHeader[0] : lenHeader) || 0;
  if (totalBytes > MAX_DOWNLOAD_BYTES) {
    try { res.resume?.(); } catch { }
    throw new Error('Το αρχείο ενημέρωσης υπερβαίνει το επιτρεπτό όριο μεγέθους.');
  }

  const sha256 = crypto.createHash('sha256');
  let received = 0;
  let lastProgressAt = 0;

  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(partPath);
      let settled = false;
      const fail = err => {
        if (settled) return;
        settled = true;
        try { out.destroy(); } catch { }
        try { res.destroy?.(); } catch { }
        reject(err);
      };

      res.on('data', chunk => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        received += buf.length;
        if (received > MAX_DOWNLOAD_BYTES) {
          fail(new Error('Το αρχείο ενημέρωσης υπερβαίνει το επιτρεπτό όριο μεγέθους.'));
          return;
        }
        sha256.update(buf);
        out.write(buf);

        const now = Date.now();
        if (typeof onProgress === 'function' && (now - lastProgressAt) >= 220) {
          lastProgressAt = now;
          const mb = (received / (1024 * 1024)).toFixed(1);
          if (totalBytes > 0) {
            const pct = Math.min(100, Math.round((received / totalBytes) * 100));
            const totalMb = (totalBytes / (1024 * 1024)).toFixed(1);
            onProgress(`Γίνεται λήψη ενημέρωσης (${pct}% · ${mb}/${totalMb} MB)...`);
          } else {
            onProgress(`Γίνεται λήψη ενημέρωσης (${mb} MB)...`);
          }
        }
      });

      res.on('end', () => {
        out.end(() => {
          if (!settled) {
            settled = true;
            resolve();
          }
        });
      });

      res.on('error', fail);
      out.on('error', fail);
    });

    if (received <= 0) {
      throw new Error('Κατέβηκε κενό αρχείο ενημέρωσης.');
    }

    onProgress?.('Έλεγχος ακεραιότητας SHA-256...', 'verifying');
    const actualSha = sha256.digest('hex').toLowerCase();
    if (normExpected && actualSha !== normExpected) {
      throw new Error(`Αποτυχία επαλήθευσης SHA-256 για το ${path.basename(destPath)}.`);
    }

    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
    fs.renameSync(partPath, destPath);
    return { filePath: destPath, sha256: actualSha, bytes: received };
  } catch (err) {
    try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch { }
    throw err;
  }
}

module.exports = {
  isTrustedGitHubDownloadHost,
  ensureTrustedHttpsUrl,
  sanitizeAssetFileName,
  execFileAsync,
  downloadVerifiedAsset,
};
