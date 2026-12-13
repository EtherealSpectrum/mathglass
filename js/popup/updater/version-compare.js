/**
 * Parses a SemVer string (with optional `v` prefix and prerelease tag) into numeric parts.
 *
 * @param {string} version
 * @returns {{ major: number, minor: number, patch: number, prerelease: string } | null}
 */
export function parseSemVer(version) {
  if (typeof version !== 'string') return null;
  const match = version.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    prerelease: match[4] || '',
  };
}

/**
 * Compares two SemVer strings (`a` vs `b`).
 * Returns `1` if `a > b`, `-1` if `a < b`, or `0` if equal.
 *
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareVersions(a, b) {
  const pa = parseSemVer(a);
  const pb = parseSemVer(b);
  if (!pa || !pb) return 0;

  for (const field of ['major', 'minor', 'patch']) {
    if (pa[field] > pb[field]) return 1;
    if (pa[field] < pb[field]) return -1;
  }

  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

/**
 * Returns `true` when `candidate` is strictly newer than `current`.
 *
 * @param {string} candidate
 * @param {string} current
 * @returns {boolean}
 */
export function isNewerVersion(candidate, current) {
  return compareVersions(candidate, current) > 0;
}
