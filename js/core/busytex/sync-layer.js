function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function parseInkBoxAttr(val) {
  if (typeof val !== 'string' || !val.trim()) return null;
  const parts = val.split(',').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) return null;
  const [leftFrac, topFrac, widthFrac, heightFrac] = parts;
  if (leftFrac < 0 || topFrac < 0 || widthFrac <= 0 || heightFrac <= 0) return null;
  if (leftFrac + widthFrac > 1.005 || topFrac + heightFrac > 1.005) return null;
  return { leftFrac, topFrac, widthFrac, heightFrac };
}

export function resolveImgInkRect(imgRect, inkBox) {
  if (!imgRect || imgRect.width <= 0 || imgRect.height <= 0) return null;
  if (!inkBox) {
    return {
      left: imgRect.left,
      top: imgRect.top,
      width: imgRect.width,
      height: imgRect.height,
    };
  }
  return {
    left: imgRect.left + inkBox.leftFrac * imgRect.width,
    top: imgRect.top + inkBox.topFrac * imgRect.height,
    width: inkBox.widthFrac * imgRect.width,
    height: inkBox.heightFrac * imgRect.height,
  };
}

export function computeSyncLayerTransform(imgInkRect, svgInkRect, boxRect) {
  if (!imgInkRect || !svgInkRect || !boxRect) return null;
  if (imgInkRect.width <= 0 || imgInkRect.height <= 0 || svgInkRect.width <= 0 || svgInkRect.height <= 0) {
    return null;
  }

  const rawSx = imgInkRect.width / svgInkRect.width;
  const rawSy = imgInkRect.height / svgInkRect.height;

  let sx = clamp(rawSx, 0.35, 3.0);
  let sy = clamp(rawSy, 0.35, 3.0);
  let centerAlignX = false;
  let centerAlignY = false;

  if (svgInkRect.width < 8 && svgInkRect.height >= 12) {
    sx = clamp(rawSx, sy * 0.78, sy * 1.28);
    centerAlignX = true;
  } else if (svgInkRect.height < 8 && svgInkRect.width >= 12) {
    sy = clamp(rawSy, sx * 0.78, sx * 1.28);
    centerAlignY = true;
  } else if (svgInkRect.width < 8 && svgInkRect.height < 8) {
    sx = clamp(rawSx, 0.65, 1.35);
    sy = clamp(rawSy, 0.65, 1.35);
    centerAlignX = true;
    centerAlignY = true;
  }

  const offLeft = (centerAlignX ? (svgInkRect.left + svgInkRect.width * 0.5) : svgInkRect.left) - boxRect.left;
  const offTop = (centerAlignY ? (svgInkRect.top + svgInkRect.height * 0.5) : svgInkRect.top) - boxRect.top;
  const imgLeft = (centerAlignX ? (imgInkRect.left + imgInkRect.width * 0.5) : imgInkRect.left) - boxRect.left;
  const imgTop = (centerAlignY ? (imgInkRect.top + imgInkRect.height * 0.5) : imgInkRect.top) - boxRect.top;

  return {
    sx,
    sy,
    tx: imgLeft - offLeft * sx,
    ty: imgTop - offTop * sy,
  };
}

export function measureSvgInkRect(mjxSvg) {
  if (!mjxSvg) return null;
  const fallback = mjxSvg.getBoundingClientRect?.();
  if (typeof mjxSvg.querySelectorAll !== 'function') return fallback || null;

  let minL = Infinity;
  let minT = Infinity;
  let maxR = -Infinity;
  let maxB = -Infinity;
  let found = false;

  const nodes = mjxSvg.querySelectorAll('path, rect, use, circle, ellipse, polygon, polyline, line, text');
  for (const node of nodes) {
    if (node.closest?.('defs, mjx-assistive-mml, [data-mml-node="merror"], [data-mml-node="mphantom"], .mg-slot-overlay, .mg-sel-overlay')) {
      continue;
    }
    if (node.classList?.contains?.('mg-katex-caret')) continue;
    if (node.tagName?.toLowerCase?.() === 'rect') {
      const fill = node.getAttribute?.('fill') || '';
      if (fill === '#8b7bfe' || fill.includes('139, 123, 254')) continue;
    }
    const r = node.getBoundingClientRect?.();
    if (!r || (r.width <= 0 && r.height <= 0)) continue;
    if (r.left < minL) minL = r.left;
    if (r.top < minT) minT = r.top;
    if (r.right > maxR) maxR = r.right;
    if (r.bottom > maxB) maxB = r.bottom;
    found = true;
  }

  if (!found) return fallback || null;
  return {
    left: minL,
    top: minT,
    right: maxR,
    bottom: maxB,
    width: Math.max(0, maxR - minL),
    height: Math.max(0, maxB - minT),
  };
}

export function buildBusyTexHtmlMarkup(rendered, displayMode = true, fleqn = false, syncHtml = '', sourceTex = '') {
  if (!rendered || !rendered.dataUrl) return '';
  const style = `width:${rendered.widthEm.toFixed(4)}em;height:${rendered.heightEm.toFixed(4)}em;`;
  const srcVal = sourceTex ? String(sourceTex).trim() : (rendered.tex ? String(rendered.tex).trim() : '');
  const srcAttr = srcVal ? ` data-busytex-src="${escapeHtmlAttr(srcVal)}"` : '';
  const inkBox = rendered.inkBox;
  const inkAttr = (
    inkBox &&
    Number.isFinite(inkBox.leftFrac) &&
    Number.isFinite(inkBox.topFrac) &&
    Number.isFinite(inkBox.widthFrac) &&
    Number.isFinite(inkBox.heightFrac) &&
    inkBox.widthFrac > 0 &&
    inkBox.heightFrac > 0
  )
    ? ` data-ink-box="${inkBox.leftFrac.toFixed(5)},${inkBox.topFrac.toFixed(5)},${inkBox.widthFrac.toFixed(5)},${inkBox.heightFrac.toFixed(5)}"`
    : '';
  const syncBlock = syncHtml ? `<div class="mg-busytex-sync-layer" aria-hidden="true">${syncHtml}</div>` : '';
  return `<div class="mg-busytex-host" data-busytex-display="${displayMode ? '1' : '0'}" data-fleqn="${fleqn ? 'true' : 'false'}"${srcAttr}><span class="mg-busytex-box"><img class="mg-busytex-img" src="${rendered.dataUrl}" alt="" draggable="false" style="${style}"${inkAttr} />${syncBlock}</span></div>`;
}

export function alignBusyTexSyncLayer(hostEl) {
  if (!hostEl) return;
  const box = hostEl.querySelector('.mg-busytex-box') || hostEl;
  const img = box.querySelector('.mg-busytex-img');
  const syncLayer = box.querySelector('.mg-busytex-sync-layer');
  if (!img || !syncLayer) return;

  const mjxSvg = syncLayer.querySelector('mjx-container[jax="SVG"] > svg, svg') || syncLayer.firstElementChild;
  if (!mjxSvg) return;

  syncLayer.style.transform = 'none';
  const mjxContainer = syncLayer.querySelector('mjx-container');
  if (mjxContainer) {
    mjxContainer.style.margin = '0';
    mjxContainer.style.display = 'inline-block';
    mjxContainer.style.textAlign = 'left';
  }

  const imgRect = img.getBoundingClientRect();
  const inkBox = parseInkBoxAttr(img.getAttribute?.('data-ink-box'));
  const imgInkRect = resolveImgInkRect(imgRect, inkBox);
  const svgInkRect = measureSvgInkRect(mjxSvg);
  const boxRect = box.getBoundingClientRect();
  const transform = computeSyncLayerTransform(imgInkRect, svgInkRect, boxRect);
  if (!transform) return;

  syncLayer.style.transform = `translate(${transform.tx.toFixed(2)}px, ${transform.ty.toFixed(2)}px) scale(${transform.sx.toFixed(4)}, ${transform.sy.toFixed(4)})`;
  if (syncLayer.dataset) {
    syncLayer.dataset.btSx = transform.sx.toFixed(4);
    syncLayer.dataset.btSy = transform.sy.toFixed(4);
  }
}

export function updateBusyTexSyncContent(hostEl, syncHtml) {
  if (!hostEl) return null;
  const box = hostEl.querySelector('.mg-busytex-box');
  if (!box) return null;
  let syncLayer = box.querySelector('.mg-busytex-sync-layer');
  if (!syncLayer) {
    syncLayer = document.createElement('div');
    syncLayer.className = 'mg-busytex-sync-layer';
    syncLayer.setAttribute('aria-hidden', 'true');
    box.appendChild(syncLayer);
  }
  syncLayer.innerHTML = syncHtml || '';
  alignBusyTexSyncLayer(hostEl);
  return syncLayer;
}

