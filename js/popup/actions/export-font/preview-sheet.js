import { $ } from '../../../core/dom.js';
import {
  getEngine,
  getBusyTexFallbackEngine,
  render as renderMath,
  ENGINE_BUSYTEX,
  BUSYTEX_FALLBACK_NONE,
} from '../../../core/math-engine.js';
import {
  compileBusyTex,
  getCachedBusyTexResult,
  buildBusyTexHtmlMarkup,
  canKeepStaleBusyTexPreview,
} from '../../../core/busytex/index.js';
import { renderPhpbbHtml } from '../../notepad/index.js';
import { convertNotepadToLatex, buildEditorLatexDocument } from '../export-text.js';
import {
  buildExportContainer,
  prepareExportBusyTexBlocks,
  fitOverflowingExportBlocks,
} from '../export-canvas.js';
import {
  BASE_PX,
  TEX_PAPER_WIDTHS,
  TEX_MARGIN_PADS,
  HTML_THEMES,
  exportModalState,
  clampInt,
  isImageFormat,
  getSourceText,
  getFixedPdfPaperPx,
  getPreviewPaletteAndBg,
} from './state.js';
import { mountPreviewStyleTag, applyPreviewViewportZoom } from './viewport.js';

function buildTexSourceOutput(mode, raw, exportScale) {
  const { modalOpts } = exportModalState;
  const trimmed = raw.trim();
  const texOptions = {
    texOutputMode: modalOpts.texOutputMode,
    delimiter: modalOpts.texDelimiter,
    docClass: modalOpts.texClass,
    paperSize: modalOpts.texPaper,
    margins: modalOpts.texMargins,
    lang: modalOpts.texLang,
  };
  if (mode === 'editor') {
    return buildEditorLatexDocument(trimmed, exportScale, texOptions);
  }
  return convertNotepadToLatex(raw, exportScale, texOptions);
}

function normalizePreviewRootEl(el, { ink = '#111827', soft = '#475569', line = '#cbd5e1' } = {}) {
  if (!el) return el;
  el.style.position = 'static';
  el.style.left = 'auto';
  el.style.top = 'auto';
  el.style.zIndex = 'auto';
  el.style.pointerEvents = 'auto';
  el.style.margin = '0';
  el.style.setProperty('--ink', ink);
  el.style.setProperty('--ink-soft', soft);
  el.style.setProperty('--line', line);
  el.style.color = ink;
  el.style.textShadow = 'none';
  return el;
}

function openDetailsInContainer(rootEl) {
  Array.from(rootEl.querySelectorAll('details.phpbb-hide')).reverse().forEach(det => {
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

function buildHtmlPreviewSheet(mode, raw, exportScale, options = {}) {
  const { modalOpts } = exportModalState;
  const {
    editorEngine = undefined,
    throwOnError = false,
    skipEditorMathRender = false,
    busytexSnapshots = null,
  } = options || {};

  const palette = HTML_THEMES[modalOpts.htmlTheme] || HTML_THEMES.light;
  const wrap = document.createElement('div');
  wrap.className = 'mg-export-html-sheet';
  wrap.style.width = `${clampInt(modalOpts.pageWidthPx, 360, 1600, 780)}px`;
  wrap.style.padding = `${clampInt(modalOpts.paddingPx, 0, 96, 24)}px`;
  wrap.style.fontSize = `${(16 * exportScale).toFixed(1)}px`;
  wrap.style.lineHeight = '1.7';
  wrap.style.color = palette.ink;
  wrap.style.background = palette.bg;
  wrap.style.boxSizing = 'border-box';
  wrap.style.setProperty('--ink', palette.ink);
  wrap.style.setProperty('--ink-soft', palette.soft);
  wrap.style.setProperty('--line', palette.line);

  if (mode === 'editor') {
    const eq = document.createElement('div');
    eq.className = 'mg-html-eq';
    eq.style.fontSize = `${(20 * exportScale).toFixed(1)}px`;
    eq.style.textAlign = modalOpts.alignLeft ? 'left' : 'center';
    if (!skipEditorMathRender) {
      renderMath(raw.trim(), eq, {
        engine: editorEngine,
        throwOnError,
        displayMode: true,
        fleqn: modalOpts.alignLeft,
      });
    }
    wrap.appendChild(eq);
  } else {
    const body = document.createElement('div');
    body.className = 'phpbb-preview-body phpbb-export-root';
    body.setAttribute('data-export-transparent', 'false');
    body.innerHTML = renderPhpbbHtml(raw, true, { busytexSnapshots });
    openDetailsInContainer(body);
    wrap.appendChild(body);
  }
  return wrap;
}

function collectModalNotepadBusyTexSnapshots(sheet) {
  const collected = [];
  const collectFrom = root => {
    if (!root) return;
    root.querySelectorAll('.np-math-display, .np-math-inline').forEach(block => {
      const img = block.querySelector('.mg-busytex-img, .mg-busytex-export-img');
      if (!img) return;
      const host = block.querySelector('.mg-busytex-host[data-busytex-src]');
      const inner = (host?.getAttribute('data-busytex-src') || img.getAttribute('alt') || '').trim();
      if (!inner) return;
      const clone = img.cloneNode(true);
      const rawWidthEm = Number(img.dataset?.mgWidthEm);
      if (img.classList.contains('mg-busytex-export-img') && Number.isFinite(rawWidthEm) && rawWidthEm > 0) {
        clone.classList.remove('mg-busytex-export-img');
        clone.style.width = `${rawWidthEm.toFixed(4)}em`;
      }
      clone.style.opacity = '0.72';
      clone.style.filter = 'none';
      const wrap = document.createElement('div');
      wrap.className = 'mg-busytex-host';
      wrap.setAttribute('data-mg-busytex-stale', '1');
      wrap.setAttribute('data-busytex-src', inner);
      wrap.appendChild(clone);
      collected.push({
        inner,
        display: block.getAttribute('data-np-display') === '1',
        markup: wrap.outerHTML,
        used: false,
      });
    });
  };
  collectFrom(sheet);
  if (!collected.length) {
    collectFrom($('#notepad-preview'));
  }
  return collected.length ? collected : null;
}

function applyBusyTexEditorMarkup(targetHost, res, format, scaleFactor, isStale = false, alignLeft = exportModalState.modalOpts.alignLeft, darkBg = false) {
  if (!targetHost || !res?.dataUrl) return;
  const scaledRes = scaleFactor && Math.abs(scaleFactor - 1) > 0.001
    ? {
        ...res,
        widthEm: (Number(res.widthEm) || 0) * scaleFactor,
        heightEm: (Number(res.heightEm) || 0) * scaleFactor,
      }
    : res;

  if (format !== 'html') {
    targetHost.style.fontSize = '24px';
  }
  targetHost.innerHTML = buildBusyTexHtmlMarkup(scaledRes, true, alignLeft, '', res.tex || '');
  const host = targetHost.querySelector('.mg-busytex-host');
  if (host) {
    if (isStale) host.setAttribute('data-mg-busytex-stale', '1');
    else host.removeAttribute('data-mg-busytex-stale');
  }
  targetHost.querySelectorAll('.mg-busytex-img').forEach(img => {
    img.style.filter = darkBg ? 'invert(1)' : 'none';
    if (isStale) img.style.opacity = '0.72';
  });
}

export function renderExportPreview() {
  const sheet = $('#export-print-sheet');
  const slot = $('#export-print-canvas-slot');
  if (!sheet) return;

  const seq = ++exportModalState.renderSeq;
  clearTimeout(exportModalState.busyTexDebounceTimer);
  exportModalState.busyTexDebounceTimer = null;

  mountPreviewStyleTag();

  const { currentPx, currentMode, currentFormat, showTexCode, modalOpts } = exportModalState;
  const raw = getSourceText(currentMode);
  const trimmed = raw.trim();
  const exportScale = currentPx / BASE_PX;
  const engine = getEngine();
  const busytexSnapshots = (engine === ENGINE_BUSYTEX && currentMode === 'notepad')
    ? collectModalNotepadBusyTexSnapshots(sheet)
    : null;

  const palette = getPreviewPaletteAndBg();
  const fixedPdf = getFixedPdfPaperPx();
  const isTexDocPreview = currentFormat === 'tex' && (currentMode === 'notepad' || modalOpts.texOutputMode === 'document');

  sheet.innerHTML = '';
  sheet.className = 'mg-export-print-sheet';
  sheet.classList.toggle('is-transparent', palette.isTransparent);
  sheet.classList.toggle('is-pdf', currentFormat === 'pdf');
  sheet.classList.toggle('is-svg', currentFormat === 'svg');
  sheet.classList.toggle('is-html', currentFormat === 'html');
  sheet.classList.toggle('is-tex', currentFormat === 'tex');
  sheet.style.backgroundColor = palette.isTransparent ? '' : palette.bgCss;
  sheet.style.color = palette.ink;
  sheet.style.setProperty('--ink', palette.ink);
  sheet.style.setProperty('--ink-soft', palette.soft);
  sheet.style.setProperty('--line', palette.line);

  if (slot) {
    if (isImageFormat() && modalOpts.customDims) {
      slot.style.background = palette.isTransparent ? '' : palette.bgCss;
      slot.classList.toggle('is-transparent-frame', palette.isTransparent);
    } else {
      slot.style.background = '';
      slot.classList.remove('is-transparent-frame');
    }
  }

  if (!trimmed) {
    const empty = document.createElement('div');
    empty.className = 'mg-export-preview-empty';
    empty.textContent = 'Το περιεχόμενο είναι κενό.';
    sheet.appendChild(empty);
    applyPreviewViewportZoom();
    return;
  }

  if (currentFormat === 'tex' && showTexCode) {
    const pre = document.createElement('pre');
    pre.className = 'mg-export-tex-code';
    pre.textContent = buildTexSourceOutput(currentMode, raw, exportScale);
    sheet.appendChild(pre);
    applyPreviewViewportZoom();
    return;
  }

  const containerPageWidth = fixedPdf
    ? Math.max(240, fixedPdf.pxW - fixedPdf.marginPx * 2)
    : (isTexDocPreview
        ? Math.max(320, (TEX_PAPER_WIDTHS[modalOpts.texPaper] || 595) - (TEX_MARGIN_PADS[modalOpts.texMargins] || 44) * 2)
        : clampInt(modalOpts.pageWidthPx, 360, 1600, currentFormat === 'html' ? 780 : 720));

  const containerPaddingPx = (fixedPdf || isTexDocPreview)
    ? 0
    : clampInt(modalOpts.paddingPx, 0, 96, currentFormat === 'svg' ? 12 : (currentMode === 'notepad' ? 28 : 24));

  let contentRoot = null;
  const btScale = currentFormat === 'html' ? 1 : exportScale;
  const btPad = currentFormat === 'html'
    ? 4
    : (fixedPdf ? 0 : Math.round(containerPaddingPx));
  const btBg = palette.isTransparent ? null : palette.bgCss;
  const fbEngine = engine === ENGINE_BUSYTEX ? getBusyTexFallbackEngine() : engine;

  let exactBtCached = null;
  let staleBtCandidate = null;
  if (engine === ENGINE_BUSYTEX && currentMode === 'editor') {
    exactBtCached = getCachedBusyTexResult(trimmed, {
      displayMode: true,
      fleqn: modalOpts.alignLeft,
      scale: btScale,
      pdfScale: 4,
      padPx: btPad,
      bgColor: btBg,
      textColor: palette.darkBg ? palette.ink : null,
    });
    if (!exactBtCached?.ok || !exactBtCached.dataUrl) {
      exactBtCached = null;
      const lastBt = exportModalState.lastModalBusyTexEditor;
      if (lastBt && lastBt.res?.dataUrl && canKeepStaleBusyTexPreview(lastBt.tex, trimmed)) {
        staleBtCandidate = lastBt;
      } else {
        const baseCached = getCachedBusyTexResult(trimmed, {
          displayMode: true,
          fleqn: modalOpts.alignLeft,
        });
        if (baseCached?.ok && baseCached.dataUrl) {
          staleBtCandidate = { tex: trimmed, res: baseCached, scale: 1 };
        }
      }
    }
  }

  const buildContainerWithOpts = opts => {
    if (currentFormat === 'html') {
      return buildHtmlPreviewSheet(currentMode, raw, exportScale, opts);
    }
    const bgMode = palette.isTransparent ? 'transparent' : 'white';
    return normalizePreviewRootEl(
      buildExportContainer(currentMode, raw, bgMode, exportScale, {
        ...opts,
        pageWidthPx: containerPageWidth,
        paddingPx: containerPaddingPx,
        bgColor: palette.bgCss,
        alignLeft: modalOpts.alignLeft,
      }),
      palette
    );
  };

  if (engine === ENGINE_BUSYTEX && currentMode === 'editor') {
    if (exactBtCached) {
      contentRoot = buildContainerWithOpts({ skipEditorMathRender: true, skipMathRender: true });
      const targetHost = currentFormat === 'html' ? contentRoot.querySelector('.mg-html-eq') : contentRoot;
      applyBusyTexEditorMarkup(targetHost, exactBtCached, currentFormat, 1, false, modalOpts.alignLeft, false);
    } else if (fbEngine === BUSYTEX_FALLBACK_NONE) {
      contentRoot = buildContainerWithOpts({ skipEditorMathRender: true, skipMathRender: true });
      const targetHost = currentFormat === 'html' ? contentRoot.querySelector('.mg-html-eq') : contentRoot;
      if (staleBtCandidate) {
        const ratio = btScale / Math.max(0.25, staleBtCandidate.scale || 1);
        applyBusyTexEditorMarkup(targetHost, staleBtCandidate.res, currentFormat, ratio, true, modalOpts.alignLeft, palette.darkBg);
      } else if (targetHost) {
        targetHost.innerHTML = '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
      }
    } else {
      let fbRendered = false;
      try {
        contentRoot = buildContainerWithOpts({
          editorEngine: fbEngine,
          engine: fbEngine,
          throwOnError: true,
          skipEditorMathRender: false,
          skipMathRender: false,
        });
        fbRendered = true;
      } catch {
        fbRendered = false;
      }
      if (!fbRendered) {
        contentRoot = buildContainerWithOpts({ skipEditorMathRender: true, skipMathRender: true });
        const targetHost = currentFormat === 'html' ? contentRoot.querySelector('.mg-html-eq') : contentRoot;
        if (staleBtCandidate) {
          const ratio = btScale / Math.max(0.25, staleBtCandidate.scale || 1);
          applyBusyTexEditorMarkup(targetHost, staleBtCandidate.res, currentFormat, ratio, true, modalOpts.alignLeft, palette.darkBg);
        } else if (targetHost) {
          targetHost.innerHTML = '<span class="mg-busytex-pending-pill">BusyTeX…</span>';
        }
      }
    }
  } else {
    try {
      contentRoot = buildContainerWithOpts({ busytexSnapshots });
    } catch {
      const errFallback = document.createElement('div');
      errFallback.className = 'mg-export-preview-empty';
      errFallback.textContent = trimmed;
      sheet.appendChild(errFallback);
      applyPreviewViewportZoom();
      return;
    }
  }

  if (palette.darkBg) {
    contentRoot.querySelectorAll('.mg-busytex-img').forEach(img => {
      if (!exactBtCached) img.style.filter = 'invert(1)';
    });
  }

  if (currentFormat === 'pdf') {
    const paper = document.createElement('div');
    paper.className = 'mg-export-pdf-paper';
    const marginBox = document.createElement('div');
    marginBox.className = 'mg-export-pdf-margin-guide';
    if (fixedPdf) {
      paper.classList.add('is-fixed-paper');
      paper.style.width = `${fixedPdf.pxW}px`;
      paper.style.minHeight = `${fixedPdf.pxH}px`;
      paper.style.padding = `${fixedPdf.marginPx}px`;
      if (currentMode === 'editor') {
        contentRoot.style.width = '100%';
        contentRoot.style.display = 'flex';
        contentRoot.style.justifyContent = modalOpts.alignLeft ? 'flex-start' : 'center';
      }
    }
    marginBox.appendChild(contentRoot);
    paper.appendChild(marginBox);
    sheet.appendChild(paper);
  } else if (currentFormat === 'tex') {
    const texPaper = document.createElement('div');
    texPaper.className = 'mg-export-tex-paper';
    if (isTexDocPreview) {
      const paperW = TEX_PAPER_WIDTHS[modalOpts.texPaper] || 595;
      const pad = TEX_MARGIN_PADS[modalOpts.texMargins] || 44;
      texPaper.style.width = `${paperW}px`;
      texPaper.style.minWidth = `${paperW}px`;
      texPaper.style.padding = `${pad}px`;
    } else {
      texPaper.style.minWidth = '0';
      texPaper.style.padding = '32px 40px';
    }
    texPaper.appendChild(contentRoot);
    sheet.appendChild(texPaper);
  } else {
    sheet.appendChild(contentRoot);
  }

  if (currentMode === 'notepad') {
    fitOverflowingExportBlocks(contentRoot);
  }
  contentRoot.querySelectorAll('img').forEach(img => {
    if (!img.complete) {
      const refreshOnImg = () => {
        if (seq !== exportModalState.renderSeq) return;
        if (currentMode === 'notepad') fitOverflowingExportBlocks(contentRoot);
        applyPreviewViewportZoom();
      };
      img.addEventListener('load', refreshOnImg, { once: true });
      img.addEventListener('error', refreshOnImg, { once: true });
    }
  });
  applyPreviewViewportZoom();
  requestAnimationFrame(() => {
    if (seq !== exportModalState.renderSeq) return;
    applyPreviewViewportZoom();
  });

  const needsBusyTexAsync = engine === ENGINE_BUSYTEX && (
    (currentMode === 'editor' && !exactBtCached) ||
    (currentMode === 'notepad' && Boolean(contentRoot.querySelector('.np-math-display[data-np-cstart], .np-math-inline[data-np-cstart]')))
  );
  if (needsBusyTexAsync) {
    const modalRef = $('#export-font-modal');
    const shouldAbortCompile = () => seq !== exportModalState.renderSeq || !modalRef?.classList?.contains('active');
    exportModalState.busyTexDebounceTimer = setTimeout(async () => {
      if (shouldAbortCompile()) return;
      try {
        if (currentMode === 'editor') {
          const res = await compileBusyTex(trimmed, {
            displayMode: true,
            fleqn: modalOpts.alignLeft,
            scale: btScale,
            pdfScale: 4,
            padPx: btPad,
            bgColor: btBg,
            textColor: palette.darkBg ? palette.ink : null,
            useCache: true,
            shouldAbort: shouldAbortCompile,
          });
          if (shouldAbortCompile() || !res?.ok) return;
          exportModalState.lastModalBusyTexEditor = { tex: trimmed, res, scale: btScale };
          const targetHost = currentFormat === 'html'
            ? contentRoot.querySelector('.mg-html-eq')
            : contentRoot;
          applyBusyTexEditorMarkup(targetHost, res, currentFormat, 1, false, modalOpts.alignLeft, false);
        } else {
          await prepareExportBusyTexBlocks(contentRoot, raw, { shouldAbort: shouldAbortCompile });
          if (shouldAbortCompile()) return;
          if (palette.darkBg) {
            contentRoot.querySelectorAll('.mg-busytex-img').forEach(img => { img.style.filter = 'invert(1)'; });
          }
          fitOverflowingExportBlocks(contentRoot);
        }
        applyPreviewViewportZoom();
      } catch (err) {
        if (err?.mgAborted) return;
      }
    }, 90);
  }
}
