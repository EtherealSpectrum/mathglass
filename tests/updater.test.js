import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const {
  isTrustedGitHubDownloadHost,
  ensureTrustedHttpsUrl,
  sanitizeAssetFileName,
  detectInstallInfo,
  findPayloadRootAndExe,
  buildWindowsPsScript,
  buildPosixUpdateScript,
} = require('../desktop/updater.js');

import { extractZipEntries, tryApplyExtensionZipInPlace } from '../js/popup/updater/zip-extract.js';
import { downloadReleaseAsset } from '../js/popup/updater/downloader.js';

function buildTestZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const method = entry.deflate ? 8 : 0;
    const compBuf = entry.deflate ? zlib.deflateRawSync(rawBuf) : rawBuf;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(0, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);

    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function makeFakeDirHandle(initialFiles = new Map()) {
  const dirs = new Map();
  const files = new Map(initialFiles);

  const makeHandle = (prefix = '') => ({
    async getDirectoryHandle(name, opts = {}) {
      const key = prefix ? `${prefix}/${name}` : name;
      if (!dirs.has(key)) {
        if (!opts.create) throw new Error('NotFoundError');
        dirs.set(key, true);
      }
      return makeHandle(key);
    },
    async getFileHandle(name, opts = {}) {
      const key = prefix ? `${prefix}/${name}` : name;
      if (!files.has(key) && !opts.create) {
        throw new Error('NotFoundError');
      }
      return {
        async createWritable() {
          const chunks = [];
          return {
            async write(data) { chunks.push(Buffer.from(data)); },
            async close() { files.set(key, Buffer.concat(chunks)); },
          };
        },
      };
    },
  });

  return { root: makeHandle(''), files };
}

test('Desktop updater validates trusted HTTPS GitHub URLs and sanitizes filenames', () => {
  assert.equal(isTrustedGitHubDownloadHost('github.com'), true);
  assert.equal(isTrustedGitHubDownloadHost('objects.githubusercontent.com'), true);
  assert.equal(isTrustedGitHubDownloadHost('evil.example.com'), false);

  assert.doesNotThrow(() => ensureTrustedHttpsUrl('https://github.com/EtherealSpectrum/mathglass/releases/download/v3.8.3/MathGlass-Desktop-3.8.3-win-x64.exe'));
  assert.throws(() => ensureTrustedHttpsUrl('http://github.com/foo.exe'));
  assert.throws(() => ensureTrustedHttpsUrl('https://evil.example.com/foo.exe'));

  assert.equal(sanitizeAssetFileName('..\\..\\bad?.exe'), 'bad_.exe');
});

test('Desktop detectInstallInfo accurately classifies NSIS, Portable ZIP, Portable EXE, macOS, Linux AppImage, and Dev', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-install-test-'));
  try {
    const nsisDir = path.join(tmpDir, 'nsis');
    const portDir = path.join(tmpDir, 'portable');
    fs.mkdirSync(nsisDir);
    fs.mkdirSync(portDir);
    fs.writeFileSync(path.join(nsisDir, 'Uninstall MathGlass.exe'), '');

    const nsis = detectInstallInfo({
      execPath: path.join(nsisDir, 'MathGlass.exe'),
      isPackaged: true,
      env: {},
      platform: 'win32',
    });
    assert.equal(nsis.installKind, 'nsis');
    assert.equal(nsis.isPortable, false);
    assert.equal(nsis.canAutoUpdateInPlace, true);
    assert.equal(nsis.installPath, nsisDir);

    const portZip = detectInstallInfo({
      execPath: path.join(portDir, 'MathGlass.exe'),
      isPackaged: true,
      env: {},
      platform: 'win32',
    });
    assert.equal(portZip.installKind, 'portable-zip');
    assert.equal(portZip.isPortable, true);
    assert.equal(portZip.canAutoUpdateInPlace, true);
    assert.equal(portZip.installPath, portDir);

    const portExe = detectInstallInfo({
      execPath: 'C:\\Temp\\MathGlass.exe',
      isPackaged: true,
      env: { PORTABLE_EXECUTABLE_FILE: 'D:\\Apps\\MathGlass-Portable.exe', PORTABLE_EXECUTABLE_DIR: 'D:\\Apps' },
      platform: 'win32',
    });
    assert.equal(portExe.installKind, 'portable-exe');
    assert.equal(portExe.isPortable, true);
    assert.equal(portExe.targetFile, 'D:\\Apps\\MathGlass-Portable.exe');
    assert.equal(portExe.installPath, 'D:\\Apps\\MathGlass-Portable.exe');

    const mac = detectInstallInfo({
      execPath: '/Applications/MathGlass.app/Contents/MacOS/MathGlass',
      isPackaged: true,
      env: {},
      platform: 'darwin',
    });
    assert.equal(mac.installKind, 'mac-app');
    assert.equal(mac.appDir, '/Applications/MathGlass.app');
    assert.equal(mac.installPath, '/Applications/MathGlass.app');

    const appImage = detectInstallInfo({
      execPath: '/tmp/.mount_Math/mathglass',
      isPackaged: true,
      env: { APPIMAGE: '/home/user/Apps/MathGlass.AppImage' },
      platform: 'linux',
    });
    assert.equal(appImage.installKind, 'linux-appimage');
    assert.equal(appImage.targetFile, '/home/user/Apps/MathGlass.AppImage');
    assert.equal(appImage.installPath, '/home/user/Apps/MathGlass.AppImage');

    const dev = detectInstallInfo({
      execPath: 'C:\\repo\\node_modules\\electron\\dist\\electron.exe',
      isPackaged: false,
      env: {},
      platform: 'win32',
    });
    assert.equal(dev.installKind, 'dev');
    assert.equal(dev.canAutoUpdateInPlace, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Desktop updater locates extracted payload root and generates safe Windows/POSIX relaunch scripts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-payload-test-'));
  try {
    const nested = path.join(tmpDir, 'wrapper', 'MathGlass-Desktop-3.8.3-win-x64');
    fs.mkdirSync(path.join(nested, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(nested, 'MathGlass.exe'), 'MZ');
    fs.writeFileSync(path.join(nested, 'Uninstall MathGlass.exe'), 'MZ');

    const found = findPayloadRootAndExe(tmpDir, 'MathGlass.exe');
    assert.equal(found.payloadDir, nested);
    assert.equal(found.mainExeName, 'MathGlass.exe');
    assert.equal(found.isSingleExeOnly, false);

    const psCopyDir = buildWindowsPsScript({
      mode: 'copy-dir',
      parentPid: 1234,
      sourcePath: "C:\\Temp\\mg's\\src",
      destPath: 'C:\\Χρήστης\\MathGlass',
      launchExe: 'C:\\Χρήστης\\MathGlass\\MathGlass.exe',
      stagingDir: 'C:\\Temp\\mg-stage',
    });
    assert.ok(psCopyDir.startsWith('\uFEFF'), 'PowerShell script must have UTF-8 BOM for Greek paths');
    assert.ok(psCopyDir.includes("mg''s"), 'Must escape single quotes for PowerShell');
    assert.ok(psCopyDir.includes('Get-TargetProcesses'));
    assert.ok(psCopyDir.includes('Copy-Item -LiteralPath (Join-Path $src'));
    assert.ok(psCopyDir.includes('Start-Process -FilePath $launchExe'));

    const psNsis = buildWindowsPsScript({
      mode: 'nsis',
      parentPid: 1234,
      sourcePath: 'C:\\Temp\\installer.exe',
      destPath: 'C:\\Program Files\\MathGlass',
      launchExe: 'C:\\Program Files\\MathGlass\\MathGlass.exe',
      stagingDir: 'C:\\Temp\\mg-stage',
    });
    assert.ok(psNsis.includes('$psi.Arguments = "/S /D=$destFull"'));
    assert.ok(psNsis.includes('$psi.UseShellExecute = $true'));

    const shMac = buildPosixUpdateScript({
      mode: 'mac-app',
      parentPid: 567,
      sourcePath: '/tmp/MathGlass.app',
      destPath: '/Applications/MathGlass.app',
      launchTarget: '/Applications/MathGlass.app',
      stagingDir: '/tmp/stage',
    });
    assert.ok(shMac.includes('BACKUP="${DEST}.bak.$$"'));
    assert.ok(shMac.includes('ditto "$SRC" "$DEST"'));
    assert.ok(shMac.includes('open -n "$LAUNCH"'));

    const mainSrc = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');
    assert.ok(mainSrc.includes('app.releaseSingleInstanceLock()'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Desktop packaging, preload, ipc-handlers, and main wire in-place updater', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('updater.js'));

  const preload = fs.readFileSync(path.join(ROOT, 'desktop', 'preload.js'), 'utf8');
  assert.ok(preload.includes('getUpdateCapabilities'));
  assert.ok(preload.includes('downloadAndInstallUpdate'));
  assert.ok(preload.includes('onUpdateEvent'));

  const ipc = fs.readFileSync(path.join(ROOT, 'desktop', 'ipc-handlers.js'), 'utf8');
  assert.ok(ipc.includes('mathglass:get-update-capabilities'));
  assert.ok(ipc.includes('mathglass:download-and-install-update'));

  const mainJs = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');
  assert.ok(mainJs.includes('createDesktopUpdater'));
});

test('extractZipEntries inflates deflated & stored PKZIP payloads, strips wrapper dir, and rejects traversal', async () => {
  const zipBuf = buildTestZip([
    { name: 'MathGlass-Web-Extension-3.8.3/manifest.json', content: '{"version":"3.8.3"}', deflate: true },
    { name: 'MathGlass-Web-Extension-3.8.3/js/core/constants.js', content: 'export const V = "3.8.3";', deflate: false },
  ]);

  const entries = await extractZipEntries(zipBuf);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].path, 'manifest.json');
  assert.equal(Buffer.from(entries[0].data).toString('utf8'), '{"version":"3.8.3"}');
  assert.equal(entries[1].path, 'js/core/constants.js');
  assert.equal(Buffer.from(entries[1].data).toString('utf8'), 'export const V = "3.8.3";');

  const evilZip = buildTestZip([
    { name: '../evil.txt', content: 'nope', deflate: false },
  ]);
  await assert.rejects(() => extractZipEntries(evilZip), /Μη ασφαλής διαδρομή/);
});

test('tryApplyExtensionZipInPlace writes files directly to picked extension folder and triggers runtime reload', async () => {
  const zipBuf = buildTestZip([
    { name: 'manifest.json', content: '{"version":"3.8.3"}', deflate: true },
    { name: 'js/popup/updater/index.js', content: 'export const CURRENT_VERSION = "3.8.3";', deflate: true },
  ]);

  const fakeFs = makeFakeDirHandle(new Map([['manifest.json', Buffer.from('{"version":"3.8.2"}')]]));
  let reloaded = false;
  const res = await tryApplyExtensionZipInPlace(zipBuf, {
    showDirectoryPickerFn: async () => fakeFs.root,
    runtimeApi: { reload: () => { reloaded = true; } },
  });

  assert.equal(res.applied, true);
  assert.equal(res.reloaded, true);
  assert.equal(fakeFs.files.get('manifest.json').toString('utf8'), '{"version":"3.8.3"}');
  assert.equal(fakeFs.files.get('js/popup/updater/index.js').toString('utf8'), 'export const CURRENT_VERSION = "3.8.3";');
  await new Promise(r => setTimeout(r, 400));
  assert.equal(reloaded, true);
});

test('downloadReleaseAsset invokes Desktop native updater bridge directly and relays progress', async () => {
  const progress = [];
  let listenerFn = null;
  let capturedPayload = null;

  const desktopBridge = {
    isDesktop: true,
    onUpdateEvent(cb) {
      listenerFn = cb;
      return () => { listenerFn = null; };
    },
    async downloadAndInstallUpdate(payload) {
      capturedPayload = payload;
      listenerFn?.({ status: 'downloading', message: 'Γίνεται λήψη 50%...' });
      listenerFn?.({ status: 'relaunching', message: 'Επανεκκίνηση...' });
      return { ok: true, immediateUpdate: true, relaunching: true, instructions: 'Η ενημέρωση εγκαταστάθηκε επί τόπου. Επανεκκίνηση...' };
    },
  };

  const res = await downloadReleaseAsset(
    {
      name: 'MathGlass-Desktop-3.8.3-win-x64.zip',
      url: 'https://github.com/EtherealSpectrum/mathglass/releases/download/v3.8.3/MathGlass-Desktop-3.8.3-win-x64.zip',
      platform: 'desktop-zip',
    },
    'a'.repeat(64),
    {
      consentGranted: true,
      desktopBridge,
      onProgress: msg => progress.push(msg),
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.nativeInstaller, true);
  assert.equal(res.immediateUpdate, true);
  assert.equal(res.relaunching, true);
  assert.equal(capturedPayload.fileName, 'MathGlass-Desktop-3.8.3-win-x64.zip');
  assert.equal(capturedPayload.expectedSha256, 'a'.repeat(64));
  assert.deepEqual(progress, ['Γίνεται λήψη 50%...', 'Επανεκκίνηση...']);
  assert.equal(listenerFn, null, 'Listener must unsubscribe cleanly');
});

test('Desktop and mobile bundles stay synced with updated updater modules', () => {
  for (const rel of ['index.js', 'downloader.js', 'notifier.js', 'zip-extract.js']) {
    const rootSrc = fs.readFileSync(path.join(ROOT, 'js', 'popup', 'updater', rel), 'utf8');
    const desktopSrc = fs.readFileSync(path.join(ROOT, 'desktop', '.bundle', 'web', 'js', 'popup', 'updater', rel), 'utf8');
    const mobileSrc = fs.readFileSync(path.join(ROOT, 'mobile', 'www', 'js', 'popup', 'updater', rel), 'utf8');
    assert.equal(desktopSrc, rootSrc, `desktop/.bundle/web out of sync for ${rel}`);
    assert.equal(mobileSrc, rootSrc, `mobile/www out of sync for ${rel}`);
  }
});
