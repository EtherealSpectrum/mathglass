const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  isTrustedGitHubDownloadHost,
  ensureTrustedHttpsUrl,
  sanitizeAssetFileName,
  execFileAsync,
  downloadVerifiedAsset,
} = require('./updater-download');
const {
  hasNullsoftSignature,
  findPayloadRootAndExe,
  escapePsSingleQuoted,
  buildWindowsPsScript,
  buildPosixUpdateScript,
} = require('./updater-scripts');

/**
 * Detects the active Desktop installation kind so the updater chooses the matching asset
 * and performs a seamless in-place update + relaunch.
 *
 * @param {{ execPath?: string, isPackaged?: boolean, env?: Record<string, string | undefined>, platform?: string, fsImpl?: typeof fs }} [ctx]
 */
function detectInstallInfo(ctx = {}) {
  const execPath = String(ctx.execPath || process.execPath || '');
  const isPackaged = Boolean(ctx.isPackaged);
  const env = ctx.env || process.env;
  const platform = ctx.platform || process.platform;
  const fsImpl = ctx.fsImpl || fs;
  const pathLib = platform === 'win32' ? path.win32 : path.posix;
  const appDir = execPath ? pathLib.dirname(execPath) : process.cwd();

  if (platform === 'win32') {
    if (!isPackaged) {
      return {
        isPackaged: false,
        isPortable: false,
        canAutoUpdateInPlace: false,
        installKind: 'dev',
        installPath: appDir,
        appDir,
        launchExe: execPath,
      };
    }
    if (env.PORTABLE_EXECUTABLE_FILE) {
      const targetFile = pathLib.resolve(env.PORTABLE_EXECUTABLE_FILE);
      const portableDir = pathLib.resolve(env.PORTABLE_EXECUTABLE_DIR || pathLib.dirname(targetFile));
      return {
        isPackaged: true,
        isPortable: true,
        canAutoUpdateInPlace: true,
        installKind: 'portable-exe',
        installPath: targetFile,
        targetFile,
        appDir: portableDir,
        launchExe: targetFile,
      };
    }
    let hasUninstaller = false;
    try {
      const entries = fsImpl.readdirSync(appDir);
      hasUninstaller = entries.some(name => /^Uninstall.*\.exe$/i.test(String(name)));
    } catch { }
    return {
      isPackaged: true,
      isPortable: !hasUninstaller,
      canAutoUpdateInPlace: true,
      installKind: hasUninstaller ? 'nsis' : 'portable-zip',
      installPath: appDir,
      appDir,
      launchExe: execPath,
    };
  }

  if (platform === 'darwin') {
    const bundleMatch = execPath.match(/^(.*\.app)\/Contents\/MacOS\/[^/]+$/);
    const appBundle = bundleMatch ? bundleMatch[1] : appDir;
    const canMacBundle = Boolean(isPackaged && bundleMatch && appBundle.endsWith('.app'));
    return {
      isPackaged,
      isPortable: canMacBundle,
      canAutoUpdateInPlace: canMacBundle,
      installKind: canMacBundle ? 'mac-app' : 'dev',
      installPath: appBundle,
      appDir: appBundle,
      launchExe: appBundle,
    };
  }

  if (platform === 'linux') {
    if (env.APPIMAGE) {
      const targetFile = pathLib.resolve(env.APPIMAGE);
      return {
        isPackaged: true,
        isPortable: true,
        canAutoUpdateInPlace: true,
        installKind: 'linux-appimage',
        installPath: targetFile,
        targetFile,
        appDir: pathLib.dirname(targetFile),
        launchExe: targetFile,
      };
    }
    return {
      isPackaged,
      isPortable: Boolean(isPackaged),
      canAutoUpdateInPlace: Boolean(isPackaged),
      installKind: isPackaged ? 'linux-portable' : 'dev',
      installPath: appDir,
      appDir,
      launchExe: execPath,
    };
  }

  return {
    isPackaged,
    isPortable: false,
    canAutoUpdateInPlace: false,
    installKind: 'dev',
    installPath: appDir,
    appDir,
    launchExe: execPath,
  };
}

/**
 * Creates the Desktop in-place auto-updater controller for Electron main process.
 *
 * @param {{ app: object, net?: object, shell?: object, getMainWindow: () => object | null, beforeQuitForUpdate?: () => void }} deps
 */
function createDesktopUpdater({ app, net, shell, getMainWindow, beforeQuitForUpdate }) {
  let updateInProgress = false;

  function emitUpdateEvent(status, message, details = '') {
    try {
      const win = getMainWindow?.();
      if (win && !win.isDestroyed()) {
        win.webContents.send('mathglass:update-event', { status, message, details });
      }
    } catch { }
  }

  function getUpdateCapabilities() {
    const info = detectInstallInfo({
      execPath: process.execPath,
      isPackaged: Boolean(app?.isPackaged),
      env: process.env,
      platform: process.platform,
    });
    return {
      ...info,
      supported: true,
    };
  }

  async function applyWindowsUpdate({ safeName, stagingDir, downloadPath, installInfo }) {
    const scriptPath = path.join(stagingDir, 'apply-update.ps1');
    let psContent = '';

    if (/\.zip$/i.test(safeName)) {
      const extractDir = path.join(stagingDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      emitUpdateEvent('extracting', 'Αποσυμπίεση αρχείων ενημέρωσης...', safeName);
      const extractCmd = `Expand-Archive -LiteralPath '${escapePsSingleQuoted(downloadPath)}' -DestinationPath '${escapePsSingleQuoted(extractDir)}' -Force`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', extractCmd]);

      const found = findPayloadRootAndExe(extractDir, path.basename(installInfo.launchExe || 'MathGlass.exe'));
      if (!found.mainExePath) {
        throw new Error('Το αρχείο .zip δεν περιέχει εκτελέσιμο MathGlass.');
      }

      if (installInfo.installKind === 'portable-exe' && found.isSingleExeOnly) {
        psContent = buildWindowsPsScript({
          mode: 'copy-file',
          parentPid: process.pid,
          sourcePath: found.mainExePath,
          destPath: installInfo.targetFile,
          launchExe: installInfo.targetFile,
          stagingDir,
        });
      } else {
        const targetExe = path.join(installInfo.appDir, found.mainExeName);
        psContent = buildWindowsPsScript({
          mode: 'copy-dir',
          parentPid: process.pid,
          sourcePath: found.payloadDir,
          destPath: installInfo.appDir,
          launchExe: targetExe,
          stagingDir,
        });
      }
    } else if (/\.exe$/i.test(safeName)) {
      const isPortableExeTarget = installInfo.installKind === 'portable-exe' && Boolean(installInfo.targetFile);
      const looksLikeInstaller = /(setup|installer|nsis)/i.test(safeName);
      if (isPortableExeTarget && !looksLikeInstaller) {
        psContent = buildWindowsPsScript({
          mode: 'copy-file',
          parentPid: process.pid,
          sourcePath: downloadPath,
          destPath: installInfo.targetFile,
          launchExe: installInfo.targetFile,
          stagingDir,
        });
      } else {
        const isNsis = installInfo.installKind === 'nsis' || hasNullsoftSignature(downloadPath);
        psContent = buildWindowsPsScript({
          mode: isNsis ? 'nsis' : 'copy-file',
          parentPid: process.pid,
          sourcePath: downloadPath,
          destPath: isNsis ? installInfo.appDir : installInfo.launchExe,
          launchExe: installInfo.launchExe,
          stagingDir,
        });
      }
    } else {
      throw new Error(`Μη υποστηριζόμενος τύπος αρχείου ενημέρωσης (${safeName}).`);
    }

    fs.writeFileSync(scriptPath, psContent, 'utf8');
    emitUpdateEvent('installing', 'Εφαρμογή ενημέρωσης επί τόπου & επανεκκίνηση...', safeName);
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
      { detached: true, stdio: 'ignore', windowsHide: true }
    );
    child.unref();
  }

  async function applyMacUpdate({ safeName, stagingDir, downloadPath, installInfo }) {
    if (!/\.zip$/i.test(safeName)) {
      await shell?.openPath?.(downloadPath);
      const msg = 'Το πακέτο macOS άνοιξε για άμεση εγκατάσταση.';
      emitUpdateEvent('installer_launched', msg, safeName);
      return { relaunching: false, result: { ok: true, immediateUpdate: true, relaunching: false, instructions: msg } };
    }
    const extractDir = path.join(stagingDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });
    emitUpdateEvent('extracting', 'Αποσυμπίεση ενημέρωσης macOS...', safeName);
    await execFileAsync('ditto', ['-x', '-k', downloadPath, extractDir]);
    const appMatch = fs.readdirSync(extractDir).find(n => n.endsWith('.app'));
    if (!appMatch) throw new Error('Δεν βρέθηκε πακέτο .app μέσα στο .zip.');
    const scriptPath = path.join(stagingDir, 'apply-update.sh');
    fs.writeFileSync(scriptPath, buildPosixUpdateScript({
      mode: 'mac-app',
      parentPid: process.pid,
      sourcePath: path.join(extractDir, appMatch),
      destPath: installInfo.appDir,
      launchTarget: installInfo.launchExe,
      stagingDir,
    }), { mode: 0o755 });
    emitUpdateEvent('installing', 'Εφαρμογή ενημέρωσης επί τόπου & επανεκκίνηση...', safeName);
    const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' });
    child.unref();
    return { relaunching: true };
  }

  async function applyLinuxUpdate({ safeName, stagingDir, downloadPath, installInfo }) {
    const scriptPath = path.join(stagingDir, 'apply-update.sh');
    if (installInfo.installKind === 'linux-appimage' && /\.AppImage$/i.test(safeName)) {
      fs.writeFileSync(scriptPath, buildPosixUpdateScript({
        mode: 'replace-file',
        parentPid: process.pid,
        sourcePath: downloadPath,
        destPath: installInfo.targetFile,
        launchTarget: installInfo.launchExe,
        stagingDir,
      }), { mode: 0o755 });
    } else if (/\.zip$/i.test(safeName)) {
      const extractDir = path.join(stagingDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      emitUpdateEvent('extracting', 'Αποσυμπίεση ενημέρωσης Linux...', safeName);
      await execFileAsync('python3', ['-m', 'zipfile', '-e', downloadPath, extractDir]).catch(() =>
        execFileAsync('unzip', ['-o', downloadPath, '-d', extractDir])
      );
      const top = fs.readdirSync(extractDir, { withFileTypes: true });
      const payloadDir = (top.length === 1 && top[0].isDirectory())
        ? path.join(extractDir, top[0].name)
        : extractDir;
      fs.writeFileSync(scriptPath, buildPosixUpdateScript({
        mode: 'copy-dir',
        parentPid: process.pid,
        sourcePath: payloadDir,
        destPath: installInfo.appDir,
        launchTarget: installInfo.launchExe,
        stagingDir,
      }), { mode: 0o755 });
    } else {
      await shell?.openPath?.(downloadPath);
      const msg = 'Το πακέτο ενημέρωσης άνοιξε για εγκατάσταση.';
      emitUpdateEvent('installer_launched', msg, safeName);
      return { relaunching: false, result: { ok: true, immediateUpdate: true, relaunching: false, instructions: msg } };
    }
    emitUpdateEvent('installing', 'Εφαρμογή ενημέρωσης επί τόπου & επανεκκίνηση...', safeName);
    const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' });
    child.unref();
    return { relaunching: true };
  }

  async function downloadAndInstallUpdate(payload = {}) {
    if (updateInProgress) {
      throw new Error('Βρίσκεται ήδη σε εξέλιξη εγκατάσταση ενημέρωσης.');
    }
    const rawUrl = String(payload.url || '').trim();
    ensureTrustedHttpsUrl(rawUrl);

    const safeName = sanitizeAssetFileName(payload.fileName, 'MathGlass-Desktop-update');
    const expectedSha256 = payload.expectedSha256 ? String(payload.expectedSha256).trim().toLowerCase() : '';
    const installInfo = getUpdateCapabilities();

    updateInProgress = true;
    const tempBase = app.getPath('temp');
    const stagingDir = path.join(tempBase, `mathglass-update-${Date.now()}`);
    let keepStaging = false;

    try {
      fs.mkdirSync(stagingDir, { recursive: true });
      const canonicalRoot = fs.realpathSync(stagingDir) + path.sep;
      const downloadPath = path.join(stagingDir, safeName);
      if (!path.resolve(downloadPath).startsWith(canonicalRoot)) {
        throw new Error('Μη έγκυρη διαδρομή αρχείου ενημέρωσης.');
      }

      emitUpdateEvent('downloading', 'Γίνεται λήψη ενημέρωσης Desktop...', safeName);
      await downloadVerifiedAsset({
        url: rawUrl,
        destPath: downloadPath,
        expectedSha256,
        net,
        onProgress: (msg, stepStatus = 'downloading') => emitUpdateEvent(stepStatus, msg, safeName),
      });

      if (!installInfo.canAutoUpdateInPlace) {
        keepStaging = true;
        if (process.platform === 'win32' && /\.exe$/i.test(safeName)) {
          await shell?.openPath?.(downloadPath);
          const msg = 'Η λήψη & επαλήθευση ολοκληρώθηκαν. Εκτελέστηκε το αρχείο εγκατάστασης.';
          emitUpdateEvent('installer_launched', msg, safeName);
          return { ok: true, immediateUpdate: true, relaunching: false, instructions: msg };
        }
        shell?.showItemInFolder?.(downloadPath);
        const msg = 'Η λήψη & επαλήθευση SHA-256 ολοκληρώθηκαν (λειτουργία ανάπτυξης).';
        emitUpdateEvent('downloaded', msg, safeName);
        return { ok: true, immediateUpdate: false, relaunching: false, instructions: msg };
      }

      if (process.platform === 'win32') {
        await applyWindowsUpdate({ safeName, stagingDir, downloadPath, installInfo });
      } else if (process.platform === 'darwin') {
        const res = await applyMacUpdate({ safeName, stagingDir, downloadPath, installInfo });
        if (!res.relaunching) {
          keepStaging = true;
          return res.result;
        }
      } else {
        const res = await applyLinuxUpdate({ safeName, stagingDir, downloadPath, installInfo });
        if (!res.relaunching) {
          keepStaging = true;
          return res.result;
        }
      }

      keepStaging = true;
      const doneMsg = 'Η ενημέρωση εγκαταστάθηκε επί τόπου. Επανεκκίνηση...';
      emitUpdateEvent('relaunching', doneMsg, safeName);
      setTimeout(() => {
        try { beforeQuitForUpdate?.(); } catch { }
        try { app.exit(0); } catch { }
      }, 250);

      return { ok: true, immediateUpdate: true, relaunching: true, instructions: doneMsg };
    } catch (err) {
      const msg = err?.message || 'Σφάλμα κατά την εγκατάσταση της ενημέρωσης.';
      emitUpdateEvent('error', msg, safeName);
      throw err;
    } finally {
      updateInProgress = false;
      if (!keepStaging) {
        try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch { }
      }
    }
  }

  return {
    getUpdateCapabilities,
    downloadAndInstallUpdate,
  };
}

module.exports = {
  isTrustedGitHubDownloadHost,
  ensureTrustedHttpsUrl,
  sanitizeAssetFileName,
  detectInstallInfo,
  hasNullsoftSignature,
  findPayloadRootAndExe,
  buildWindowsPsScript,
  buildPosixUpdateScript,
  createDesktopUpdater,
};
