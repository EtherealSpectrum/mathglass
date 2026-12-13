#!/usr/bin/env node
/**
 * Builds the pre-rendered BusyTeX (pdfLaTeX) toolbar & symbol atlas:
 *   - lib/busytex/toolbar-atlas.png  (RGBA alpha-mask sprite sheet, black ink + stem-darkened alpha)
 *   - lib/busytex/toolbar-atlas.json (glyph coordinates & baseline metrics)
 *
 * Requires BusyTeX WASM assets (busytex.wasm & texlive-basic.data) in
 * BUSYTEX_ASSETS_DIR (defaults to /tmp/busytex-gen or lib/busytex) and Ghostscript (`gs`).
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT_DIR = path.join(ROOT, 'lib/busytex');
const TMP_WORK = '/tmp/busytex-atlas-work';
const ASSETS_DIR = process.env.BUSYTEX_ASSETS_DIR || '/tmp/busytex-gen';

const BASE_FONT_PT = 10;
const PAGE_PAD_PT = 8;
const PDF_SCALE = 4; // 288 DPI -> 40 px/em
const PX_PER_EM = BASE_FONT_PT * PDF_SCALE;
const GS_DPI = 72 * PDF_SCALE; // 288
const CROP_PAD_PX = 1;
const ATLAS_GUTTER_PX = 4;

const STEM_DARKEN_LUT = (() => {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = i === 0 ? 0 : (i === 255 ? 255 : Math.min(255, Math.round(255 * Math.pow(i / 255, 0.65))));
  }
  return lut;
})();

function normalizeTexCompat(tex) {
  let out = String(tex ?? '');
  if (!out || (!out.includes('\\noalign') && !out.includes('\\vspace'))) return out;
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}\s*\}/g,
    (_m, br, dim) => `${br}[${dim.trim()}]`
  );
  out = out.replace(/(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\vskip\s*([^{}\s]+)\s*\}/g, '$1[$2]');
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\noalign\s*\{\s*\\(smallskip|medskip|bigskip)\s*\}/g,
    (_m, br, kind) => `${br}[${kind === 'smallskip' ? '3pt' : kind === 'medskip' ? '6pt' : '12pt'}]`
  );
  out = out.replace(
    /(\\\\|\\cr)\s*\*?\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}/g,
    (_m, br, dim) => `${br}[${dim.trim()}]`
  );
  out = out.replace(
    /\\noalign\s*\{\s*\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}\s*\}/g,
    (_m, dim) => `\\rule{0pt}{${dim.trim()}}`
  );
  out = out.replace(/\\noalign\s*\{\s*\\vskip\s*([^{}\s]+)\s*\}/g, (_m, dim) => `\\rule{0pt}{${dim.trim()}}`);
  out = out.replace(
    /\\noalign\s*\{\s*\\(smallskip|medskip|bigskip)\s*\}/g,
    (_m, kind) => `\\rule{0pt}{${kind === 'smallskip' ? '3pt' : kind === 'medskip' ? '6pt' : '12pt'}}`
  );
  out = out.replace(/\\vspace\s*\*?\s*\{([^{}\n]*\S[^{}\n]*)\}/g, (_m, dim) => `\\rule{0pt}{${dim.trim()}}`);
  return out;
}

function collectSymbolFormulas() {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/data/basic-math.js'), 'utf8'), { window: win });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/data/advanced-math.js'), 'utf8'), { window: win });
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js/data/stem-science.js'), 'utf8'), { window: win });

  const renders = new Set();
  for (const tb of [...win.TOOLBARS_BASIC_MATH, ...win.TOOLBARS_ADVANCED_MATH, ...win.TOOLBARS_STEM_SCIENCE]) {
    for (const g of tb.groups || []) {
      for (const it of g.items || []) {
        if (it.render) renders.add(it.render);
        if (it.latexRender) renders.add(it.latexRender);
      }
    }
  }

  const acSrc = fs.readFileSync(path.join(ROOT, 'js/popup/editor/autocomplete-data.js'), 'utf8');
  for (const m of acSrc.matchAll(/(?:tex|latexTex)\s*:\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
    const val = vm.runInNewContext(m[1] + m[2] + m[1]);
    if (val) renders.add(val);
  }

  const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
  for (const m of popupHtml.matchAll(/data-latex="([^"]+)"/g)) {
    renders.add(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  }

  const mkSrc = fs.readFileSync(path.join(ROOT, 'js/popup/editor/mobile-keyboard/constants.js'), 'utf8');
  for (const m of mkSrc.matchAll(/\b(?:tex|latexTex)\s*:\s*(['"])((?:\\.|(?!\1).)*)\1/g)) {
    const val = vm.runInNewContext(m[1] + m[2] + m[1]);
    if (val) renders.add(val);
  }

  const unique = new Set();
  for (const raw of renders) {
    const norm = normalizeTexCompat(String(raw ?? '').trim());
    if (!norm) continue;
    // Skip TikZ diagrams (handled synchronously by SVG renderer)
    if (/\\begin\s*\{\s*tikzpicture\s*\}/.test(norm)) continue;
    // Skip explicit color-swatch formulas so they keep their true RGB swatch colors via SVG fallback
    if (/\\(?:text|f)?color\b/.test(norm)) continue;
    unique.add(norm);
  }
  return Array.from(unique).sort();
}

// ============================================================
// Minimal pure-Node PNG decoder / encoder (8-bit RGBA)
// ============================================================
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePngRgba(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 4 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : colorType === 4 ? 2 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const rgba = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + 1 + i];
      const a = i >= bpp ? curRow[i - bpp] : 0;
      const b = prevRow[i];
      const c = i >= bpp ? prevRow[i - bpp] : 0;
      let val;
      if (filter === 0) val = x;
      else if (filter === 1) val = (x + a) & 255;
      else if (filter === 2) val = (x + b) & 255;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 255;
      else if (filter === 4) val = (x + paeth(a, b, c)) & 255;
      else throw new Error(`Unsupported PNG filter: ${filter}`);
      curRow[i] = val;
    }
    prevRow.set(curRow);

    const outBase = y * width * 4;
    if (colorType === 6) {
      rgba.set(curRow, outBase);
    } else if (colorType === 4) {
      for (let x = 0; x < width; x++) {
        rgba[outBase + x * 4] = curRow[x * 2];
        rgba[outBase + x * 4 + 1] = curRow[x * 2];
        rgba[outBase + x * 4 + 2] = curRow[x * 2];
        rgba[outBase + x * 4 + 3] = curRow[x * 2 + 1];
      }
    } else {
      for (let x = 0; x < width; x++) {
        rgba[outBase + x * 4] = curRow[x * 3];
        rgba[outBase + x * 4 + 1] = curRow[x * 3 + 1];
        rgba[outBase + x * 4 + 2] = curRow[x * 3 + 2];
        rgba[outBase + x * 4 + 3] = 255;
      }
    }
  }
  return { width, height, rgba };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = data.length;
  const out = Buffer.alloc(12 + len);
  out.writeUInt32BE(len, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + len)), 8 + len);
  return out;
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4;
  // Sub filter (type 1) compresses sharp font edges very cleanly
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + stride);
    raw[rowOff] = 1; // Sub
    const srcOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? rgba[srcOff + i - 4] : 0;
      raw[rowOff + 1 + i] = (rgba[srcOff + i] - a) & 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function cropAndMaskGlyph(img, boxMetrics) {
  const { width: w, height: h, rgba } = img;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (rgba[rowOff + x * 4 + 3] > 6) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const x0 = Math.max(0, minX - CROP_PAD_PX);
  const y0 = Math.max(0, minY - CROP_PAD_PX);
  const x1 = Math.min(w - 1, maxX + CROP_PAD_PX);
  const y1 = Math.min(h - 1, maxY + CROP_PAD_PX);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;

  const croppedRgba = new Uint8Array(cw * ch * 4);
  for (let row = 0; row < ch; row++) {
    const srcStart = ((y0 + row) * w + x0) * 4;
    const dstStart = row * cw * 4;
    for (let col = 0; col < cw; col++) {
      const si = srcStart + col * 4;
      const di = dstStart + col * 4;
      const a = rgba[si + 3];
      // Pure black alpha mask for CSS mask-image + currentColor
      croppedRgba[di] = 0;
      croppedRgba[di + 1] = 0;
      croppedRgba[di + 2] = 0;
      croppedRgba[di + 3] = (a > 0 && a < 255) ? STEM_DARKEN_LUT[a] : a;
    }
  }

  let depthEm = 0;
  if (boxMetrics && h > 0) {
    const totalPt = boxMetrics.htPt + boxMetrics.dpPt + PAGE_PAD_PT * 2;
    if (totalPt > 0) {
      const pxPerPt = h / totalPt;
      const baselineY = (PAGE_PAD_PT + boxMetrics.htPt) * pxPerPt;
      depthEm = Math.round((((y1 + 1) - baselineY) / PX_PER_EM) * 10000) / 10000;
    }
  }
  return { width: cw, height: ch, rgba: croppedRgba, depthEm };
}

function packSprites(entries) {
  // Sort tallest first for tight shelf packing
  const sorted = [...entries].sort((a, b) => b.height - a.height || b.width - a.width);
  const totalArea = sorted.reduce((acc, e) => acc + (e.width + ATLAS_GUTTER_PX) * (e.height + ATLAS_GUTTER_PX), 0);
  const targetWidth = Math.max(512, Math.min(1280, Math.ceil(Math.sqrt(totalArea * 1.15))));

  let curX = ATLAS_GUTTER_PX;
  let curY = ATLAS_GUTTER_PX;
  let shelfH = 0;
  let maxUsedW = 0;

  for (const e of sorted) {
    if (curX + e.width + ATLAS_GUTTER_PX > targetWidth) {
      curY += shelfH + ATLAS_GUTTER_PX;
      curX = ATLAS_GUTTER_PX;
      shelfH = 0;
    }
    e.atlasX = curX;
    e.atlasY = curY;
    curX += e.width + ATLAS_GUTTER_PX;
    if (curX > maxUsedW) maxUsedW = curX;
    if (e.height > shelfH) shelfH = e.height;
  }

  const atlasW = maxUsedW;
  const atlasH = curY + shelfH + ATLAS_GUTTER_PX;
  const atlasRgba = new Uint8Array(atlasW * atlasH * 4);

  for (const e of sorted) {
    for (let row = 0; row < e.height; row++) {
      const srcOff = row * e.width * 4;
      const dstOff = ((e.atlasY + row) * atlasW + e.atlasX) * 4;
      atlasRgba.set(e.rgba.subarray(srcOff, srcOff + e.width * 4), dstOff);
    }
  }

  return { width: atlasW, height: atlasH, rgba: atlasRgba };
}

async function main() {
  const formulas = collectSymbolFormulas();
  console.log(`Collected ${formulas.length} unique non-TikZ monochrome formulas.`);

  const wasmPath = fs.existsSync(path.join(ASSETS_DIR, 'busytex.wasm'))
    ? path.join(ASSETS_DIR, 'busytex.wasm')
    : path.join(OUT_DIR, 'busytex.wasm');
  const dataPath = fs.existsSync(path.join(ASSETS_DIR, 'texlive-basic.data'))
    ? path.join(ASSETS_DIR, 'texlive-basic.data')
    : path.join(OUT_DIR, 'texlive-basic.data');
  if (!fs.existsSync(wasmPath) || !fs.existsSync(dataPath)) {
    throw new Error(`Missing busytex.wasm or texlive-basic.data in ${ASSETS_DIR}`);
  }

  const btSrc = fs.readFileSync(path.join(ROOT, 'js/core/busytex/greek-map.js'), 'utf8');
  const gm = btSrc.match(/const GREEK_UNICODE_ENTRIES = (\[[\s\S]*?\]);/);
  if (!gm) throw new Error('Could not find GREEK_UNICODE_ENTRIES in busytex/greek-map.js');
  const unicodeEntries = vm.runInNewContext(gm[1]);
  const unicodeDecls = unicodeEntries.map(e => e[1]).join('\n');

  const preamble = [
    '\\documentclass[10pt]{article}',
    '\\usepackage[utf8]{inputenc}',
    '\\usepackage{amsmath,amssymb,amsfonts,amsthm,amscd,array,color,graphicx,bm,latexsym}',
    '\\usepackage[mathscr]{euscript}',
    '\\providecommand{\\rot}{\\operatorname{rot}}',
    '\\providecommand{\\erf}{\\operatorname{erf}}',
    '\\providecommand{\\grad}{\\operatorname{grad}}',
    '\\providecommand{\\Si}{\\operatorname{Si}}',
    '\\providecommand{\\Ci}{\\operatorname{Ci}}',
    '\\providecommand{\\Ei}{\\operatorname{Ei}}',
    '\\providecommand{\\Li}{\\operatorname{Li}}',
    '\\providecommand{\\tg}{\\operatorname{tg}}',
    '\\providecommand{\\ctg}{\\operatorname{ctg}}',
    '\\providecommand{\\arctg}{\\operatorname{arctg}}',
    '\\providecommand{\\arcctg}{\\operatorname{arcctg}}',
    '\\providecommand{\\lt}{<}',
    '\\providecommand{\\gt}{>}',
    '\\providecommand{\\arccot}{\\operatorname{arccot}}',
    '\\providecommand{\\arcsec}{\\operatorname{arcsec}}',
    '\\providecommand{\\arccsc}{\\operatorname{arccsc}}',
    '\\providecommand{\\sech}{\\operatorname{sech}}',
    '\\providecommand{\\csch}{\\operatorname{csch}}',
    '\\providecommand{\\sgn}{\\operatorname{sgn}}',
    '\\providecommand{\\degree}{^{\\circ}}',
    '\\providecommand{\\coloneqq}{\\mathrel{\\mathop:}=}',
    '\\providecommand{\\eqqcolon}{=\\mathrel{\\mathop:}}',
    '\\providecommand{\\dd}{\\mathrm{d}}',
    '\\providecommand{\\ket}[1]{\\left|#1\\right\\rangle}',
    '\\providecommand{\\bra}[1]{\\left\\langle#1\\right|}',
    '\\providecommand{\\braket}[2]{\\left\\langle#1\\middle|#2\\right\\rangle}',
    unicodeDecls,
    '\\pagestyle{empty}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{0pt}',
    '\\setlength{\\topskip}{0pt}',
    '\\setlength{\\hoffset}{0pt}',
    '\\setlength{\\voffset}{0pt}',
    '\\setlength{\\oddsidemargin}{0pt}',
    '\\setlength{\\evensidemargin}{0pt}',
    '\\setlength{\\topmargin}{0pt}',
    '\\setlength{\\headheight}{0pt}',
    '\\setlength{\\headsep}{0pt}',
    '\\setlength{\\footskip}{0pt}',
    '\\setlength{\\textwidth}{1000pt}',
    '\\setlength{\\textheight}{1200pt}',
    '\\newsavebox{\\mgbox}',
    '\\begin{document}',
  ].join('\n');

  const wasmBytes = fs.readFileSync(wasmPath);
  const dataBytes = fs.readFileSync(dataPath);
  const toAB = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

  globalThis.self = globalThis;
  globalThis.require = createRequire(import.meta.url);
  globalThis.WorkerGlobalScope = function WorkerGlobalScope() {};
  globalThis.location = { href: 'http://localhost/' };
  Object.defineProperty(process, 'type', { value: 'renderer', configurable: true });
  globalThis.__mgPreloadedAssets = {
    'busytex.wasm': toAB(wasmBytes),
    'texlive-basic.data': toAB(dataBytes),
  };
  globalThis.importScripts = (src) => {
    const local = path.join(OUT_DIR, path.basename(String(src)));
    vm.runInThisContext(fs.readFileSync(local, 'utf8'), { filename: local });
  };
  vm.runInThisContext(fs.readFileSync(path.join(OUT_DIR, 'busytex_pipeline.js'), 'utf8'));

  const pipeline = new globalThis.BusytexPipeline(
    '/lib/busytex/busytex.js',
    '/lib/busytex/busytex.wasm',
    [],
    ['/lib/busytex/texlive-basic.js'],
    [],
    () => {},
    () => {},
    true,
    globalThis.BusytexPipeline.ScriptLoaderWorker
  );
  await pipeline.on_initialized_promise;
  console.log('BusyTeX pipeline ready.');

  fs.rmSync(TMP_WORK, { recursive: true, force: true });
  fs.mkdirSync(TMP_WORK, { recursive: true });

  const sprites = [];
  const BATCH_SIZE = 125;

  for (let batchStart = 0; batchStart < formulas.length; batchStart += BATCH_SIZE) {
    const batch = formulas.slice(batchStart, batchStart + BATCH_SIZE);
    const batchDir = path.join(TMP_WORK, `b_${batchStart}`);
    fs.mkdirSync(batchDir, { recursive: true });

    const body = batch.map((tex, idx) => [
      `\\sbox{\\mgbox}{$${tex}$}%`,
      `\\typeout{MGPAGE:${idx}:\\the\\wd\\mgbox:\\the\\ht\\mgbox:\\the\\dp\\mgbox}%`,
      `\\pdfpagewidth=\\dimexpr\\wd\\mgbox+${PAGE_PAD_PT * 2}pt\\relax`,
      `\\pdfpageheight=\\dimexpr\\ht\\mgbox+\\dp\\mgbox+${PAGE_PAD_PT * 2}pt\\relax`,
      `\\pdfhorigin=${PAGE_PAD_PT}pt`,
      `\\pdfvorigin=${PAGE_PAD_PT}pt`,
      '\\noindent\\usebox{\\mgbox}%',
      '\\newpage',
    ].join('\n')).join('\n');

    const texDoc = `${preamble}\n${body}\n\\end{document}\n`;
    const res = await pipeline.compile(
      [{ path: 'main.tex', contents: texDoc }],
      'main.tex',
      false,
      false,
      false,
      true,
      'silent',
      'pdftex_bibtex8'
    );
    if (res.exit_code !== 0 || !res.pdf?.length) {
      throw new Error(`Batch ${batchStart} failed (exit=${res.exit_code}):\n${String(res.log || '').slice(-1500)}`);
    }

    const metricsByIdx = new Map();
    for (const m of String(res.log || '').matchAll(/MGPAGE:(\d+):([0-9.-]+)pt:([0-9.-]+)pt:([0-9.-]+)pt/g)) {
      metricsByIdx.set(Number(m[1]), {
        wdPt: parseFloat(m[2]),
        htPt: parseFloat(m[3]),
        dpPt: parseFloat(m[4]),
      });
    }

    const pdfFile = path.join(batchDir, 'batch.pdf');
    fs.writeFileSync(pdfFile, res.pdf);

    execFileSync('gs', [
      '-q', '-dNOPAUSE', '-dBATCH',
      '-sDEVICE=pngalpha',
      `-r${GS_DPI}`,
      `-sOutputFile=${path.join(batchDir, 'p_%04d.png')}`,
      pdfFile,
    ]);

    for (let idx = 0; idx < batch.length; idx++) {
      const tex = batch[idx];
      const pngPath = path.join(batchDir, `p_${String(idx + 1).padStart(4, '0')}.png`);
      if (!fs.existsSync(pngPath)) {
        throw new Error(`Missing rasterized PNG page for #${batchStart + idx}: ${tex}`);
      }
      const decoded = decodePngRgba(fs.readFileSync(pngPath));
      const cropped = cropAndMaskGlyph(decoded, metricsByIdx.get(idx) || null);
      if (!cropped) {
        console.warn(`Empty glyph ink for: ${tex}`);
        continue;
      }
      sprites.push({ tex, ...cropped });
    }
    console.log(`Batch ${batchStart}..${batchStart + batch.length - 1} done (${sprites.length} sprites so far).`);
  }

  const packed = packSprites(sprites);
  const pngOut = encodePngRgba(packed.width, packed.height, packed.rgba);
  const pngPath = path.join(OUT_DIR, 'toolbar-atlas.png');
  fs.writeFileSync(pngPath, pngOut);

  const glyphs = {};
  for (const s of sprites) {
    glyphs[s.tex] = [s.atlasX, s.atlasY, s.width, s.height, s.depthEm];
  }
  const manifest = {
    v: 1,
    pxPerEm: PX_PER_EM,
    width: packed.width,
    height: packed.height,
    count: sprites.length,
    glyphs,
  };
  const jsonPath = path.join(OUT_DIR, 'toolbar-atlas.json');
  fs.writeFileSync(jsonPath, JSON.stringify(manifest));

  fs.rmSync(TMP_WORK, { recursive: true, force: true });
  console.log(`Atlas written cleanly:`);
  console.log(`  PNG : ${pngPath} (${packed.width}x${packed.height}, ${(pngOut.length / 1024).toFixed(1)} KB)`);
  console.log(`  JSON: ${jsonPath} (${sprites.length} glyphs, ${(fs.statSync(jsonPath).size / 1024).toFixed(1)} KB)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
