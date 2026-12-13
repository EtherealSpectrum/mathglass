// Canvas-based exports — PNG / PDF / SVG. Χρησιμοποιεί html2canvas, jsPDF και BusyTeX PDF/canvas.
import { state } from '../settings/index.js';
import { translateLatexErrorToGreek } from '../../core/errors.js';
import { render as renderMath, getEngine, ENGINE_BUSYTEX } from '../../core/math-engine.js';
import { compileBusyTex } from '../../core/busytex/index.js';
import { renderPhpbbHtml } from '../notepad/index.js';
import { blobToDataUrl } from './shared.js';
import { mountExportStyleTag } from './export-css.js';

export function getActiveExportScale(explicitScale = null) {
  const raw = explicitScale ?? state.exportScale ?? 1;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 1;
  return Math.max(0.5, Math.min(3.0, Math.round(num * 10000) / 10000));
}

export function isDarkHexColor(hex) {
  const clean = String(hex || '').replace(/^#/, '').trim();
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return false;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.45;
}

export function resampleCanvasToDimensions(srcCanvas, targetWidth, targetHeight, fillCss = null, fitMode = 'contain', preferredContentWidth = null) {
  const w = Math.max(1, Math.round(Number(targetWidth) || srcCanvas.width));
  const h = Math.max(1, Math.round(Number(targetHeight) || srcCanvas.height));
  if (w === srcCanvas.width && h === srcCanvas.height) {
    return srcCanvas;
  }
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return srcCanvas;
  if (fillCss && fillCss !== 'transparent') {
    ctx.fillStyle = fillCss;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const rawRatio = Math.min(w / Math.max(1, srcCanvas.width), h / Math.max(1, srcCanvas.height));
  let ratio = rawRatio;
  if (fitMode === 'center') {
    const maxScaleRatio = (Number(preferredContentWidth) > 0)
      ? (Number(preferredContentWidth) / Math.max(1, srcCanvas.width))
      : 1;
    ratio = Math.min(rawRatio, maxScaleRatio);
  }
  const drawW = srcCanvas.width * ratio;
  const drawH = srcCanvas.height * ratio;
  const dx = (w - drawW) / 2;
  const dy = (h - drawH) / 2;
  ctx.drawImage(srcCanvas, dx, dy, drawW, drawH);
  return out;
}

export async function fetchExternalImageAsDataUrl(url) {
  if (!url || url.startsWith('data:')) return url;
  if (window.mathglassDesktop?.fetchImageDataUrl) {
    try {
      const viaDesktop = await window.mathglassDesktop.fetchImageDataUrl(url);
      if (viaDesktop) return viaDesktop;
    } catch { }
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal, referrerPolicy: 'no-referrer' }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0 || blob.size > 15 * 1024 * 1024) return null;
    if (blob.type && !blob.type.startsWith('image/')) return null;
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
}

export async function waitForImgElement(img, timeoutMs = 5000) {
  if (!img) return;
  if (!img.complete) {
    await new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(t);
        img.removeEventListener('load', finish);
        img.removeEventListener('error', finish);
        resolve();
      };
      const t = setTimeout(finish, timeoutMs);
      img.addEventListener('load', finish, { once: true });
      img.addEventListener('error', finish, { once: true });
    });
  }
  if (typeof img.decode === 'function' && img.naturalWidth > 0) {
    try { await img.decode(); } catch { }
  }
}

export async function prepareExportImages(rootEl) {
  const imgs = Array.from(rootEl.querySelectorAll('img'));
  if (!imgs.length) return;
  await Promise.all(imgs.map(async img => {
    const rawSrc = img.getAttribute('src') || img.src || '';
    if (!rawSrc || rawSrc.startsWith('data:')) {
      await waitForImgElement(img);
      return;
    }
    const dataUrl = await fetchExternalImageAsDataUrl(rawSrc);
    if (dataUrl) {
      img.setAttribute('src', dataUrl);
      await waitForImgElement(img);
    } else {
      img.dataset.mgUntrustedExternal = '1';
      await waitForImgElement(img, 3000);
    }
  }));
}

export async function prepareExportBusyTexBlocks(rootEl, rawNotepadSource, options = {}) {
  if (!rootEl || getEngine() !== ENGINE_BUSYTEX) return;
  const { shouldAbort = null } = options;
  const blocks = Array.from(
    rootEl.querySelectorAll('.np-math-display[data-np-cstart], .np-math-inline[data-np-cstart]')
  );
  if (!blocks.length) return;

  const src = String(rawNotepadSource ?? '');
  for (const block of blocks) {
    if (typeof shouldAbort === 'function' && shouldAbort()) return;
    if (block.querySelector('img.mg-busytex-export-img')) continue;

    const cs = Number(block.getAttribute('data-np-cstart'));
    const ce = Number(block.getAttribute('data-np-cend'));
    const disp = block.getAttribute('data-np-display') === '1';
    const inner = src.slice(cs, ce).trim();
    if (!inner) continue;

    // Remove any cached sync layer and render clean transparent BusyTeX image
    let btRes = null;
    try {
      btRes = await compileBusyTex(inner, {
        displayMode: disp,
        scale: 1,
        pdfScale: 4,
        padPx: 2,
        bgColor: null,
        textColor: null,
        useCache: true,
        shouldAbort,
      });
    } catch (err) {
      if (err?.mgAborted) return;
      btRes = null;
    }
    if (typeof shouldAbort === 'function' && shouldAbort()) return;
    if (!btRes?.ok || !btRes.dataUrl) continue;

    const img = document.createElement('img');
    img.className = 'mg-busytex-img mg-busytex-export-img';
    img.setAttribute('src', btRes.dataUrl);
    img.setAttribute('alt', inner);
    img.setAttribute('draggable', 'false');
    img.dataset.mgWidthEm = String(btRes.widthEm);
    img.dataset.mgHeightEm = String(btRes.heightEm);
    img.style.width = `${(btRes.widthEm * 1.21).toFixed(4)}em`;
    img.style.height = 'auto';
    img.style.verticalAlign = 'middle';
    img.style.filter = 'none';

    block.textContent = '';
    block.appendChild(img);
  }
}

export function getAvailableBlockWidth(el, rootEl) {
  const rcs = getComputedStyle(rootEl);
  const rpad = (parseFloat(rcs.paddingLeft) || 0) + (parseFloat(rcs.paddingRight) || 0);
  const rootAvail = Math.max(120, rootEl.clientWidth - rpad);

  let selfPad = 0;
  const elCs = getComputedStyle(el);
  if (elCs.display === 'block' || elCs.display === 'flex' || elCs.display === 'list-item') {
    selfPad = (parseFloat(elCs.paddingLeft) || 0) + (parseFloat(elCs.paddingRight) || 0)
      + (parseFloat(elCs.borderLeftWidth) || 0) + (parseFloat(elCs.borderRightWidth) || 0);
  }

  let p = el.parentElement;
  while (p && p !== rootEl) {
    const cs = getComputedStyle(p);
    if (cs.display === 'block' || cs.display === 'flex' || cs.display === 'list-item' || p.tagName === 'TD' || p.tagName === 'TH') {
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const bw = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
      const avail = Math.min(rootAvail, p.clientWidth - pad - bw) - selfPad;
      if (avail > 40) return avail;
    }
    p = p.parentElement;
  }
  return Math.max(40, rootAvail - selfPad);
}

export function fitOverflowingExportBlocks(rootEl) {
  for (let pass = 0; pass < 2; pass++) {
    for (const tbl of rootEl.querySelectorAll('table.phpbb-table')) {
      const avail = getAvailableBlockWidth(tbl, rootEl);
      if (tbl.scrollWidth > avail + 1) {
        const curFs = parseFloat(getComputedStyle(tbl).fontSize) || 15;
        const ratio = avail / tbl.scrollWidth;
        const nextFs = Math.max(8.5, Math.floor(curFs * ratio * 0.96 * 10) / 10);
        tbl.style.setProperty('font-size', `${nextFs}px`, 'important');
        tbl.style.setProperty('table-layout', 'fixed', 'important');
      }
    }

    for (const block of rootEl.querySelectorAll('.np-math-display, .np-math-inline')) {
      const btImg = block.querySelector('img.mg-busytex-export-img, img.mg-busytex-img');
      if (btImg) {
        btImg.style.setProperty('max-width', 'none', 'important');
        if (btImg.dataset.mgFitted !== '1') {
          btImg.style.setProperty('height', 'auto', 'important');
        }
        const avail = getAvailableBlockWidth(block, rootEl);
        const rect = btImg.getBoundingClientRect();
        const curW = rect.width || parseFloat(btImg.style.width) || 0;
        if (curW > avail + 1) {
          const natAspect = (btImg.naturalWidth > 0 && btImg.naturalHeight > 0)
            ? (btImg.naturalWidth / btImg.naturalHeight)
            : ((Number(btImg.dataset.mgWidthEm) > 0 && Number(btImg.dataset.mgHeightEm) > 0)
              ? (Number(btImg.dataset.mgWidthEm) / Number(btImg.dataset.mgHeightEm))
              : (rect.height > 0 ? curW / rect.height : 1));
          const nextW = Math.max(24, avail * 0.96);
          const nextH = nextW / natAspect;
          btImg.style.setProperty('width', `${nextW.toFixed(2)}px`, 'important');
          btImg.style.setProperty('height', `${nextH.toFixed(2)}px`, 'important');
          btImg.dataset.mgFitted = '1';
        }
        continue;
      }

      const mathEl = block.querySelector('mjx-container[jax="SVG"], .katex');
      if (!mathEl) continue;
      const avail = getAvailableBlockWidth(block, rootEl);
      const innerSvg = mathEl.querySelector('svg') || mathEl.querySelector('.katex-html') || mathEl;
      const innerMax = Array.from(mathEl.querySelectorAll('.mtable, .base, svg')).reduce(
        (mx, node) => Math.max(mx, node.getBoundingClientRect().width, node.scrollWidth || 0),
        0
      );
      const needed = Math.max(mathEl.scrollWidth || 0, innerSvg.scrollWidth || 0, mathEl.getBoundingClientRect().width, innerMax);
      if (needed > avail + 1) {
        const curFs = parseFloat(getComputedStyle(mathEl).fontSize) || 16;
        const ratio = avail / needed;
        const nextFs = Math.max(4, Math.floor(curFs * ratio * 0.96 * 10) / 10);
        if (nextFs < curFs - 0.05) {
          mathEl.style.setProperty('font-size', `${nextFs}px`, 'important');
        }
      }
    }

    for (const img of rootEl.querySelectorAll('img:not(.mg-busytex-img)')) {
      const avail = getAvailableBlockWidth(img, rootEl);
      const declaredW = parseFloat(img.style.width) || 0;
      const declaredH = parseFloat(img.style.height) || 0;
      if (declaredW > avail + 1 && declaredH > 0) {
        const nextW = Math.max(24, avail * 0.98);
        const ratio = nextW / declaredW;
        img.style.setProperty('max-width', 'none', 'important');
        img.style.setProperty('width', `${nextW.toFixed(2)}px`, 'important');
        img.style.setProperty('height', `${(declaredH * ratio).toFixed(2)}px`, 'important');
      } else if (img.style.height && img.style.height !== 'auto') {
        const rect = img.getBoundingClientRect();
        if (rect.width > avail + 1 || (declaredW > 0 && rect.width < declaredW - 1)) {
          img.style.setProperty('height', 'auto', 'important');
        }
      }
    }
  }
}

export function buildExportContainer(mode, content, bgMode = 'white', exportScale = null, options = {}) {
  const charScale = getActiveExportScale(exportScale);
  const {
    engine = undefined,
    throwOnError = true,
    skipMathRender = false,
    busytexSnapshots = null,
    pageWidthPx = 720,
    paddingPx = null,
    bgColor = null,
    alignLeft = state.alignLeft,
  } = options || {};

  const isTransparent = bgMode === 'transparent' || bgColor === 'transparent';
  const customBg = (!isTransparent && bgColor && bgColor !== '#ffffff' && bgColor !== 'white') ? bgColor : null;
  const bgCss = isTransparent ? 'transparent' : (customBg || '#ffffff');
  const darkBg = Boolean(customBg && isDarkHexColor(customBg));
  const inkColor = darkBg ? '#f8fafc' : '#111827';
  const softInk = darkBg ? '#cbd5e1' : '#475569';
  const lineCol = darkBg ? '#334155' : '#cbd5e1';

  const temp = document.createElement('div');
  temp.style.cssText = `position:fixed;left:-10000px;top:0;z-index:-1;pointer-events:none;background-color:${bgCss};color:${inkColor};text-shadow:none;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;`;
  temp.style.setProperty('--ink', inkColor);
  temp.style.setProperty('--ink-soft', softInk);
  temp.style.setProperty('--line', lineCol);

  if (mode === 'editor') {
    const padPx = Number.isFinite(Number(paddingPx)) ? Math.max(0, Number(paddingPx)) : 24;
    const padX = Math.round(padPx * (padPx > 0 ? 1.15 : 1));
    temp.style.display = 'inline-block';
    temp.style.padding = `${Math.round(padPx)}px ${padX}px`;
    temp.style.fontSize = `${(24 * charScale).toFixed(2)}px`;
    if (!skipMathRender) {
      try {
        renderMath(content.trim(), temp, {
          engine,
          throwOnError,
          displayMode: true,
          fleqn: Boolean(alignLeft),
        });
      } catch (e) {
        throw new Error(translateLatexErrorToGreek(e));
      }
    }
  } else {
    const fixedWidth = Math.max(320, Math.min(2000, Math.round(Number(pageWidthPx) || 720)));
    const padPx = Number.isFinite(Number(paddingPx)) ? Math.max(0, Number(paddingPx)) : 28;
    const padX = Math.round(padPx * (padPx > 0 ? 1.12 : 1));
    temp.className = 'phpbb-preview-body phpbb-export-root';
    temp.setAttribute('data-export-transparent', isTransparent ? 'true' : 'false');
    temp.setAttribute('data-export-layout', 'fixed');
    temp.style.width = `${fixedWidth}px`;
    temp.style.padding = `${Math.round(padPx)}px ${padX}px`;
    temp.style.fontSize = `${(15 * charScale).toFixed(2)}px`;
    temp.style.lineHeight = '1.7';
    temp.style.whiteSpace = 'pre-wrap';
    temp.style.wordBreak = 'break-word';
    temp.innerHTML = renderPhpbbHtml(content, true, { busytexSnapshots });
    // Μετατροπή <details class="phpbb-hide"> σε καθαρό ανοιχτό <div> για αξιόπιστη απόδοση σε PNG/PDF/SVG
    Array.from(temp.querySelectorAll('details.phpbb-hide')).reverse().forEach(det => {
      const box = document.createElement('div');
      box.className = det.className;
      const sum = det.querySelector(':scope > summary');
      if (sum) {
        const header = document.createElement('div');
        header.className = 'phpbb-hide-summary';
        const arrow = document.createElement('span');
        arrow.textContent = '▾';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.style.cssText = 'font-size:0.85em;opacity:0.75;line-height:1;';
        header.appendChild(arrow);
        while (sum.firstChild) header.appendChild(sum.firstChild);
        box.appendChild(header);
      }
      const body = det.querySelector(':scope > .phpbb-hide-body');
      if (body) box.appendChild(body);
      det.replaceWith(box);
    });
  }
  return temp;
}

export async function exportCanvas(mode, content, scale, bgMode = 'white', exportScale = null, options = {}) {
  const charScale = getActiveExportScale(exportScale);
  const {
    resolutionScale = scale,
    targetWidth = null,
    targetHeight = null,
    targetFitMode = 'contain',
    paddingPx = null,
    pageWidthPx = 720,
    bgColor = null,
    alignLeft = state.alignLeft,
  } = options || {};

  const isTransparent = bgMode === 'transparent' || bgColor === 'transparent';
  const effectiveBg = isTransparent ? null : (bgColor || '#ffffff');
  const darkBg = Boolean(effectiveBg && isDarkHexColor(effectiveBg));
  const inkColor = darkBg ? '#f8fafc' : '#111827';
  const effectiveResScale = Math.max(1, Math.min(4, Number(resolutionScale) || scale || 3));

  if (mode === 'editor' && getEngine() === ENGINE_BUSYTEX) {
    const padPx = Number.isFinite(Number(paddingPx)) ? Math.max(0, Number(paddingPx)) : Math.round(14 * charScale);
    const res = await compileBusyTex(content.trim(), {
      displayMode: true,
      fleqn: Boolean(alignLeft),
      scale: charScale,
      pdfScale: Math.max(2, Math.min(6, Math.round(effectiveResScale * 1.5))),
      padPx,
      bgColor: effectiveBg,
      textColor: darkBg ? inkColor : null,
      useCache: false,
    });
    if (res?.canvas) {
      let outCanvas = res.canvas;
      if (Number(targetWidth) > 0 && Number(targetHeight) > 0) {
        const preferredW = Math.round(((Number(res.widthEm) || 0) * 24 + padPx * 2) * effectiveResScale);
        outCanvas = resampleCanvasToDimensions(outCanvas, targetWidth, targetHeight, effectiveBg, targetFitMode, preferredW);
      }
      outCanvas._mgScale = effectiveResScale;
      return outCanvas;
    }
  }

  const styleTag = mountExportStyleTag();
  const temp = buildExportContainer(mode, content, bgMode, charScale, {
    pageWidthPx,
    paddingPx,
    bgColor: effectiveBg || 'transparent',
    alignLeft,
  });
  document.body.appendChild(temp);
  try {
    if (mode === 'notepad' && getEngine() === ENGINE_BUSYTEX) {
      await prepareExportBusyTexBlocks(temp, content);
    }
    await prepareExportImages(temp);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    try { await document.fonts?.ready; } catch {}
    if (mode === 'notepad') {
      fitOverflowingExportBlocks(temp);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    const rect = temp.getBoundingClientRect();
    const w = Math.max(1, Math.ceil(rect.width));
    const h = Math.max(1, Math.ceil(rect.height));
    const safeScale = Math.max(1, Math.min(effectiveResScale, Math.floor(Math.min(12000 / h, 12000 / w) * 10) / 10));
    const canvas = await html2canvas(temp, {
      backgroundColor: effectiveBg,
      scale: safeScale,
      x: 0,
      y: 0,
      width: w,
      height: h,
      scrollX: 0,
      scrollY: 0,
      windowWidth: Math.max(w + 40, 1024),
      windowHeight: Math.max(h + 40, 768),
      logging: false,
      useCORS: true,
      onclone: (_doc, cloned) => {
        const docEl = _doc.documentElement;
        docEl.setAttribute('data-theme', 'light');
        docEl.removeAttribute('data-transparent');
        docEl.removeAttribute('data-full-transparent');
        docEl.removeAttribute('data-blur');
        docEl.removeAttribute('data-desktop');
        docEl.removeAttribute('data-maximized');
        docEl.style.cssText = `margin:0!important;padding:0!important;width:${w}px!important;height:${h}px!important;min-width:0!important;min-height:0!important;overflow:visible!important;background:transparent!important;`;
        _doc.body.className = '';
        _doc.body.style.cssText = `margin:0!important;padding:0!important;display:block!important;width:${w}px!important;height:${h}px!important;min-width:0!important;min-height:0!important;overflow:visible!important;background:transparent!important;`;
        Array.from(_doc.body.children).forEach(ch => {
          if (ch !== cloned && ch.tagName !== 'STYLE' && ch.tagName !== 'LINK') {
            ch.style.setProperty('display', 'none', 'important');
          }
        });
        cloned.style.position = 'relative';
        cloned.style.left = '0';
        cloned.style.top = '0';
        cloned.style.right = 'auto';
        cloned.style.bottom = 'auto';
        cloned.style.zIndex = '1';
        cloned.style.margin = '0';
        cloned.style.visibility = 'visible';
        cloned.style.opacity = '1';
        cloned.style.setProperty('--ink', inkColor);
        if (mode === 'editor') {
          cloned.style.display = 'inline-block';
          cloned.style.minWidth = `${w}px`;
          cloned.style.minHeight = `${h}px`;
        }
        cloned.style.textShadow = 'none';
        cloned.querySelectorAll('*').forEach(el => { el.style.textShadow = 'none'; });
        cloned.querySelectorAll('.mg-busytex-img').forEach(el => {
          el.style.filter = darkBg ? 'invert(1)' : 'none';
        });
        cloned.querySelectorAll('.katex-mathml, .mg-busytex-sync-layer').forEach(el => { el.style.display = 'none'; });
        cloned.querySelectorAll('img[data-mg-untrusted-external="1"]').forEach(img => {
          const placeholder = _doc.createElement('span');
          placeholder.textContent = `[Εικόνα: ${img.getAttribute('src') || ''}]`;
          placeholder.style.cssText = 'display:inline-block;padding:4px 8px;border:1px dashed #94a3b8;border-radius:4px;color:#475569;font-size:12px;';
          img.replaceWith(placeholder);
        });
        cloned.querySelectorAll('pre.phpbb-code, .bb-code-block').forEach(el => {
          el.style.setProperty('background-color', darkBg ? 'rgba(255, 255, 255, 0.08)' : (isTransparent ? 'rgba(15, 23, 42, 0.06)' : '#f1f5f9'), 'important');
          el.style.setProperty('color', darkBg ? '#e2e8f0' : '#0f172a', 'important');
          el.style.setProperty('border-color', darkBg ? '#334155' : (isTransparent ? 'rgba(15, 23, 42, 0.25)' : '#cbd5e1'), 'important');
          el.style.whiteSpace = 'pre-wrap';
          el.style.wordBreak = 'break-word';
          el.style.overflow = 'visible';
        });
        cloned.querySelectorAll('.phpbb-hide').forEach(el => {
          el.style.setProperty('border-color', lineCol, 'important');
          el.style.setProperty('background-color', 'transparent', 'important');
        });
        cloned.querySelectorAll('.phpbb-hide > summary, .phpbb-hide > .phpbb-hide-summary').forEach(el => {
          el.style.setProperty('background-color', darkBg ? 'rgba(255, 255, 255, 0.07)' : (isTransparent ? 'rgba(15, 23, 42, 0.06)' : '#f1f5f9'), 'important');
          el.style.setProperty('color', inkColor, 'important');
        });
        cloned.querySelectorAll('.phpbb-hide-body').forEach(el => {
          el.style.setProperty('border-top-color', lineCol, 'important');
          el.style.setProperty('background-color', 'transparent', 'important');
        });
        cloned.querySelectorAll('.phpbb-ggb').forEach(el => {
          el.style.setProperty('background-color', 'rgba(67, 56, 202, 0.08)', 'important');
          el.style.setProperty('border-color', '#4338ca', 'important');
          el.style.setProperty('color', inkColor, 'important');
        });
        cloned.querySelectorAll('svg').forEach(svg => {
          svg.style.color = inkColor;
          if (svg.getAttribute('stroke') === 'currentColor') svg.setAttribute('stroke', inkColor);
          const f = svg.getAttribute('fill');
          if (!f || f === 'currentColor') svg.setAttribute('fill', inkColor);
          svg.querySelectorAll('path, line, rect, polygon, circle, ellipse, polyline').forEach(s => {
            if (s.getAttribute('stroke') === 'currentColor') s.setAttribute('stroke', inkColor);
            if (s.getAttribute('fill') === 'currentColor') s.setAttribute('fill', inkColor);
          });
        });
      },
    });
    let finalCanvas = canvas;
    let finalScale = safeScale;
    if (Number(targetWidth) > 0 && Number(targetHeight) > 0) {
      finalCanvas = resampleCanvasToDimensions(canvas, targetWidth, targetHeight, effectiveBg, targetFitMode);
      finalScale = safeScale;
    }
    finalCanvas._mgScale = finalScale;
    return finalCanvas;
  } finally {
    temp.remove();
    styleTag.remove();
  }
}