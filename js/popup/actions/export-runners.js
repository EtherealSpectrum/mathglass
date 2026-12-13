// runExport — ο κεντρικός dispatcher για όλες τις μορφές εξαγωγής, με υποστήριξη BusyTeX & παραμέτρων μορφής.
import { $ } from '../../core/dom.js';
import { state } from '../settings/index.js';
import { translateAppErrorToGreek } from '../../core/errors.js';
import { renderToString as renderMathToString, renderToMathML, getEngine, ENGINE_BUSYTEX } from '../../core/math-engine.js';
import { compileBusyTex, buildBusyTexHtmlMarkup } from '../../core/busytex/index.js';
import { tokenizeHybridLatex, renderPhpbbHtml } from '../notepad/index.js';
import { feedback, showErrorToast, triggerDownload } from './shared.js';
import { copyText } from './clipboard.js';
import { PHPBB_EXPORT_CSS, mountExportStyleTag, getInlineMathCss } from './export-css.js';
import {
  convertNotepadToMarkdown,
  convertNotepadToLatex,
  buildEditorLatexDocument,
} from './export-text.js';
import {
  getActiveExportScale,
  exportCanvas,
  buildExportContainer,
  prepareExportImages,
  prepareExportBusyTexBlocks,
  fitOverflowingExportBlocks,
  isDarkHexColor,
} from './export-canvas.js';

const PDF_PAPER_PTS = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  a5: [419.53, 595.28],
};

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getPdfPaperPoints(paperSize, orientation) {
  const base = PDF_PAPER_PTS[paperSize];
  if (!base) return null;
  return orientation === 'landscape' ? [base[1], base[0]] : [base[0], base[1]];
}

export async function runExport(mode, format, btn, exportOpts = {}) {
  const raw = mode === 'editor' ? state.ta.value : ($('#notepad-input')?.value || '');
  const trimmed = raw.trim();
  if (!trimmed) {
    showErrorToast('Το περιεχόμενο είναι κενό.');
    return;
  }
  const baseName = mode === 'editor' ? 'latex-equation' : 'latex-notepad';
  const explicitScale = Number(exportOpts?.fontPx) > 0 ? Number(exportOpts.fontPx) / 16 : null;
  const exportScale = getActiveExportScale(explicitScale);
  const alignLeft = typeof exportOpts?.alignLeft === 'boolean' ? exportOpts.alignLeft : state.alignLeft;
  const engine = getEngine();

  try {
    if (format === 'png' || format === 'png-transparent') {
      const bgMode = exportOpts?.bgMode || (format === 'png-transparent' ? 'transparent' : 'white');
      const bgColor = bgMode === 'transparent' ? 'transparent' : (exportOpts?.bgColor || '#ffffff');
      const resolutionScale = Math.max(1, Math.min(4, Number(exportOpts?.resolutionScale) || 3));
      const paddingPx = Number.isFinite(Number(exportOpts?.paddingPx)) ? Math.max(0, Number(exportOpts.paddingPx)) : undefined;
      const pageWidthPx = Number.isFinite(Number(exportOpts?.pageWidthPx)) ? Math.max(320, Number(exportOpts.pageWidthPx)) : 720;
      const targetWidth = Number(exportOpts?.targetWidth) > 0 ? Math.round(Number(exportOpts.targetWidth)) : null;
      const targetHeight = Number(exportOpts?.targetHeight) > 0 ? Math.round(Number(exportOpts.targetHeight)) : null;
      const targetFitMode = exportOpts?.targetFitMode === 'center' ? 'center' : 'contain';

      const canvas = await exportCanvas(mode, raw, resolutionScale, bgMode, exportScale, {
        resolutionScale,
        targetWidth,
        targetHeight,
        targetFitMode,
        paddingPx,
        pageWidthPx,
        bgColor,
        alignLeft,
      });
      const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
      if (!blob) throw new Error('Αποτυχία δημιουργίας PNG.');
      triggerDownload(blob, `${baseName}.png`);
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    } else if (format === 'pdf') {
      const pageSize = exportOpts?.pdfPaper || 'auto';
      const orientation = exportOpts?.pdfOrient === 'landscape' ? 'landscape' : 'portrait';
      const marginPt = Number.isFinite(Number(exportOpts?.marginPt))
        ? Math.max(0, Math.min(96, Number(exportOpts.marginPt)))
        : (Number.isFinite(Number(exportOpts?.paddingPx)) ? Math.max(0, Math.min(96, Number(exportOpts.paddingPx))) : 24);
      const paperPts = getPdfPaperPoints(pageSize, orientation);

      if (!paperPts && mode === 'editor' && engine === ENGINE_BUSYTEX) {
        const res = await compileBusyTex(trimmed, {
          displayMode: true,
          fleqn: alignLeft,
          scale: exportScale,
          pdfScale: 4,
          padPx: Math.round(marginPt),
          useCache: false,
        });
        if (res?.pdfBytes && res.pdfBytes.length > 0) {
          triggerDownload(new Blob([res.pdfBytes], { type: 'application/pdf' }), `${baseName}.pdf`);
          if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
          return;
        }
        if (!res?.isTikzSvg) {
          throw new Error('Αποτυχία δημιουργίας αρχείου PDF.');
        }
      }

      const contentPageWidthPx = paperPts
        ? Math.max(240, Math.round((paperPts[0] - marginPt * 2) * (96 / 72)))
        : Math.max(320, Number(exportOpts?.pageWidthPx) || 720);

      const canvas = await exportCanvas(mode, raw, 3, 'white', exportScale, {
        resolutionScale: 3,
        pageWidthPx: contentPageWidthPx,
        paddingPx: paperPts ? 0 : Math.round(marginPt),
        alignLeft,
      });

      const pxToPt = 72 / 96;
      const rectScale = canvas._mgScale || 3;
      const cw = (canvas.width / rectScale) * pxToPt;
      const ch = (canvas.height / rectScale) * pxToPt;

      let doc;
      if (!paperPts) {
        doc = new window.jspdf.jsPDF({
          orientation: cw > ch ? 'landscape' : 'portrait',
          unit: 'pt',
          format: [Math.max(120, cw + marginPt * 2), Math.max(80, ch + marginPt * 2)],
        });
        doc.addImage(canvas.toDataURL('image/png'), 'PNG', marginPt, marginPt, cw, ch);
      } else {
        const [paperW, paperH] = paperPts;
        const availW = Math.max(80, paperW - marginPt * 2);
        const availH = Math.max(80, paperH - marginPt * 2);
        const fitRatio = cw > availW ? (availW / cw) : 1;
        const drawW = cw * fitRatio;
        const drawH = ch * fitRatio;
        const drawX = (mode === 'editor' && !alignLeft && drawW < availW)
          ? (marginPt + (availW - drawW) / 2)
          : marginPt;

        doc = new window.jspdf.jsPDF({
          orientation,
          unit: 'pt',
          format: [paperW, paperH],
        });

        if (drawH <= availH + 0.5) {
          doc.addImage(canvas.toDataURL('image/png'), 'PNG', drawX, marginPt, drawW, drawH);
        } else {
          const pxPerPt = canvas.height / Math.max(1, drawH);
          const sliceMaxPx = Math.max(16, Math.floor(availH * pxPerPt));
          let yPx = 0;
          let pageIndex = 0;
          while (yPx < canvas.height) {
            if (pageIndex > 0) {
              doc.addPage([paperW, paperH], orientation);
            }
            const hPx = Math.min(sliceMaxPx, canvas.height - yPx);
            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width = canvas.width;
            sliceCanvas.height = hPx;
            const ctx = sliceCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
              ctx.drawImage(canvas, 0, yPx, canvas.width, hPx, 0, 0, canvas.width, hPx);
              const slicePtH = hPx / pxPerPt;
              doc.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', drawX, marginPt, drawW, slicePtH);
            }
            yPx += hPx;
            pageIndex += 1;
          }
        }
      }

      if (window.MathGlassAndroid?.saveBase64File || document.documentElement?.getAttribute('data-mobile') === 'true') {
        triggerDownload(doc.output('blob'), `${baseName}.pdf`);
      } else {
        doc.save(`${baseName}.pdf`);
      }
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    } else if (format === 'bbcode-tex' || format === 'bbcode') {
      const tag = format === 'bbcode-tex' ? 'tex' : 'latex';
      const bb = mode === 'editor'
        ? `[${tag}]${trimmed}[/${tag}]`
        : tokenizeHybridLatex(raw).map(tok =>
            tok.type === 'math' ? `[${tag}]${tok.content.trim()}[/${tag}]` : (tok.raw ?? tok.content)
          ).join('');
      await copyText(bb, btn);
    } else if (format === 'mathml' && mode === 'editor') {
      const mml = renderToMathML(trimmed, { throwOnError: true, displayMode: true });
      const m = mml.match(/<math[\s\S]*?<\/math>/);
      await copyText(m ? m[0] : mml, btn);
    } else if (format === 'raw-tex') {
      await copyText(trimmed, btn);
    } else if (format === 'tex') {
      const texOptions = {
        texOutputMode: exportOpts?.texOutputMode || 'snippet',
        delimiter: exportOpts?.texDelimiter || 'bare',
        docClass: exportOpts?.texClass || 'article',
        paperSize: exportOpts?.texPaper || 'a4paper',
        margins: exportOpts?.texMargins || 'default',
        lang: exportOpts?.texLang || 'el-en',
      };
      const texOut = mode === 'editor'
        ? buildEditorLatexDocument(trimmed, exportScale, texOptions)
        : convertNotepadToLatex(raw, exportScale, texOptions);
      triggerDownload(new Blob([texOut], { type: 'text/x-tex;charset=utf-8' }), `${baseName}.tex`);
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    } else if (format === 'md') {
      const mdOut = mode === 'editor' ? `$$\n${trimmed}\n$$\n` : convertNotepadToMarkdown(raw);
      triggerDownload(new Blob([mdOut], { type: 'text/markdown;charset=utf-8' }), `${baseName}.md`);
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    } else if (format === 'svg') {
      const bgMode = exportOpts?.bgMode || 'white';
      const isTransparent = bgMode === 'transparent';
      const svgBgColor = isTransparent ? null : (exportOpts?.bgColor || '#ffffff');
      const darkBg = Boolean(svgBgColor && isDarkHexColor(svgBgColor));
      const inkColor = darkBg ? '#f8fafc' : '#111827';
      const softInk = darkBg ? '#cbd5e1' : '#475569';
      const lineCol = darkBg ? '#334155' : '#cbd5e1';
      const padPx = Number.isFinite(Number(exportOpts?.paddingPx)) ? Math.max(0, Number(exportOpts.paddingPx)) : 12;
      const pageWidthPx = Number.isFinite(Number(exportOpts?.pageWidthPx)) ? Math.max(320, Number(exportOpts.pageWidthPx)) : 720;
      const targetWidth = Number(exportOpts?.targetWidth) > 0 ? Math.round(Number(exportOpts.targetWidth)) : null;
      const targetHeight = Number(exportOpts?.targetHeight) > 0 ? Math.round(Number(exportOpts.targetHeight)) : null;
      const targetFitMode = exportOpts?.targetFitMode === 'center' ? 'center' : 'contain';

      if (mode === 'editor' && engine === ENGINE_BUSYTEX) {
        const res = await compileBusyTex(trimmed, {
          displayMode: true,
          fleqn: alignLeft,
          scale: exportScale,
          pdfScale: 4,
          padPx: Math.round(padPx),
          bgColor: svgBgColor,
          textColor: darkBg ? inkColor : null,
          useCache: false,
        });
        const rawW = res.widthEm * 24;
        const rawH = res.heightEm * 24;
        const aspect = rawH > 0 ? (rawW / rawH) : 1;
        const imgW = Math.max(1, Number(rawW.toFixed(2)));
        const imgH = Math.max(1, Number((imgW / aspect).toFixed(2)));
        const natW = Number((imgW + padPx * 2).toFixed(2));
        const natH = Number((imgH + padPx * 2).toFixed(2));
        const outW = targetWidth || natW;
        const outH = targetHeight || natH;
        const bgRect = isTransparent ? '' : `  <rect width="100%" height="100%" fill="${svgBgColor}" />\n`;
        const centerExact = targetFitMode === 'center' && targetWidth && targetHeight && natW <= outW && natH <= outH;
        const vbW = centerExact ? outW : natW;
        const vbH = centerExact ? outH : natH;
        const imgX = centerExact ? Number((padPx + (outW - natW) / 2).toFixed(2)) : padPx;
        const imgY = centerExact ? Number((padPx + (outH - natH) / 2).toFixed(2)) : padPx;
        const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">\n${bgRect}  <image href="${res.dataUrl}" x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" preserveAspectRatio="xMidYMid meet" />\n</svg>\n`;
        triggerDownload(new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`);
        if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
        return;
      }

      const styleTag = mountExportStyleTag();
      const temp = buildExportContainer(mode, raw, isTransparent ? 'transparent' : 'white', exportScale, {
        pageWidthPx,
        paddingPx: padPx,
        bgColor: svgBgColor || 'transparent',
        alignLeft,
      });
      document.body.appendChild(temp);
      let natW = mode === 'notepad' ? pageWidthPx : 880;
      let natH = mode === 'notepad' ? 520 : 260;
      let serializedBody = '';
      try {
        if (mode === 'notepad' && engine === ENGINE_BUSYTEX) {
          await prepareExportBusyTexBlocks(temp, raw);
        }
        await prepareExportImages(temp);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        try { await document.fonts?.ready; } catch {}
        if (mode === 'notepad') {
          fitOverflowingExportBlocks(temp);
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        }
        const rect = temp.getBoundingClientRect();
        natW = Math.max(mode === 'notepad' ? 180 : 60, Math.ceil(rect.width));
        natH = Math.max(mode === 'notepad' ? 80 : 60, Math.ceil(rect.height));

        const clone = temp.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
        clone.style.position = 'static';
        clone.style.left = '0';
        clone.style.top = '0';
        clone.style.zIndex = 'auto';
        clone.style.margin = '0';
        clone.style.width = `${natW}px`;
        clone.style.height = `${natH}px`;
        clone.style.backgroundColor = 'transparent';
        if (darkBg) {
          clone.querySelectorAll('.mg-busytex-img').forEach(el => {
            el.style.filter = 'invert(1)';
          });
        }
        clone.querySelectorAll('.mg-busytex-sync-layer').forEach(el => el.remove());
        serializedBody = new XMLSerializer().serializeToString(clone);
      } finally {
        temp.remove();
        styleTag.remove();
      }
      const mathCss = await getInlineMathCss(engine);
      const themeCss = `:root{--ink:${inkColor};--ink-soft:${softInk};--line:${lineCol};color:${inkColor};}mjx-container,.katex{color:${inkColor};}`;
      const safeCss = `${mathCss}\n${PHPBB_EXPORT_CSS}\n${themeCss}\n.katex-mathml,mjx-assistive-mml,.mg-busytex-sync-layer{display:none!important;}`.replace(/\]\]>/g, ']]&gt;');
      const outW = targetWidth || natW;
      const outH = targetHeight || natH;
      const centerExact = targetFitMode === 'center' && targetWidth && targetHeight && natW <= outW && natH <= outH;
      const vbW = centerExact ? outW : natW;
      const vbH = centerExact ? outH : natH;
      const foX = centerExact ? Math.round((outW - natW) / 2) : 0;
      const foY = centerExact ? Math.round((outH - natH) / 2) : 0;
      const bgRect = isTransparent ? '' : `  <rect width="100%" height="100%" fill="${svgBgColor}" />\n`;
      const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">\n  <defs>\n    <style type="text/css"><![CDATA[\n${safeCss}\n    ]]></style>\n  </defs>\n${bgRect}  <foreignObject x="${foX}" y="${foY}" width="${natW}" height="${natH}">\n    ${serializedBody}\n  </foreignObject>\n</svg>\n`;
      triggerDownload(new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' }), `${baseName}.svg`);
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    } else if (format === 'html') {
      const htmlTheme = exportOpts?.htmlTheme || 'light';
      const isDark = htmlTheme === 'dark';
      const isSepia = htmlTheme === 'sepia';
      const bg = isDark ? '#0f172a' : (isSepia ? '#faf6ee' : '#ffffff');
      const ink = isDark ? '#f8fafc' : (isSepia ? '#292524' : '#111827');
      const soft = isDark ? '#94a3b8' : (isSepia ? '#57534e' : '#475569');
      const line = isDark ? '#334155' : (isSepia ? '#d6cfc2' : '#cbd5e1');
      const codeBg = isDark ? 'rgba(255,255,255,0.07)' : (isSepia ? 'rgba(41,37,36,0.06)' : '#f1f5f9');
      const maxW = Number.isFinite(Number(exportOpts?.pageWidthPx)) ? Math.max(360, Math.round(Number(exportOpts.pageWidthPx))) : 780;
      const padPx = Number.isFinite(Number(exportOpts?.paddingPx)) ? Math.max(0, Math.round(Number(exportOpts.paddingPx))) : 24;
      const titleText = String(exportOpts?.htmlTitle || '').trim() || (mode === 'editor' ? 'MathGlass — Εξίσωση LaTeX' : 'MathGlass — Σημειωματάριο phpBB');

      let body;
      if (mode === 'editor') {
        if (engine === ENGINE_BUSYTEX) {
          const res = await compileBusyTex(trimmed, {
            displayMode: true,
            fleqn: alignLeft,
            scale: 1,
            pdfScale: 4,
            padPx: 4,
            bgColor: null,
            useCache: true,
          });
          body = `<div class="mg-html-eq">${buildBusyTexHtmlMarkup(res, true, alignLeft, '')}</div>`;
        } else {
          body = `<div class="mg-html-eq">${renderMathToString(trimmed, { throwOnError: true, displayMode: true, fleqn: alignLeft })}</div>`;
        }
      } else {
        const tmpRoot = document.createElement('div');
        tmpRoot.className = 'phpbb-export-root';
        tmpRoot.innerHTML = renderPhpbbHtml(raw, true);
        if (engine === ENGINE_BUSYTEX) {
          await prepareExportBusyTexBlocks(tmpRoot, raw);
        }
        tmpRoot.querySelectorAll('.mg-busytex-sync-layer').forEach(el => el.remove());
        body = tmpRoot.outerHTML;
      }

      const inlineMathCss = await getInlineMathCss(engine);
      const bodyFontPx = (16 * exportScale).toFixed(1);
      const eqFontPx = (20 * exportScale).toFixed(1);
      const darkBtCss = isDark ? '.mg-busytex-img{filter:invert(1);}' : '';
      const htmlDoc = `<!DOCTYPE html>
<html lang="el">
<head>
<meta charset="UTF-8">
<title>${escapeHtmlAttr(titleText)}</title>
<style>${inlineMathCss}</style>
<style>
:root{--ink:${ink};--ink-soft:${soft};--line:${line};}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;max-width:${maxW}px;margin:40px auto;padding:${padPx}px;color:${ink};background:${bg};font-size:${bodyFontPx}px;line-height:1.7;box-sizing:border-box;}
.mg-html-eq{font-size:${eqFontPx}px;text-align:${alignLeft ? 'left' : 'center'};}
.mg-busytex-img{max-width:100%;height:auto !important;vertical-align:middle;}
.phpbb-code,.bb-code-block{background:${codeBg};border-color:${line};color:${ink};}
${darkBtCss}
${PHPBB_EXPORT_CSS}
</style>
</head>
<body>${body}</body>
</html>`;
      triggerDownload(new Blob([htmlDoc], { type: 'text/html;charset=utf-8' }), `${baseName}.html`);
      if (btn) feedback(btn, 'Έτοιμο!', '#4caf50');
    }
  } catch (e) {
    showErrorToast(translateAppErrorToGreek(e, 'Αποτυχία εξαγωγής.'));
  }
}