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

test('detectRuntimePlatform & selectReleaseAsset choose matching binary/zip/apk assets', () => {
  assert.equal(detectRuntimePlatform({ isDesktop: true }), 'desktop-exe');
  assert.equal(detectRuntimePlatform({ isDesktop: true, isPortable: true }), 'desktop-zip');
  assert.equal(detectRuntimePlatform({ isMobile: true }), 'android-apk');
  assert.equal(detectRuntimePlatform({ isAndroid: true }), 'android-apk');
  assert.equal(detectRuntimePlatform({ isDesktop: false }), 'extension-zip');

  const release = {
    assets: [
      { name: 'MathGlass-Web-Extension-3.6.0.zip', browser_download_url: 'https://github.com/a/ext.zip', size: 100 },
      { name: 'MathGlass-Desktop-3.6.0-win-x64.exe', browser_download_url: 'https://github.com/a/setup.exe', size: 200 },
      { name: 'MathGlass-Desktop-3.6.0-win-x64.zip', browser_download_url: 'https://github.com/a/portable.zip', size: 180 },
      { name: 'MathGlass-Android-3.6.0-arm64-v8a.apk', browser_download_url: 'https://github.com/a/arm64.apk', size: 290 },
      { name: 'MathGlass-Android-3.6.0-universal.apk', browser_download_url: 'https://github.com/a/universal.apk', size: 300 },
    ],
  };
  assert.equal(selectReleaseAsset(release, 'desktop-exe')?.name, 'MathGlass-Desktop-3.6.0-win-x64.exe');
  assert.equal(selectReleaseAsset(release, 'desktop-zip')?.name, 'MathGlass-Desktop-3.6.0-win-x64.zip');
  assert.equal(selectReleaseAsset(release, 'android-apk')?.name, 'MathGlass-Android-3.6.0-universal.apk');
  assert.equal(selectReleaseAsset(release, 'extension-zip')?.name, 'MathGlass-Web-Extension-3.6.0.zip');

  const customRelease = {
    assets: [
      { name: 'my-Web-Extension-v4.zip', browser_download_url: 'https://github.com/a/ext2.zip', size: 90 },
      { name: 'build-Desktop-x64.exe', browser_download_url: 'https://github.com/a/desk2.exe', size: 190 },
      { name: 'release-Android-signed.apk', browser_download_url: 'https://github.com/a/app2.apk', size: 250 },
    ],
  };
  assert.equal(selectReleaseAsset(customRelease, 'android-apk')?.name, 'release-Android-signed.apk');
  assert.equal(selectReleaseAsset(customRelease, 'desktop-exe')?.name, 'build-Desktop-x64.exe');
  assert.equal(selectReleaseAsset(customRelease, 'extension-zip')?.name, 'my-Web-Extension-v4.zip');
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

test('downloadReleaseAsset invokes native Android APK installer bridge with HTTPS and SHA-256', async () => {
  const apkAsset = {
    name: 'MathGlass-Android-3.6.0-universal.apk',
    url: 'https://github.com/EtherealSpectrum/mathglass/releases/download/v3.6.0/MathGlass-Android-3.6.0-universal.apk',
    platform: 'android-apk',
  };
  const sha = 'c'.repeat(64);
  const mockWin = {};
  const calls = [];
  const progressMsgs = [];

  const mockAndroidBridge = {
    downloadAndInstallApk(url, fileName, expectedSha) {
      calls.push({ url, fileName, expectedSha });
      setTimeout(() => {
        mockWin.__onMathGlassAndroidUpdateEvent?.({
          status: 'downloading',
          message: 'Γίνεται λήψη .apk...',
        });
        mockWin.__onMathGlassAndroidUpdateEvent?.({
          status: 'installer_launched',
          message: 'Το πρόγραμμα εγκατάστασης Android άνοιξε.',
        });
      }, 0);
      return 'started';
    },
  };

  const res = await downloadReleaseAsset(apkAsset, sha, {
    consentGranted: true,
    androidBridge: mockAndroidBridge,
    windowObj: mockWin,
    onProgress: msg => progressMsgs.push(msg),
  });

  assert.equal(res.ok, true);
  assert.equal(res.nativeInstaller, true);
  assert.equal(res.checksumVerified, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    url: apkAsset.url,
    fileName: apkAsset.name,
    expectedSha: sha,
  });
  assert.deepEqual(progressMsgs, ['Γίνεται λήψη .apk...']);
  assert.equal(mockWin.__onMathGlassAndroidUpdateEvent, undefined);

  await assert.rejects(() => downloadReleaseAsset({
    ...apkAsset,
    url: 'http://github.com/insecure.apk',
  }, sha, {
    consentGranted: true,
    androidBridge: mockAndroidBridge,
    windowObj: mockWin,
  }));

  const failingBridge = {
    downloadAndInstallApk() {
      setTimeout(() => {
        mockWin.__onMathGlassAndroidUpdateEvent?.({
          status: 'error',
          message: 'Αποτυχία επαλήθευσης SHA-256.',
        });
      }, 0);
      return 'started';
    },
  };
  await assert.rejects(() => downloadReleaseAsset(apkAsset, sha, {
    consentGranted: true,
    androidBridge: failingBridge,
    windowObj: mockWin,
  }), /SHA-256/);
});

test('shouldAutoCheck respects enabled toggle and 24-hour cache interval', () => {
  const now = 1_700_000_000_000;
  assert.equal(shouldAutoCheck({ enabled: false, lastCheck: 0, now }), false);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: 0, now }), true);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: now - 3600_000, now }), false);
  assert.equal(shouldAutoCheck({ enabled: true, lastCheck: now - (24 * 60 * 60 * 1000 + 1), now }), true);
});

test('CURRENT_VERSION and formatUpdateStatus report accurate relation against GitHub tag', () => {
  assert.equal(CURRENT_VERSION, '3.7.0');

  const ahead = formatUpdateStatus('3.7.0', { tagName: 'v3.6.0' });
  assert.equal(ahead.relation, 'ahead');
  assert.equal(ahead.message, 'Τρέχουσα έκδοση: v3.7.0 (νέα βρίσκεται υπό ανάπτυξη)');

  const current = formatUpdateStatus('3.7.0', { tagName: 'v3.7.0' });
  assert.equal(current.relation, 'current');
  assert.equal(current.message, 'Έχετε την πιο πρόσφατη έκδοση (v3.7.0)');

  const behind = formatUpdateStatus('3.7.0', { tagName: 'v3.8.0' });
  assert.equal(behind.relation, 'behind');
  assert.equal(behind.message, 'Νέα έκδοση v3.8.0 διαθέσιμη: Λήψη');
});
