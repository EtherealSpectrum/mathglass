const fs = require('fs');
const path = require('path');

const mobileDir = __dirname;
const rootDir = path.resolve(mobileDir, '..');
const wwwDir = path.join(mobileDir, 'www');
const resDir = path.join(mobileDir, 'android', 'app', 'src', 'main', 'res');

if (!fs.existsSync(path.join(rootDir, 'popup.html'))) {
  console.error('Σφάλμα: Δεν βρέθηκε το ../popup.html. Εκτελέστε το script από τον φάκελο mobile/.');
  process.exit(1);
}

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(wwwDir, { recursive: true });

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
copied += writePreparedPopupHtml(path.join(rootDir, 'popup.html'), path.join(wwwDir, 'index.html'));
copied += writePreparedPopupHtml(path.join(rootDir, 'popup.html'), path.join(wwwDir, 'popup.html'));
copied += copyRecursive(path.join(rootDir, 'busytex-runner.html'), path.join(wwwDir, 'busytex-runner.html'));
copied += copyRecursive(path.join(rootDir, 'THIRD-PARTY-LICENSES.txt'), path.join(wwwDir, 'THIRD-PARTY-LICENSES.txt'));
copied += copyRecursive(path.join(rootDir, 'css'), path.join(wwwDir, 'css'));
copied += copyRecursive(path.join(rootDir, 'icons'), path.join(wwwDir, 'icons'));
copied += copyRecursive(path.join(rootDir, 'assets'), path.join(wwwDir, 'assets'), srcPath => {
  const rel = path.relative(path.join(rootDir, 'assets'), srcPath).replace(/\\/g, '/');
  return rel === 'music/custom' || rel.startsWith('music/custom/') || rel === 'wallpapers/custom' || rel.startsWith('wallpapers/custom/');
});

const libCount = copyRecursive(path.join(rootDir, 'lib'), path.join(wwwDir, 'lib'));
copied += libCount;
if (libCount === 0) {
  console.warn('Προειδοποίηση: Ο φάκελος ../lib/ (MathJax, html2canvas, jspdf) δεν βρέθηκε.');
}

copied += copyRecursive(path.join(rootDir, 'js'), path.join(wwwDir, 'js'), srcPath => {
  const rel = path.relative(path.join(rootDir, 'js'), srcPath).replace(/\\/g, '/');
  return rel === 'background.js'
    || rel === 'offscreen-music.js'
    || rel === 'popup/ai-ocr'
    || rel.startsWith('popup/ai-ocr/');
});

function syncAndroidLauncherIcons() {
  const densityMap = [
    { folder: 'mipmap-mdpi', src: 'icon48.png' },
    { folder: 'mipmap-hdpi', src: 'icon128.png' },
    { folder: 'mipmap-xhdpi', src: 'icon128.png' },
    { folder: 'mipmap-xxhdpi', src: 'icon256.png' },
    { folder: 'mipmap-xxxhdpi', src: 'icon256.png' },
  ];
  let synced = 0;
  for (const { folder, src } of densityMap) {
    const srcPath = path.join(rootDir, 'icons', src);
    if (!fs.existsSync(srcPath)) continue;
    const targetDir = path.join(resDir, folder);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.copyFileSync(srcPath, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(srcPath, path.join(targetDir, 'ic_launcher_round.png'));
    synced += 2;
  }
  return synced;
}

const iconCount = syncAndroidLauncherIcons();
console.log(`MathGlass Mobile: Προετοιμάστηκαν ${copied} web αρχεία στο mobile/www και ${iconCount} εικονίδια launcher.`);
