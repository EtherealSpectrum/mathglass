const fs = require('fs');
const path = require('path');

const desktopDir = __dirname;
const rootDir = path.resolve(desktopDir, '..');
const bundleDir = path.join(desktopDir, '.bundle');
const outDir = path.join(bundleDir, 'web');

if (!fs.existsSync(path.join(rootDir, 'popup.html'))) {
  console.error('Σφάλμα: Δεν βρέθηκε το ../popup.html. Εκτελέστε το release build από τον φάκελο desktop/ μέσα στο αποσυμπιεσμένο πακέτο MathGlass.');
  process.exit(1);
}

fs.rmSync(bundleDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

function copyRecursive(src, dest, shouldSkip) {
  if (!fs.existsSync(src)) return 0;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    let count = 0;
    for (const entry of fs.readdirSync(src)) {
      const childSrc = path.join(src, entry);
      const childDest = path.join(dest, entry);
      if (shouldSkip && shouldSkip(childSrc)) continue;
      count += copyRecursive(childSrc, childDest, shouldSkip);
    }
    return count;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return 1;
}

function writePreparedPopupHtml(srcPath, destPath) {
  let html = fs.readFileSync(srcPath, 'utf8');
  if (!/<meta\s+name="mg-ai-ocr"/i.test(html)) {
    html = html.replace('</head>', '    <meta name="mg-ai-ocr" content="disabled">\n</head>');
  }
  for (const tag of [
    'MG_EDITOR_AI_OCR_BTNS',
    'MG_NOTEPAD_AI_OCR_BTNS',
    'MG_AI_OCR_SETTINGS',
    'MG_AI_OCR_MODALS',
  ]) {
    html = html.replace(new RegExp(`\\s*<!-- ${tag}_START -->[\\s\\S]*?<!-- ${tag}_END -->`, 'g'), '');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, html, 'utf8');
  return 1;
}

let copied = 0;
copied += writePreparedPopupHtml(path.join(rootDir, 'popup.html'), path.join(outDir, 'popup.html'));
copied += copyRecursive(path.join(rootDir, 'busytex-runner.html'), path.join(outDir, 'busytex-runner.html'));
copied += copyRecursive(path.join(rootDir, 'THIRD-PARTY-LICENSES.txt'), path.join(outDir, 'THIRD-PARTY-LICENSES.txt'));
copied += copyRecursive(path.join(rootDir, 'css'), path.join(outDir, 'css'));
copied += copyRecursive(path.join(rootDir, 'icons'), path.join(outDir, 'icons'));
copied += copyRecursive(path.join(rootDir, 'assets'), path.join(outDir, 'assets'), srcPath => {
  const rel = path.relative(path.join(rootDir, 'assets'), srcPath).replace(/\\/g, '/');
  return rel === 'music/custom' || rel.startsWith('music/custom/') || rel === 'wallpapers/custom' || rel.startsWith('wallpapers/custom/');
});

const libCount = copyRecursive(path.join(rootDir, 'lib'), path.join(outDir, 'lib'));
copied += libCount;
if (libCount === 0) {
  console.warn('Προειδοποίηση: Ο φάκελος ../lib/ (MathJax, html2canvas, jspdf) δεν βρέθηκε. Βεβαιωθείτε ότι υπάρχει στο root πριν το τελικό πακέτο Release.');
}

copied += copyRecursive(path.join(rootDir, 'js'), path.join(outDir, 'js'), srcPath => {
  const rel = path.relative(path.join(rootDir, 'js'), srcPath).replace(/\\/g, '/');
  return rel === 'background.js'
    || rel === 'offscreen-music.js'
    || rel === 'popup/ai-ocr'
    || rel.startsWith('popup/ai-ocr/');
});

function convertIndexedPngToRgba(srcBuf) {
  if (srcBuf[25] === 6) return srcBuf;
  if (srcBuf[25] !== 3 || srcBuf[24] !== 8) return srcBuf;
  const zlib = require('zlib');
  const w = srcBuf.readUInt32BE(16);
  const h = srcBuf.readUInt32BE(20);
  let offset = 8, plte = null, trns = null;
  const idat = [];
  while (offset + 8 <= srcBuf.length) {
    const len = srcBuf.readUInt32BE(offset);
    const type = srcBuf.toString('ascii', offset + 4, offset + 8);
    const data = srcBuf.subarray(offset + 8, offset + 8 + len);
    if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    offset += 12 + len;
  }
  if (!plte || idat.length === 0) return srcBuf;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = 1 + w;
  const unfilt = Buffer.alloc(h * w);
  for (let y = 0; y < h; y++) {
    const rowStart = y * stride;
    const f = raw[rowStart];
    for (let x = 0; x < w; x++) {
      const val = raw[rowStart + 1 + x];
      const a = x > 0 ? unfilt[y * w + x - 1] : 0;
      const b = y > 0 ? unfilt[(y - 1) * w + x] : 0;
      const c = (x > 0 && y > 0) ? unfilt[(y - 1) * w + x - 1] : 0;
      let rec = val;
      if (f === 1) rec = (val + a) & 0xff;
      else if (f === 2) rec = (val + b) & 0xff;
      else if (f === 3) rec = (val + ((a + b) >> 1)) & 0xff;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        rec = (val + pr) & 0xff;
      }
      unfilt[y * w + x] = rec;
    }
  }
  const rgba = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    rgba[y * (1 + w * 4)] = 0;
    for (let x = 0; x < w; x++) {
      const idx = unfilt[y * w + x];
      const dst = y * (1 + w * 4) + 1 + x * 4;
      rgba[dst] = plte[idx * 3] ?? 0;
      rgba[dst + 1] = plte[idx * 3 + 1] ?? 0;
      rgba[dst + 2] = plte[idx * 3 + 2] ?? 0;
      rgba[dst + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
    }
  }
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const chunk = (type, data) => {
    const buf = Buffer.alloc(12 + data.length);
    buf.writeUInt32BE(data.length, 0);
    buf.write(type, 4, 4, 'ascii');
    data.copy(buf, 8);
    let crc = 0xffffffff;
    for (let i = 4; i < 8 + data.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    buf.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
    return buf;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rgba)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ensureBuildIcons() {
  const buildDir = path.join(desktopDir, 'build');
  fs.mkdirSync(buildDir, { recursive: true });
  const pngOut = path.join(buildDir, 'icon.png');
  const icoOut = path.join(buildDir, 'icon.ico');
  const src256 = path.join(rootDir, 'icons', 'icon256.png');

  if (fs.existsSync(src256) && (!fs.existsSync(pngOut) || fs.readFileSync(pngOut)[25] !== 6)) {
    fs.writeFileSync(pngOut, convertIndexedPngToRgba(fs.readFileSync(src256)));
  }
  if (!fs.existsSync(icoOut)) {
    const pngPaths = [
      path.join(rootDir, 'icons', 'icon16.png'),
      path.join(rootDir, 'icons', 'icon48.png'),
      path.join(rootDir, 'icons', 'icon128.png'),
      src256,
    ].filter(p => fs.existsSync(p));
    if (pngPaths.length > 0) {
      const entries = pngPaths.map(p => {
        const data = fs.readFileSync(p);
        const w = data.readUInt32BE(16);
        const h = data.readUInt32BE(20);
        return { data, w, h };
      });
      const headerSize = 6 + entries.length * 16;
      const out = Buffer.alloc(headerSize + entries.reduce((sum, e) => sum + e.data.length, 0));
      out.writeUInt16LE(0, 0);
      out.writeUInt16LE(1, 2);
      out.writeUInt16LE(entries.length, 4);
      let offset = headerSize;
      entries.forEach((e, idx) => {
        const base = 6 + idx * 16;
        out.writeUInt8(e.w >= 256 ? 0 : e.w, base);
        out.writeUInt8(e.h >= 256 ? 0 : e.h, base + 1);
        out.writeUInt8(0, base + 2);
        out.writeUInt8(0, base + 3);
        out.writeUInt16LE(1, base + 4);
        out.writeUInt16LE(32, base + 6);
        out.writeUInt32LE(e.data.length, base + 8);
        out.writeUInt32LE(offset, base + 12);
        e.data.copy(out, offset);
        offset += e.data.length;
      });
      fs.writeFileSync(icoOut, out);
    }
  }
}

ensureBuildIcons();

console.log(`MathGlass Desktop: Προετοιμάστηκαν ${copied} αρχεία στο .bundle/web για το release.`);

