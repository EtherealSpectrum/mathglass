/**
 * Clamps Electron BrowserWindow bounds against a display's workArea so the
 * window stays sized within the workArea and cannot vanish off-screen or behind the taskbar.
 *
 * @param {{ x: number, y: number, width: number, height: number }} bounds - Proposed window bounds.
 * @param {{ workArea?: { x: number, y: number, width: number, height: number } }} [screenDisplay] - Electron Display object containing `workArea`.
 * @param {number | { minVisiblePx?: number }} [minVisibleOrOpts=48] - Minimum pixels (or options object) that must remain visible inside the workArea.
 * @returns {{ x: number, y: number, width: number, height: number }} Clamped window bounds.
 */
export function clampWindowBounds(bounds, screenDisplay, minVisibleOrOpts = 48) {
  const b = bounds && typeof bounds === 'object' ? bounds : { x: 0, y: 0, width: 920, height: 700 };
  const wa = screenDisplay?.workArea || { x: 0, y: 0, width: 1280, height: 800 };
  const rawW = Math.max(1, Number(b.width) || 920);
  const rawH = Math.max(1, Number(b.height) || 700);
  const width = Math.min(wa.width, rawW);
  const height = Math.min(wa.height, rawH);

  const rawMinVisible = (minVisibleOrOpts && typeof minVisibleOrOpts === 'object')
    ? minVisibleOrOpts.minVisiblePx
    : minVisibleOrOpts;
  const visible = Math.max(20, Math.min(Number(rawMinVisible) || 48, width, height));

  const minX = wa.x - width + visible;
  const maxX = wa.x + wa.width - visible;
  const minY = wa.y;
  const maxY = rawH > wa.height
    ? Math.max(wa.y, wa.y + wa.height - height)
    : Math.max(wa.y, wa.y + wa.height - visible);

  const rawX = Number.isFinite(Number(b.x)) ? Number(b.x) : wa.x;
  const rawY = Number.isFinite(Number(b.y)) ? Number(b.y) : wa.y;

  return {
    ...b,
    width,
    height,
    x: Math.round(Math.max(minX, Math.min(rawX, maxX))),
    y: Math.round(Math.max(minY, Math.min(rawY, maxY))),
  };
}
