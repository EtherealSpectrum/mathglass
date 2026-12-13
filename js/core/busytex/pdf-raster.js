import { BASE_FONT_PT, PAGE_PAD_PT, resolveRootAssetUrl } from './tex-document.js';

export const PREVIEW_PDF_SCALE = 4; // 4x (288 DPI) crisp preview rasterization

const PDFJS_MODULE_PATH = '../../../lib/pdfjs/pdf.min.mjs';
const PDFJS_WORKER_PATH = resolveRootAssetUrl('js/core/pdfjs-worker-bootstrap.mjs', '../pdfjs-worker-bootstrap.mjs');

let pdfjsLibPromise = null;

export async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(PDFJS_MODULE_PATH).then(mod => {
      if (mod?.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_PATH;
      }
      return mod;
    }).catch(err => {
      pdfjsLibPromise = null;
      throw err;
    });
  }
  return pdfjsLibPromise;
}

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const STEM_DARKEN_LUT = (() => {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = i === 0 ? 0 : (i === 255 ? 255 : Math.min(255, Math.round(255 * Math.pow(i / 255, 0.65))));
  }
  return lut;
})();

function cropCanvasToInkWithMeta(canvas, padPx = 2, bgColor = null, stemDarken = true) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h) {
    return { canvas, empty: true, rawWidth: w, rawHeight: h, x0: 0, y0: 0, x1: 0, y1: 0 };
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  if (IS_LITTLE_ENDIAN && (data.byteOffset & 3) === 0) {
    const u32 = new Uint32Array(data.buffer, data.byteOffset, w * h);
    for (let y = 0; y < h; y++) {
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        if ((u32[rowOff + x] >>> 24) > 6) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  } else {
    for (let y = 0; y < h; y++) {
      const rowOff = y * w * 4;
      for (let x = 0; x < w; x++) {
        const a = data[rowOff + x * 4 + 3];
        if (a > 6) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    const empty = document.createElement('canvas');
    empty.width = 4;
    empty.height = 4;
    return { canvas: empty, empty: true, rawWidth: w, rawHeight: h, x0: 0, y0: 0, x1: 3, y1: 3 };
  }

  const x0 = Math.max(0, minX - padPx);
  const y0 = Math.max(0, minY - padPx);
  const x1 = Math.min(w - 1, maxX + padPx);
  const y1 = Math.min(h - 1, maxY + padPx);
  const cw = Math.max(1, x1 - x0 + 1);
  const ch = Math.max(1, y1 - y0 + 1);

  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  const outCtx = out.getContext('2d');
  const outImg = outCtx.createImageData(cw, ch);
  const dst = outImg.data;
  const rowBytes = cw * 4;
  for (let row = 0; row < ch; row++) {
    const srcRowStart = ((y0 + row) * w + x0) * 4;
    const dstRowStart = row * rowBytes;
    if (stemDarken) {
      for (let i = 0; i < rowBytes; i += 4) {
        dst[dstRowStart + i] = data[srcRowStart + i];
        dst[dstRowStart + i + 1] = data[srcRowStart + i + 1];
        dst[dstRowStart + i + 2] = data[srcRowStart + i + 2];
        const a = data[srcRowStart + i + 3];
        dst[dstRowStart + i + 3] = (a > 0 && a < 255) ? STEM_DARKEN_LUT[a] : a;
      }
    } else {
      dst.set(data.subarray(srcRowStart, srcRowStart + rowBytes), dstRowStart);
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  if (bgColor && bgColor !== 'transparent') {
    outCtx.globalCompositeOperation = 'destination-over';
    outCtx.fillStyle = bgColor;
    outCtx.fillRect(0, 0, cw, ch);
    outCtx.globalCompositeOperation = 'source-over';
  }
  return { canvas: out, empty: false, rawWidth: w, rawHeight: h, x0, y0, x1, y1, minX, minY, maxX, maxY };
}

export async function renderPdfBytesToImage(pdfBytes, options = {}) {
  const {
    pdfScale = PREVIEW_PDF_SCALE,
    padPx = 2,
    bgColor = null,
    boxMetrics = null,
    onStage = null,
  } = options;

  const pdfjsLib = await getPdfJs();
  onStage?.(82, 'Αποκωδικοποίηση PDF…');

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes).slice(),
    verbosity: 0,
    useSystemFonts: false,
  });
  const pdfDoc = await loadingTask.promise;

  try {
    const page = await pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale: pdfScale });
    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = Math.max(1, Math.ceil(viewport.width));
    rawCanvas.height = Math.max(1, Math.ceil(viewport.height));

    const ctx = rawCanvas.getContext('2d', { alpha: true });
    onStage?.(90, 'Απόδοση & περικοπή καμβά…');

    await page.render({
      canvasContext: ctx,
      viewport,
      intent: 'print',
      annotationMode: pdfjsLib.AnnotationMode?.DISABLE ?? 0,
      background: 'rgba(0,0,0,0)',
    }).promise;

    const cropMeta = cropCanvasToInkWithMeta(rawCanvas, padPx, bgColor);
    const cropped = cropMeta.canvas;
    const widthPx = cropped.width;
    const heightPx = cropped.height;
    const pxPerEm = BASE_FONT_PT * pdfScale;
    const widthEm = widthPx / pxPerEm;
    const heightEm = heightPx / pxPerEm;

    let depthEm = null;
    if (boxMetrics && !cropMeta.empty && cropMeta.rawHeight > 0) {
      const totalPt = boxMetrics.htPt + boxMetrics.dpPt + PAGE_PAD_PT * 2;
      if (totalPt > 0) {
        const pxPerPt = cropMeta.rawHeight / totalPt;
        const baselineY = (PAGE_PAD_PT + boxMetrics.htPt) * pxPerPt;
        const depthPx = (cropMeta.y1 + 1) - baselineY;
        depthEm = depthPx / pxPerEm;
      }
    }

    const inkBox = cropMeta.empty
      ? null
      : {
          leftFrac: (cropMeta.minX - cropMeta.x0) / widthPx,
          topFrac: (cropMeta.minY - cropMeta.y0) / heightPx,
          widthFrac: Math.max(1, cropMeta.maxX - cropMeta.minX + 1) / widthPx,
          heightFrac: Math.max(1, cropMeta.maxY - cropMeta.minY + 1) / heightPx,
        };

    const dataUrl = cropMeta.empty ? '' : cropped.toDataURL('image/png');
    return {
      empty: Boolean(cropMeta.empty),
      canvas: cropped,
      dataUrl,
      widthPx,
      heightPx,
      widthEm,
      heightEm,
      depthEm,
      inkBox,
      pdfScale,
    };
  } finally {
    try { await pdfDoc?.cleanup?.(); } catch { }
    try { await loadingTask?.destroy?.(); } catch { }
  }
}
