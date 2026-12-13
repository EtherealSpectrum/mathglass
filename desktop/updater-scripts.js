const fs = require('fs');
const path = require('path');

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

module.exports = {
  hasNullsoftSignature,
  findPayloadRootAndExe,
  escapePsSingleQuoted,
  buildWindowsPsScript,
  escapeShSingleQuoted,
  buildPosixUpdateScript,
};
