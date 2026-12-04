const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFile, spawn } = require('child_process');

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

function hasNullsoftSignature(filePath, fsImpl = fs) {
  let fd = null;
  try {
    fd = fsImpl.openSync(filePath, 'r');
    const buf = Buffer.alloc(2 * 1024 * 1024);
    const bytesRead = fsImpl.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, bytesRead).includes(Buffer.from('NullsoftInst', 'ascii'));
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fsImpl.closeSync(fd); } catch { }
    }
  }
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

function findPayloadRootAndExe(extractDir, preferredExeName = 'MathGlass.exe', fsImpl = fs) {
  let payloadDir = extractDir;
  for (let depth = 0; depth < 3; depth++) {
    const entries = fsImpl.readdirSync(payloadDir, { withFileTypes: true });
    const dirs = entries.filter(e => e.isDirectory());
    const files = entries.filter(e => e.isFile());
    if (dirs.length === 1 && files.length === 0) {
      payloadDir = path.join(payloadDir, dirs[0].name);
      continue;
    }
    break;
  }

  const payloadEntries = fsImpl.readdirSync(payloadDir, { withFileTypes: true });
  const exeFiles = payloadEntries
    .filter(e => e.isFile() && /\.exe$/i.test(e.name) && !/^(Uninstall|elevate|Squirrel)/i.test(e.name))
    .map(e => e.name);
  const preferredLower = String(preferredExeName || '').toLowerCase();
  const mainExeName = exeFiles.find(n => n.toLowerCase() === preferredLower) || exeFiles[0] || '';
  const hasResources = payloadEntries.some(e => e.isDirectory() && e.name.toLowerCase() === 'resources');

  return {
    payloadDir,
    mainExeName,
    mainExePath: mainExeName ? path.join(payloadDir, mainExeName) : '',
    isSingleExeOnly: Boolean(mainExeName && !hasResources && payloadEntries.length <= 2),
  };
}

function escapePsSingleQuoted(value) {
  return String(value || '').replace(/'/g, "''");
}

function buildWindowsPsScript({ mode, parentPid, sourcePath, destPath, launchExe, stagingDir }) {
  const pidNum = Math.max(1, Math.floor(Number(parentPid) || 0));
  const qSrc = escapePsSingleQuoted(sourcePath);
  const qDest = escapePsSingleQuoted(destPath);
  const qLaunch = escapePsSingleQuoted(launchExe);
  const qStage = escapePsSingleQuoted(stagingDir);

  const lines = [
    "$ErrorActionPreference = 'Stop'",
    `$parentPid = ${pidNum}`,
    `$src = '${qSrc}'`,
    `$dest = '${qDest}'`,
    `$launchExe = '${qLaunch}'`,
    `$stagingDir = '${qStage}'`,
    `$isFileDest = ${mode === 'copy-file' ? '$true' : '$false'}`,
    '$destFull = [System.IO.Path]::GetFullPath($dest)',
    '$destPrefix = $destFull.TrimEnd([char]92) + [char]92',
    'function Get-TargetProcesses {',
    '  Get-Process -ErrorAction SilentlyContinue | Where-Object {',
    '    try {',
    '      if ($_.Id -eq $parentPid) { return $true }',
    '      $p = $_.Path',
    '      if (-not $p) { return $false }',
    '      $fp = [System.IO.Path]::GetFullPath($p)',
    '      if ($isFileDest) { return $fp.Equals($destFull, [System.StringComparison]::OrdinalIgnoreCase) }',
    '      return $fp.StartsWith($destPrefix, [System.StringComparison]::OrdinalIgnoreCase)',
    '    } catch { return $false }',
    '  }',
    '}',
    'for ($i = 0; $i -lt 48; $i++) {',
    '  $alive = @(Get-TargetProcesses)',
    '  if ($alive.Count -eq 0) { break }',
    '  if ($i -eq 40) {',
    '    foreach ($proc in $alive) {',
    '      if ($proc.Id -ne $parentPid) {',
    '        try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }',
    '      }',
    '    }',
    '  }',
    '  Start-Sleep -Milliseconds 250',
    '}',
    'Start-Sleep -Milliseconds 350',
  ];

  if (mode === 'nsis') {
    lines.push(
      '$psi = New-Object System.Diagnostics.ProcessStartInfo',
      '$psi.FileName = $src',
      '$psi.Arguments = "/S /D=$destFull"',
      '$psi.UseShellExecute = $true',
      '$proc = [System.Diagnostics.Process]::Start($psi)',
      'if ($proc) { $proc.WaitForExit() }',
      'if ($proc -and $proc.ExitCode -eq 0) {',
      '  $toLaunch = if (Test-Path -LiteralPath $launchExe) { $launchExe } else { Join-Path $destFull "MathGlass.exe" }',
      '  if (Test-Path -LiteralPath $toLaunch) {',
      '    Start-Process -FilePath $toLaunch -WorkingDirectory (Split-Path -Parent $toLaunch)',
      '  }',
      '}'
    );
  } else if (mode === 'copy-file') {
    lines.push(
      '$applied = $false',
      'for ($try = 0; $try -lt 15; $try++) {',
      '  try {',
      '    Copy-Item -LiteralPath $src -Destination $destFull -Force',
      '    $applied = $true',
      '    break',
      '  } catch {',
      '    Start-Sleep -Milliseconds 450',
      '  }',
      '}',
      'if ($applied -and (Test-Path -LiteralPath $launchExe)) {',
      '  Start-Process -FilePath $launchExe -WorkingDirectory (Split-Path -Parent $launchExe)',
      '}'
    );
  } else {
    lines.push(
      '$applied = $false',
      'for ($try = 0; $try -lt 15; $try++) {',
      '  try {',
      "    Copy-Item -LiteralPath (Join-Path $src '*') -Destination $destFull -Recurse -Force",
      '    $applied = $true',
      '    break',
      '  } catch {',
      '    Start-Sleep -Milliseconds 450',
      '  }',
      '}',
      'if ($applied -and (Test-Path -LiteralPath $launchExe)) {',
      '  Start-Process -FilePath $launchExe -WorkingDirectory $destFull',
      '}'
    );
  }

  lines.push(
    'Start-Sleep -Seconds 2',
    'Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue'
  );
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function escapeShSingleQuoted(value) {
  return String(value || '').replace(/'/g, "'\\''");
}

function buildPosixUpdateScript({ mode, parentPid, sourcePath, destPath, launchTarget, stagingDir }) {
  const pidNum = Math.max(1, Math.floor(Number(parentPid) || 0));
  const lines = [
    '#!/bin/sh',
    `PARENT_PID=${pidNum}`,
    `SRC='${escapeShSingleQuoted(sourcePath)}'`,
    `DEST='${escapeShSingleQuoted(destPath)}'`,
    `LAUNCH='${escapeShSingleQuoted(launchTarget)}'`,
    `STAGING='${escapeShSingleQuoted(stagingDir)}'`,
    'i=0',
    'while kill -0 "$PARENT_PID" 2>/dev/null && [ "$i" -lt 120 ]; do',
    '  sleep 0.25',
    '  i=$((i + 1))',
    'done',
    'sleep 0.5',
  ];

  if (mode === 'mac-app') {
    lines.push(
      'BACKUP="${DEST}.bak.$$"',
      'if [ -d "$DEST" ]; then mv "$DEST" "$BACKUP"; fi',
      'if ditto "$SRC" "$DEST"; then',
      '  rm -rf "$BACKUP" >/dev/null 2>&1 || true',
      'else',
      '  rm -rf "$DEST" >/dev/null 2>&1 || true',
      '  if [ -d "$BACKUP" ]; then mv "$BACKUP" "$DEST" >/dev/null 2>&1 || true; fi',
      'fi',
      'if [ -d "$LAUNCH" ]; then open -n "$LAUNCH"; fi'
    );
  } else if (mode === 'replace-file') {
    lines.push(
      'chmod +x "$SRC" && mv -f "$SRC" "$DEST"',
      'if [ -x "$LAUNCH" ]; then nohup "$LAUNCH" >/dev/null 2>&1 & fi'
    );
  } else {
    lines.push(
      'cp -Rf "$SRC"/. "$DEST"/',
      'if [ -x "$LAUNCH" ]; then nohup "$LAUNCH" >/dev/null 2>&1 & fi'
    );
  }

  lines.push('sleep 2', 'rm -rf "$STAGING" >/dev/null 2>&1 || true');
  return lines.join('\n') + '\n';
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
            if (isNsis) {
              psContent = buildWindowsPsScript({
                mode: 'nsis',
                parentPid: process.pid,
                sourcePath: downloadPath,
                destPath: installInfo.appDir,
                launchExe: installInfo.launchExe,
                stagingDir,
              });
            } else {
              psContent = buildWindowsPsScript({
                mode: 'copy-file',
                parentPid: process.pid,
                sourcePath: downloadPath,
                destPath: installInfo.launchExe,
                launchExe: installInfo.launchExe,
                stagingDir,
              });
            }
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
      } else if (process.platform === 'darwin') {
        if (!/\.zip$/i.test(safeName)) {
          keepStaging = true;
          await shell?.openPath?.(downloadPath);
          const msg = 'Το πακέτο macOS άνοιξε για άμεση εγκατάσταση.';
          emitUpdateEvent('installer_launched', msg, safeName);
          return { ok: true, immediateUpdate: true, relaunching: false, instructions: msg };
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
      } else {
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
          keepStaging = true;
          await shell?.openPath?.(downloadPath);
          const msg = 'Το πακέτο ενημέρωσης άνοιξε για εγκατάσταση.';
          emitUpdateEvent('installer_launched', msg, safeName);
          return { ok: true, immediateUpdate: true, relaunching: false, instructions: msg };
        }
        emitUpdateEvent('installing', 'Εφαρμογή ενημέρωσης επί τόπου & επανεκκίνηση...', safeName);
        const child = spawn('/bin/sh', [scriptPath], { detached: true, stdio: 'ignore' });
        child.unref();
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
