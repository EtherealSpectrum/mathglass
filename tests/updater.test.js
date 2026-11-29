import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parseSemVer, compareVersions, isNewerVersion } from '../js/popup/updater/version-compare.js';
import {
  GITHUB_RELEASE_ENDPOINT,
  ensureHttpsUrl,
  detectRuntimePlatform,
  selectReleaseAsset,
  extractSha256ForAsset,
} from '../js/popup/updater/github-api.js';
import { verifySha256, downloadReleaseAsset } from '../js/popup/updater/downloader.js';
import { CURRENT_VERSION, formatUpdateStatus, shouldAutoCheck } from '../js/popup/updater/index.js';

test('SemVer parsing and comparison', () => {
  assert.deepEqual(parseSemVer('v3.5.0'), { major: 3, minor: 5, patch: 0, prerelease: '' });
  assert.equal(compareVersions('3.5.3', '3.5.1'), 1);
  assert.equal(compareVersions('3.5.0', 'v3.5.0'), 0);
  assert.equal(compareVersions('3.4.9', '3.5.0'), -1);
  assert.equal(compareVersions('4.0.0', '3.99.99'), 1);
  assert.equal(isNewerVersion('3.5.0', '3.5.0-beta.1'), true);
  assert.equal(isNewerVersion('3.5.0-alpha', '3.5.0'), false);
});

test('ensureHttpsUrl enforces HTTPS strictly', () => {
  assert.equal(ensureHttpsUrl(GITHUB_RELEASE_ENDPOINT), GITHUB_RELEASE_ENDPOINT);
  assert.throws(() => ensureHttpsUrl('http://github.com/EtherealSpectrum/mathglass'));
  assert.throws(() => ensureHttpsUrl('javascript:alert(1)'));
});

test('detectRuntimePlatform & selectReleaseAsset choose matching binary/zip assets', () => {
  assert.equal(detectRuntimePlatform({ isDesktop: true }), 'desktop-exe');
  assert.equal(detectRuntimePlatform({ isDesktop: true, isPortable: true }), 'desktop-zip');
  assert.equal(detectRuntimePlatform({ isDesktop: false }), 'extension-zip');

  const release = {
    assets: [
      { name: 'MathGlass-Web-Extension-3.6.0.zip', browser_download_url: 'https://github.com/a/ext.zip', size: 100 },
      { name: 'MathGlass-Desktop-3.6.0-win-x64.exe', browser_download_url: 'https://github.com/a/setup.exe', size: 200 },
      { name: 'MathGlass-Desktop-3.6.0-win-x64.zip', browser_download_url: 'https://github.com/a/portable.zip', size: 180 },
    ],
  };
  assert.equal(selectReleaseAsset(release, 'desktop-exe')?.name, 'MathGlass-Desktop-3.6.0-win-x64.exe');
  assert.equal(selectReleaseAsset(release, 'desktop-zip')?.name, 'MathGlass-Desktop-3.6.0-win-x64.zip');
  assert.equal(selectReleaseAsset(release, 'extension-zip')?.name, 'MathGlass-Web-Extension-3.6.0.zip');
});

test('extractSha256ForAsset parses GitHub release notes checksums', () => {
  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const notes = `
### Checksums
${hashA}  MathGlass-Desktop-3.6.0-win-x64.exe
MathGlass-Web-Extension-3.6.0.zip: sha256:${hashB}
`;
  assert.equal(extractSha256ForAsset(notes, 'MathGlass-Desktop-3.6.0-win-x64.exe'), hashA);
  assert.equal(extractSha256ForAsset(notes, 'MathGlass-Web-Extension-3.6.0.zip'), hashB);
});

test('verifySha256 passes on valid digest and detects tampering', async () => {
  const payload = new TextEncoder().encode('mathglass-v3.5.0-release');
  const expected = crypto.createHash('sha256').update(payload).digest('hex');

  const ok = await verifySha256(payload, expected, crypto.webcrypto.subtle);
  assert.equal(ok.verified, true);
  assert.equal(ok.actualHex, expected);

  const bad = await verifySha256(payload, '0'.repeat(64), crypto.webcrypto.subtle);
  assert.equal(bad.verified, false);
});

test('downloadReleaseAsset requires explicit user consent and validates checksum', async () => {
  const asset = { name: 'MathGlass-Web-Extension-3.6.0.zip', url: 'https://github.com/a/ext.zip', platform: 'extension-zip' };
  await assert.rejects(() => downloadReleaseAsset(asset, null, { consentGranted: false }));

  const payload = new TextEncoder().encode('fake-zip-bytes');
  const expected = crypto.createHash('sha256').update(payload).digest('hex');
  const mockFetch = async () => ({ ok: true, arrayBuffer: async () => payload.buffer });

  const okRes = await downloadReleaseAsset(asset, expected, {
    consentGranted: true,
    fetchImpl: mockFetch,
    subtle: crypto.webcrypto.subtle,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.checksumVerified, true);

  await assert.rejects(() => downloadReleaseAsset(asset, 'f'.repeat(64), {
    consentGranted: true,
    fetchImpl: mockFetch,
    subtle: crypto.webcrypto.subtle,
  }));
});

test('shouldAutoCheck respects enabled toggle and 24-hour cache interval', () => {
  const now = 1_700_000_000_000;
  assert.equal(shouldAutoCheck({ enabled: false, lastCheck: 0, now }), false);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: 0, now }), true);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: now - 3600_000, now }), false);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: now - (24 * 60 * 60 * 1000 + 1), now }), true);
});

test('CURRENT_VERSION and formatUpdateStatus report accurate relation against GitHub tag', () => {
  assert.equal(CURRENT_VERSION, '3.5.3');

  const ahead = formatUpdateStatus('3.5.3', { tagName: 'v3.4.0' });
  assert.equal(ahead.relation, 'ahead');
  assert.equal(ahead.message, 'Τρέχουσα έκδοση: v3.5.3 (νέα βρίσκεται υπό ανάπτυξη)');

  const current = formatUpdateStatus('3.5.3', { tagName: 'v3.5.3' });
  assert.equal(current.relation, 'current');
  assert.equal(current.message, 'Έχετε την πιο πρόσφατη έκδοση (v3.5.3)');

  const behind = formatUpdateStatus('3.5.3', { tagName: 'v3.6.0' });
  assert.equal(behind.relation, 'behind');
  assert.equal(behind.message, 'Νέα έκδοση v3.6.0 διαθέσιμη: Λήψη');
});
