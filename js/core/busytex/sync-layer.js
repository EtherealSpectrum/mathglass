function escapeHtmlAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildBusyTexHtmlMarkup(rendered, displayMode = true, fleqn = false, syncHtml = '', sourceTex = '') {
  if (!rendered || !rendered.dataUrl) return '';
  const style = `width:${rendered.widthEm.toFixed(4)}em;height:${rendered.heightEm.toFixed(4)}em;`;
  const srcVal = sourceTex ? String(sourceTex).trim() : (rendered.tex ? String(rendered.tex).trim() : '');
  const srcAttr = srcVal ? ` data-busytex-src="${escapeHtmlAttr(srcVal)}"` : '';
  const syncBlock = syncHtml ? `<div class="mg-busytex-sync-layer" aria-hidden="true">${syncHtml}</div>` : '';
  return `<div class="mg-busytex-host" data-busytex-display="${displayMode ? '1' : '0'}" data-fleqn="${fleqn ? 'true' : 'false'}"${srcAttr}><span class="mg-busytex-box"><img class="mg-busytex-img" src="${rendered.dataUrl}" alt="" draggable="false" style="${style}" />${syncBlock}</span></div>`;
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
  const svgRect = mjxSvg.getBoundingClientRect();
  if (imgRect.width <= 0 || imgRect.height <= 0 || svgRect.width <= 0 || svgRect.height <= 0) return;

  const boxRect = box.getBoundingClientRect();
  const sx = imgRect.width / svgRect.width;
  const sy = imgRect.height / svgRect.height;

  const offLeft = svgRect.left - boxRect.left;
  const offTop = svgRect.top - boxRect.top;
  const imgLeft = imgRect.left - boxRect.left;
  const imgTop = imgRect.top - boxRect.top;

  const tx = imgLeft - offLeft * sx;
  const ty = imgTop - offTop * sy;

  syncLayer.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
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
