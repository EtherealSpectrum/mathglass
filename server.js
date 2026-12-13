const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const HOST = '0.0.0.0';

const ROOT_DIR = __dirname;
const POPUP_HTML_PATH = path.join(ROOT_DIR, 'popup.html');
const ASSETS_DIR = path.resolve(ROOT_DIR, 'assets');
const CUSTOM_MUSIC_DIR = path.resolve(ASSETS_DIR, 'music', 'custom');
const WALLPAPERS_DIR = path.resolve(ASSETS_DIR, 'wallpapers', 'custom');
const MUSIC_INDEX_PATH = path.resolve(CUSTOM_MUSIC_DIR, 'index.json');
const WALLPAPER_INDEX_PATH = path.resolve(WALLPAPERS_DIR, 'index.json');

const PUBLIC_STATIC_DIRS = ['css', 'icons', 'js', 'lib'];
const PUBLIC_ROOT_FILES = new Map([
  ['/popup.html', 'popup.html'],
  ['/ai-ocr-guide.html', 'ai-ocr-guide.html'],
  ['/busytex-runner.html', 'busytex-runner.html'],
  ['/manifest.json', 'manifest.json'],
  ['/THIRD-PARTY-LICENSES.txt', 'THIRD-PARTY-LICENSES.txt'],
]);

const AUDIO_EXT_MIME = Object.freeze({
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.webm': 'audio/webm',
});

const IMAGE_EXT_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
});

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_CUSTOM_MUSIC_COUNT = 30;
const MAX_WALLPAPER_COUNT = 6;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

function ensureStorageDirs() {
  fs.mkdirSync(CUSTOM_MUSIC_DIR, { recursive: true });
  fs.mkdirSync(WALLPAPERS_DIR, { recursive: true });
}

function decodeHeaderValue(raw, fallback = '') {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return decodeURIComponent(raw.trim());
  } catch {
    return raw.trim();
  }
}

function sanitizeBaseName(rawName, fallback = 'asset') {
  const base = path.basename(String(rawName || fallback)).replace(/\.[^.]+$/, '');
  const ascii = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii || fallback;
}

function resolveInside(baseDir, filename) {
  const cleanName = path.basename(String(filename || ''));
  if (!cleanName || cleanName === '.' || cleanName === '..') return null;
  const target = path.resolve(baseDir, cleanName);
  if (!target.startsWith(baseDir + path.sep)) return null;
  return target;
}

function removeFileIfExists(targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) return;
  try {
    fs.unlinkSync(targetPath);
  } catch { }
}

function readIndex(indexPath, baseDir) {
  ensureStorageDirs();
  if (!fs.existsSync(indexPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    const existing = [];
    for (const entry of parsed) {
      if (!entry || !SAFE_ID_RE.test(String(entry.id || ''))) continue;
      const target = resolveInside(baseDir, entry.filename);
      if (!target || !fs.existsSync(target)) continue;
      existing.push(entry);
    }
    return existing;
  } catch {
    return [];
  }
}

function writeIndex(indexPath, items) {
  ensureStorageDirs();
  fs.writeFileSync(indexPath, JSON.stringify(items, null, 2), 'utf8');
}

function trimItemsToLimit(items, baseDir, limit, evictFrom = 'start') {
  while (items.length > limit) {
    const evicted = evictFrom === 'end' ? items.pop() : items.shift();
    if (evicted) {
      removeFileIfExists(resolveInside(baseDir, evicted.filename));
    }
  }
}

function deleteIndexedAsset({ indexPath, baseDir, id, invalidIdMessage, notFoundMessage }) {
  const cleanId = String(id || '');
  if (!SAFE_ID_RE.test(cleanId)) {
    return { status: 400, body: { error: invalidIdMessage } };
  }
  const items = readIndex(indexPath, baseDir);
  const idx = items.findIndex(entry => entry.id === cleanId);
  if (idx < 0) {
    return { status: 404, body: { error: notFoundMessage } };
  }
  const [removed] = items.splice(idx, 1);
  removeFileIfExists(resolveInside(baseDir, removed.filename));
  writeIndex(indexPath, items);
  return { status: 200, body: { ok: true } };
}

function parseAudioNameMeta(filename) {
  const clean = path.basename(String(filename || 'Ήχος χρήστη'))
    .replace(/\.[^.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Ήχος χρήστη';
  const match = clean.match(/^(.+?)\s[-—]\s(.+)$/);
  if (match && match[1].trim() && match[2].trim()) {
    return { artist: match[1].trim().slice(0, 120), title: match[2].trim().slice(0, 140) };
  }
  return { title: clean.slice(0, 140), artist: 'Τοπικό αρχείο' };
}

function parseExtension(rawName, extMap, contentType) {
  const rawExt = path.extname(String(rawName || '')).toLowerCase();
  if (Object.prototype.hasOwnProperty.call(extMap, rawExt)) return rawExt;
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  for (const [ext, mime] of Object.entries(extMap)) {
    if (mime === ct) return ext;
  }
  return null;
}

function isAllowedMime(contentType, expectedPrefix) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!ct || ct === 'application/octet-stream') return true;
  if (expectedPrefix === 'image/' && ct === 'image/svg+xml') return false;
  return ct.startsWith(expectedPrefix);
}

function createUniqueAssetName(prefix, origName, fallbackSlug, ext) {
  const id = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const slug = sanitizeBaseName(origName, fallbackSlug);
  const filename = `${slug}-${id.slice(-6)}${ext}`;
  return { id, filename };
}

ensureStorageDirs();

app.disable('x-powered-by');

app.use((req, res, next) => {
  if (req.path.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
  } else {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

const rawAssetUpload = express.raw({
  type: '*/*',
  limit: MAX_UPLOAD_BYTES,
});

app.get('/api/assets/music', (_req, res) => {
  const items = readIndex(MUSIC_INDEX_PATH, CUSTOM_MUSIC_DIR);
  res.json({ items });
});

app.post('/api/assets/music', rawAssetUpload, (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Empty audio payload.' });
  }
  const origName = decodeHeaderValue(req.get('x-file-name'), 'custom-track.mp3');
  const contentType = req.get('content-type') || '';
  const ext = parseExtension(origName, AUDIO_EXT_MIME, contentType);
  if (!ext || !isAllowedMime(contentType, 'audio/')) {
    return res.status(415).json({ error: 'Unsupported audio file format.' });
  }

  const parsedMeta = parseAudioNameMeta(origName);
  const title = decodeHeaderValue(req.get('x-track-title'), parsedMeta.title).slice(0, 140) || parsedMeta.title;
  const artist = decodeHeaderValue(req.get('x-track-artist'), parsedMeta.artist).slice(0, 120) || parsedMeta.artist;
  const { id, filename } = createUniqueAssetName('custom', origName, 'track', ext);
  const targetPath = resolveInside(CUSTOM_MUSIC_DIR, filename);
  if (!targetPath) {
    return res.status(400).json({ error: 'Invalid target filename.' });
  }

  try {
    ensureStorageDirs();
    fs.writeFileSync(targetPath, req.body);

    const item = {
      id,
      title,
      artist,
      filename,
      url: `/assets/music/custom/${encodeURIComponent(filename)}`,
      mimeType: AUDIO_EXT_MIME[ext] || 'audio/mpeg',
      size: req.body.length,
      createdAt: Date.now(),
    };

    const items = readIndex(MUSIC_INDEX_PATH, CUSTOM_MUSIC_DIR);
    items.push(item);
    trimItemsToLimit(items, CUSTOM_MUSIC_DIR, MAX_CUSTOM_MUSIC_COUNT, 'start');
    writeIndex(MUSIC_INDEX_PATH, items);

    return res.status(201).json({ item });
  } catch {
    removeFileIfExists(targetPath);
    return res.status(500).json({ error: 'Failed to store audio asset.' });
  }
});

app.delete('/api/assets/music/:id', (req, res) => {
  try {
    const result = deleteIndexedAsset({
      indexPath: MUSIC_INDEX_PATH,
      baseDir: CUSTOM_MUSIC_DIR,
      id: req.params.id,
      invalidIdMessage: 'Invalid track id.',
      notFoundMessage: 'Track not found.',
    });
    return res.status(result.status).json(result.body);
  } catch {
    return res.status(500).json({ error: 'Failed to delete track.' });
  }
});

app.get('/api/assets/wallpapers', (_req, res) => {
  const items = readIndex(WALLPAPER_INDEX_PATH, WALLPAPERS_DIR);
  res.json({ items });
});

app.post('/api/assets/wallpapers', rawAssetUpload, (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Empty image payload.' });
  }
  const origName = decodeHeaderValue(req.get('x-file-name'), 'wallpaper.png');
  const contentType = req.get('content-type') || '';
  const ext = parseExtension(origName, IMAGE_EXT_MIME, contentType);
  if (!ext || !isAllowedMime(contentType, 'image/')) {
    return res.status(415).json({ error: 'Unsupported wallpaper image format.' });
  }

  const fallbackName = path.basename(origName).replace(/\.[^.]+$/, '') || 'Ταπετσαρία';
  const name = decodeHeaderValue(req.get('x-wallpaper-name'), fallbackName).slice(0, 120) || fallbackName;
  const rawLum = Number(req.get('x-wallpaper-lum'));
  const avgLum = Number.isFinite(rawLum) ? Math.max(0, Math.min(1, rawLum)) : 0.5;
  const rawW = Number.parseInt(req.get('x-wallpaper-width') || '0', 10);
  const rawH = Number.parseInt(req.get('x-wallpaper-height') || '0', 10);
  const width = Number.isFinite(rawW) && rawW > 0 ? rawW : 0;
  const height = Number.isFinite(rawH) && rawH > 0 ? rawH : 0;

  const { id, filename } = createUniqueAssetName('wp', origName, 'wallpaper', ext);
  const targetPath = resolveInside(WALLPAPERS_DIR, filename);
  if (!targetPath) {
    return res.status(400).json({ error: 'Invalid target filename.' });
  }

  try {
    ensureStorageDirs();
    fs.writeFileSync(targetPath, req.body);

    const item = {
      id,
      name,
      filename,
      url: `/assets/wallpapers/custom/${encodeURIComponent(filename)}`,
      mimeType: IMAGE_EXT_MIME[ext] || 'image/png',
      avgLum,
      width,
      height,
      size: req.body.length,
      createdAt: Date.now(),
    };

    const items = readIndex(WALLPAPER_INDEX_PATH, WALLPAPERS_DIR);
    items.unshift(item);
    trimItemsToLimit(items, WALLPAPERS_DIR, MAX_WALLPAPER_COUNT, 'end');
    writeIndex(WALLPAPER_INDEX_PATH, items);

    return res.status(201).json({ item });
  } catch {
    removeFileIfExists(targetPath);
    return res.status(500).json({ error: 'Failed to store wallpaper asset.' });
  }
});

app.delete('/api/assets/wallpapers/:id', (req, res) => {
  try {
    const result = deleteIndexedAsset({
      indexPath: WALLPAPER_INDEX_PATH,
      baseDir: WALLPAPERS_DIR,
      id: req.params.id,
      invalidIdMessage: 'Invalid wallpaper id.',
      notFoundMessage: 'Wallpaper not found.',
    });
    return res.status(result.status).json(result.body);
  } catch {
    return res.status(500).json({ error: 'Failed to delete wallpaper.' });
  }
});

app.use('/api/assets', (err, _req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'File exceeds 25MB upload limit.' });
  }
  return next(err);
});

const AI_MODEL = 'gemini-4-hydrogen';
const ALLOWED_OCR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_OCR_IMAGE_BYTES = 10 * 1024 * 1024;
const aiJsonParser = express.json({ limit: '15mb' });

let cachedGenAiPkg = null;
function getGenAiPkg() {
  if (!cachedGenAiPkg) {
    cachedGenAiPkg = require('@google/genai');
  }
  return cachedGenAiPkg;
}

function createGeminiClient() {
  const apiKey = typeof process.env.GEMINI_API_KEY === 'string' ? process.env.GEMINI_API_KEY.trim() : '';
  if (!apiKey || apiKey === 'your_gemini_api_key') {
    const err = new Error('Η υπηρεσία AI / OCR δεν είναι ρυθμισμένη στον server (λείπει το GEMINI_API_KEY). Πατήστε το κουμπί «i» στις Ρυθμίσεις για οδηγίες.');
    err.statusCode = 503;
    throw err;
  }
  const { GoogleGenAI } = getGenAiPkg();
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseJsonResponseText(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  const fenced = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : txt;
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function mapAiErrorResponse(err) {
  const statusRaw = Number(err?.statusCode || err?.status || 0);
  if (statusRaw === 503) {
    return { status: 503, error: err.message };
  }
  if (statusRaw === 429) {
    return { status: 429, error: 'Υπέρβαση ορίου αιτημάτων Gemini API. Δοκιμάστε ξανά σε λίγο.' };
  }
  if (statusRaw === 401 || statusRaw === 403) {
    return { status: 502, error: 'Αποτυχία ελέγχου ταυτότητας με το Gemini API (μη έγκυρο κλειδί server).' };
  }
  if (statusRaw === 400) {
    return { status: 400, error: 'Το αίτημα απορρίφθηκε από το μοντέλο AI. Δοκιμάστε διαφορετική διατύπωση ή εικόνα.' };
  }
  return { status: 502, error: 'Σφάλμα επικοινωνίας με την υπηρεσία AI. Προσπαθήστε ξανά.' };
}

function buildAiAssistPrompts({ prompt, currentTex, mode, task }) {
  const isNotepad = mode === 'notepad';
  const taskLabel = {
    convert: 'Μετατροπή περιγραφής σε έγκυρο κώδικα',
    solve: 'Επίλυση βήμα-βήμα και τελικό αποτέλεσμα',
    fix: 'Διόρθωση συντακτικών σφαλμάτων LaTeX / phpBB',
    explain: 'Σύντομη μαθηματική ανάλυση & απλοποίηση',
    custom: 'Ελεύθερη βοήθεια μαθηματικών & LaTeX',
  }[task] || 'Βοήθεια LaTeX';

  const systemInstruction = isNotepad
    ? [
        'Είσαι μαθηματικός βοηθός για το MathGlass Σημειωματάριο (phpBB / mathematica.gr).',
        'Απαντάς στα Ελληνικά, με καθαρά μαθηματικά ενσωματωμένα σε $...$ (εντός γραμμής) ή $$...$$ (εκτός γραμμής).',
        'Μπορείς να χρησιμοποιείς βασικά phpBB tags όπως [b]...[/b] όπου βοηθά την αναγνωσιμότητα.',
        'Επίστρεψε αυστηρά έγκυρο JSON με τα πεδία "output" (το έτοιμο κείμενο για επικόλληση στο σημειωματάριο) και "explanation" (σύντομη περιγραφή στα ελληνικά).',
      ].join(' ')
    : [
        'Είσαι ειδικός βοηθός LaTeX για το MathGlass Editor.',
        'Στο πεδίο "output" επίστρεψε ΜΟΝΟ καθαρό, έγκυρο κώδικα LaTeX κατάλληλο για MathJax/KaTeX/BusyTeX, ΧΩΡΙΣ εξωτερικά $...$, $$...$$ ή ```latex.',
        'Για πολλαπλές γραμμές ή βήματα επίλυσης χρησιμοποίησε \\begin{aligned} ... \\end{aligned}.',
        'Στο πεδίο "explanation" γράψε σύντομη επεξήγηση στα Ελληνικά.',
      ].join(' ');

  const parts = [`Ενέργεια: ${taskLabel}`];
  if (prompt) parts.push(`Οδηγία χρήστη:\n${prompt}`);
  if (currentTex) parts.push(`Τρέχων κώδικας στον επεξεργαστή:\n${currentTex}`);
  return { systemInstruction, userPrompt: parts.join('\n\n') };
}

function buildOcrPrompts({ mode, hint }) {
  const isNotepad = mode === 'notepad';
  const systemInstruction = isNotepad
    ? [
        'Είσαι μηχανή OCR μαθηματικών και εγγράφων για το MathGlass Σημειωματάριο.',
        'Ανάγνωσε με ακρίβεια το κείμενο και τους μαθηματικούς τύπους της εικόνας.',
        'Στο πεδίο "output" απόδωσε το πεζό κείμενο αυτούσιο (π.χ. στα Ελληνικά ή Αγγλικά) και κάθε μαθηματική έκφραση μέσα σε $...$ ή $$...$$.',
        'Στο πεδίο "notes" σημείωσε τυχόν αβεβαιότητες ανάγνωσης στα Ελληνικά (ή κενό string αν είναι καθαρό).',
      ].join(' ')
    : [
        'Είσαι μηχανή OCR μαθηματικών εξισώσεων για το MathGlass LaTeX Editor.',
        'Μετάτρεψε με ακρίβεια τη μαθηματική έκφραση ή το σύστημα εξισώσεων της εικόνας σε καθαρό LaTeX.',
        'Στο πεδίο "output" βάλε ΜΟΝΟ έγκυρο LaTeX ΧΩΡΙΣ $...$, $$...$$ ή markdown code fences. Για πολλαπλές γραμμές χρησιμοποίησε \\begin{aligned} ... \\end{aligned}.',
        'Στο πεδίο "notes" δώσε σύντομη επιβεβαίωση ή σημείωση στα Ελληνικά.',
      ].join(' ');

  const userPrompt = hint
    ? `Ανάγνωσε την εικόνα και εξήγαγε το μαθηματικό περιεχόμενο.\nΕπιπλέον οδηγία: ${hint}`
    : 'Ανάγνωσε την εικόνα και εξήγαγε με ακρίβεια τις μαθηματικές εκφράσεις σε LaTeX.';

  return { systemInstruction, userPrompt };
}

app.post('/api/ai/assist', aiJsonParser, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    const currentTex = typeof body.currentTex === 'string' ? body.currentTex.trim().slice(0, 12000) : '';
    const mode = body.mode === 'notepad' ? 'notepad' : 'editor';
    const task = ['convert', 'solve', 'fix', 'explain', 'custom'].includes(body.task) ? body.task : 'convert';

    if (!prompt && !currentTex) {
      return res.status(400).json({ error: 'Συμπληρώστε ένα αίτημα ή γράψτε πρώτα μια έκφραση στον επεξεργαστή.' });
    }

    const ai = createGeminiClient();
    const { Type } = getGenAiPkg();
    const { systemInstruction, userPrompt } = buildAiAssistPrompts({ prompt, currentTex, mode, task });

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            output: { type: Type.STRING, description: 'Έτοιμος κώδικας LaTeX ή κείμενο phpBB/LaTeX' },
            explanation: { type: Type.STRING, description: 'Σύντομη επεξήγηση στα Ελληνικά' },
          },
          required: ['output', 'explanation'],
        },
      },
    });

    const parsed = parseJsonResponseText(response.text);
    const output = (parsed && typeof parsed.output === 'string' ? parsed.output : String(response.text || '')).trim();
    const explanation = (parsed && typeof parsed.explanation === 'string' ? parsed.explanation : '').trim();

    if (!output && !explanation) {
      return res.status(502).json({ error: 'Το μοντέλο AI επέστρεψε κενή απάντηση.' });
    }

    return res.json({
      ok: true,
      output,
      latex: output,
      explanation,
      mode,
      task,
    });
  } catch (err) {
    const mapped = mapAiErrorResponse(err);
    return res.status(mapped.status).json({ error: mapped.error });
  }
});

app.post('/api/ai/ocr', aiJsonParser, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const mode = body.mode === 'notepad' ? 'notepad' : 'editor';
    const hint = typeof body.hint === 'string' ? body.hint.trim().slice(0, 500) : '';
    let mimeType = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : '';
    let base64Raw = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';

    const dataUrlMatch = base64Raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      if (!mimeType) mimeType = dataUrlMatch[1].toLowerCase();
      base64Raw = dataUrlMatch[2].trim();
    }

    if (!ALLOWED_OCR_MIMES.has(mimeType)) {
      return res.status(415).json({ error: 'Μη υποστηριζόμενος τύπος εικόνας για OCR (επιτρέπονται PNG, JPEG, WebP, GIF).' });
    }
    if (!base64Raw || !/^[A-Za-z0-9+/=]+$/.test(base64Raw.replace(/\s+/g, ''))) {
      return res.status(400).json({ error: 'Δεν ελήφθη έγκυρο αρχείο εικόνας για σάρωση OCR.' });
    }

    const cleanBase64 = base64Raw.replace(/\s+/g, '');
    const decodedBytes = Buffer.byteLength(cleanBase64, 'base64');
    if (decodedBytes <= 0) {
      return res.status(400).json({ error: 'Η εικόνα είναι κενή.' });
    }
    if (decodedBytes > MAX_OCR_IMAGE_BYTES) {
      return res.status(413).json({ error: 'Η εικόνα υπερβαίνει το όριο των 10 MB για OCR.' });
    }

    const ai = createGeminiClient();
    const { Type } = getGenAiPkg();
    const { systemInstruction, userPrompt } = buildOcrPrompts({ mode, hint });

    const response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType, data: cleanBase64 } },
          { text: userPrompt },
        ],
      },
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            output: { type: Type.STRING, description: 'Αναγνωρισμένος κώδικας LaTeX ή υβριδικό κείμενο' },
            notes: { type: Type.STRING, description: 'Σημειώσεις OCR στα Ελληνικά' },
          },
          required: ['output', 'notes'],
        },
      },
    });

    const parsed = parseJsonResponseText(response.text);
    const output = (parsed && typeof parsed.output === 'string' ? parsed.output : String(response.text || '')).trim();
    const notes = (parsed && typeof parsed.notes === 'string' ? parsed.notes : '').trim();

    if (!output) {
      return res.status(502).json({ error: 'Δεν αναγνωρίστηκαν μαθηματικές εκφράσεις στην εικόνα.' });
    }

    return res.json({
      ok: true,
      output,
      latex: output,
      notes,
      mode,
    });
  } catch (err) {
    const mapped = mapAiErrorResponse(err);
    return res.status(mapped.status).json({ error: mapped.error });
  }
});

app.use('/api/ai', (err, _req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Το αίτημα υπερβαίνει το όριο μεγέθους (15 MB).' });
  }
  return next(err);
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.get(['/', '/index.html'], (_req, res) => {
  res.sendFile(POPUP_HTML_PATH);
});

for (const [routePath, fileName] of PUBLIC_ROOT_FILES.entries()) {
  app.get(routePath, (_req, res) => {
    res.sendFile(path.join(ROOT_DIR, fileName));
  });
}

app.use('/assets', express.static(ASSETS_DIR, {
  index: false,
  etag: true,
  lastModified: true,
  acceptRanges: true,
}));
app.use('/assets', (_req, res) => {
  res.status(404).end();
});

for (const dirName of PUBLIC_STATIC_DIRS) {
  app.use(`/${dirName}`, express.static(path.join(ROOT_DIR, dirName), {
    index: false,
    etag: false,
    lastModified: false,
  }));
  app.use(`/${dirName}`, (_req, res) => {
    res.status(404).end();
  });
}

app.use((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  const ext = path.extname(req.path || '').toLowerCase();
  if (ext && ext !== '.html') {
    return res.status(404).end();
  }
  return res.sendFile(POPUP_HTML_PATH);
});

function loadLocalEnvFileIfPresent() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
      return;
    }
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch { }
}

if (require.main === module) {
  loadLocalEnvFileIfPresent();
  app.listen(PORT, HOST, () => {
    console.log(`MathGlass server listening on http://${HOST}:${PORT}`);
  });
}

module.exports = { app };
