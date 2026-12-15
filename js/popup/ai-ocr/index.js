import { KEYS } from '../../core/constants.js';
import { $, on, isWebAppMode } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import { get, set, remove, onChanged } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { copyText, feedback } from '../actions/index.js';

const MAX_OCR_DIMENSION = 2048;
const MAX_AI_IMAGES = 4;
const DIRECT_OCR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const BYOK_STORAGE_KEY = 'mg_byok_api_key';
const GEMINI_AI_MODEL = 'gemini-4-hydrogen';
const GEMINI_REST_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

let activeAiMode = 'editor';
let activeOcrMode = 'editor';
let activeAiTask = 'convert';
let aiAttachedImages = []; // Array<{ dataUrl, base64, mimeType, name }>
let currentOcrImage = null; // { dataUrl, base64, mimeType, name }
let activeAiAbort = null;
let activeOcrAbort = null;
let cachedExtensionByokKey = '';

function getByokApiKey() {
  try {
    const raw = typeof localStorage !== 'undefined' ? (localStorage.getItem(BYOK_STORAGE_KEY) || '') : '';
    return raw.trim() || cachedExtensionByokKey;
  } catch {
    return cachedExtensionByokKey;
  }
}

export function resolveAiExecutionMode(apiPath) {
  if (typeof window !== 'undefined' && typeof window.MATHGLASS_AI_BASE_URL === 'string' && window.MATHGLASS_AI_BASE_URL.trim()) {
    return {
      transport: 'server',
      endpoint: `${window.MATHGLASS_AI_BASE_URL.replace(/\/+$/, '')}${apiPath}`,
    };
  }
  if (isWebAppMode() && typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:')) {
    return {
      transport: 'server',
      endpoint: apiPath,
    };
  }
  return {
    transport: 'direct-gemini',
    endpoint: `${GEMINI_REST_BASE}/${GEMINI_AI_MODEL}:generateContent`,
  };
}

function getAiRequestHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  const key = getByokApiKey();
  if (key) {
    headers['X-MathGlass-Api-Key'] = key;
  }
  return headers;
}

export function parseJsonResponseText(rawText) {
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

export function buildAiAssistPrompts({ prompt, currentTex, mode, task, imageCount = 0 }) {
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
  if (imageCount > 0) {
    parts.push(`Συνημμένες εικόνες: ${imageCount}. Ανάλυσε προσεκτικά το περιεχόμενο των εικόνων σε συνδυασμό με την ενέργεια και την οδηγία χρήστη.`);
  }
  return { systemInstruction, userPrompt: parts.join('\n\n') };
}

export function buildOcrPrompts({ mode, hint }) {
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

function mapDirectGeminiError(status, apiPayload) {
  const msg = String(apiPayload?.error?.message || '').trim();
  if (status === 429) {
    return 'Υπέρβαση ορίου αιτημάτων Gemini API. Δοκιμάστε ξανά σε λίγο.';
  }
  if (status === 401 || status === 403 || /api key/i.test(msg)) {
    return 'Αποτυχία ελέγχου ταυτότητας με το Gemini API. Ελέγξτε το προσωπικό σας κλειδί στις Ρυθμίσεις (BYOK API Key).';
  }
  if (status === 400) {
    return 'Το αίτημα απορρίφθηκε από το μοντέλο AI. Δοκιμάστε διαφορετική διατύπωση ή εικόνα.';
  }
  return msg || `Σφάλμα επικοινωνίας με το Gemini API (${status || 'δικτύου'}). Προσπαθήστε ξανά.`;
}

function extractGeminiCandidateText(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter(p => typeof p?.text === 'string')
    .map(p => p.text)
    .join('')
    .trim();
}

async function callDirectGemini({ endpoint, apiKey, systemInstruction, parts, responseSchema, signal, fetchImpl = fetch }) {
  const trimmedKey = String(apiKey || '').trim();
  if (!trimmedKey) {
    throw new Error('Δεν βρέθηκε κλειδί Gemini API. Εισάγετε το προσωπικό σας κλειδί στις Ρυθμίσεις (Προσωπικό Κλειδί BYOK) — πατήστε «i» για οδηγίες.');
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': trimmedKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: 'user',
          parts,
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    }),
    signal,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(mapDirectGeminiError(res.status, payload));
  }

  const rawText = extractGeminiCandidateText(payload);
  return { rawText, parsed: parseJsonResponseText(rawText) };
}

export async function requestGeminiAssistDirect({ endpoint, apiKey, prompt, currentTex, mode, task, images = [], signal, fetchImpl }) {
  const validImages = Array.isArray(images)
    ? images
        .map(img => ({
          mimeType: String(img?.mimeType || '').split(';')[0].trim().toLowerCase(),
          data: String(img?.base64 || img?.imageBase64 || img?.data || '').trim(),
        }))
        .filter(img => img.mimeType && img.data)
        .slice(0, MAX_AI_IMAGES)
    : [];

  const { systemInstruction, userPrompt } = buildAiAssistPrompts({
    prompt,
    currentTex,
    mode,
    task,
    imageCount: validImages.length,
  });

  const parts = [
    ...validImages.map(img => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.data,
      },
    })),
    { text: userPrompt },
  ];

  const { rawText, parsed } = await callDirectGemini({
    endpoint: endpoint || `${GEMINI_REST_BASE}/${GEMINI_AI_MODEL}:generateContent`,
    apiKey,
    systemInstruction,
    parts,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        output: { type: 'STRING', description: 'Έτοιμος κώδικας LaTeX ή κείμενο phpBB/LaTeX' },
        explanation: { type: 'STRING', description: 'Σύντομη επεξήγηση στα Ελληνικά' },
      },
      required: ['output', 'explanation'],
    },
    signal,
    fetchImpl,
  });

  const output = (parsed && typeof parsed.output === 'string' ? parsed.output : rawText).trim();
  const explanation = (parsed && typeof parsed.explanation === 'string' ? parsed.explanation : '').trim();
  if (!output && !explanation) {
    throw new Error('Το μοντέλο AI επέστρεψε κενή απάντηση.');
  }
  return { ok: true, output, latex: output, explanation, mode, task };
}

export async function requestGeminiOcrDirect({ endpoint, apiKey, imageBase64, mimeType, mode, hint, signal, fetchImpl }) {
  const { systemInstruction, userPrompt } = buildOcrPrompts({ mode, hint });
  const { rawText, parsed } = await callDirectGemini({
    endpoint: endpoint || `${GEMINI_REST_BASE}/${GEMINI_AI_MODEL}:generateContent`,
    apiKey,
    systemInstruction,
    parts: [
      {
        inlineData: {
          mimeType,
          data: imageBase64,
        },
      },
      { text: userPrompt },
    ],
    responseSchema: {
      type: 'OBJECT',
      properties: {
        output: { type: 'STRING', description: 'Αναγνωρισμένος κώδικας LaTeX ή κείμενο με $...$' },
        notes: { type: 'STRING', description: 'Σύντομη σημείωση στα Ελληνικά' },
      },
      required: ['output', 'notes'],
    },
    signal,
    fetchImpl,
  });

  const output = (parsed && typeof parsed.output === 'string' ? parsed.output : rawText).trim();
  const notes = (parsed && typeof parsed.notes === 'string' ? parsed.notes : '').trim();
  if (!output) {
    throw new Error('Δεν αναγνωρίστηκε μαθηματικό περιεχόμενο στην εικόνα.');
  }
  return { ok: true, output, latex: output, notes, mode };
}

function getTargetTextarea(mode) {
  return $(mode === 'notepad' ? '#notepad-input' : '#latex-input');
}

function getModeLabel(mode) {
  return mode === 'notepad' ? 'Σημειωματάριο phpBB' : 'Editor LaTeX';
}

function renderSafeMathPreview(container, text, mode) {
  if (!container) return;
  container.textContent = '';
  const src = String(text || '').trim();
  if (!src) return;

  if (mode === 'editor') {
    const clean = src
      .replace(/^\\\[|\\\]$/g, '')
      .replace(/^\$\$|\$\$$/g, '')
      .replace(/^\$|\$$/g, '')
      .trim();
    if (typeof window !== 'undefined' && window.katex?.render) {
      try {
        window.katex.render(clean, container, {
          displayMode: true,
          throwOnError: false,
          strict: false,
        });
        return;
      } catch { }
    }
    if (typeof window !== 'undefined' && window.MathJax?.tex2svg) {
      try {
        const node = window.MathJax.tex2svg(clean, { display: true });
        if (node) {
          container.appendChild(node);
          return;
        }
      } catch { }
    }
  }

  // Safe text / inline-$ preview rendering using DOM text nodes + KaTeX spans (no raw HTML injection)
  const parts = src.split(/(\$\$[\s\S]+?\$\$|\$[^\n$]+?\$|\\\[[\s\S]+?\\\])/g);
  for (const part of parts) {
    if (!part) continue;
    let tex = null;
    let displayMode = false;
    if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
      tex = part.slice(2, -2).trim();
      displayMode = true;
    } else if (part.startsWith('\\[') && part.endsWith('\\]') && part.length > 4) {
      tex = part.slice(2, -2).trim();
      displayMode = true;
    } else if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      tex = part.slice(1, -1).trim();
      displayMode = false;
    }

    if (tex !== null && typeof window !== 'undefined' && window.katex?.render) {
      const span = document.createElement(displayMode ? 'div' : 'span');
      try {
        window.katex.render(tex, span, { displayMode, throwOnError: false, strict: false });
        container.appendChild(span);
        continue;
      } catch { }
    }
    container.appendChild(document.createTextNode(part));
  }
}

function applyOutputToEditor(mode, text, replaceAll) {
  const ta = getTargetTextarea(mode);
  const val = String(text || '');
  if (!ta || !val.trim()) return;

  try { ta.focus({ preventScroll: true }); } catch { try { ta.focus(); } catch { } }

  if (replaceAll) {
    replaceRangePreservingUndo(ta, 0, ta.value.length, val, val.length, val.length);
  } else {
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? start;
    const caret = start + val.length;
    replaceRangePreservingUndo(ta, start, end, val, caret, caret);
  }

  if (mode === 'notepad') {
    window.__renderHybridPreview?.(true, Boolean(state.previewFollowEnabled));
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.();
    set(KEYS.notepadText, ta.value);
  } else {
    window.__draftUserEdited = true;
    window.__renderPreview?.(Boolean(state.previewFollowEnabled));
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, ta.value);
  }
}

function syncResultActionButtons(prefix) {
  const outEl = $(`#${prefix}-result-output`);
  const hasOutput = Boolean((outEl?.value || '').trim());
  for (const action of ['copy', 'insert', 'replace']) {
    const btn = $(`#${action}-${prefix}-result`);
    if (btn) btn.disabled = !hasOutput;
  }
}

function setBoxError(boxEl, msg) {
  if (!boxEl) return;
  boxEl.textContent = msg || '';
  boxEl.hidden = !msg;
}

function setActiveTaskButtons(task) {
  activeAiTask = task;
  document.querySelectorAll('#ai-task-group [data-ai-task]').forEach(btn => {
    const active = btn.getAttribute('data-ai-task') === task;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function openAiModal(mode) {
  if (!state.aiFeatureEnabled) return;
  const modal = $('#ai-modal');
  if (!modal) return;
  activeAiMode = mode === 'notepad' ? 'notepad' : 'editor';

  const badge = $('#ai-mode-badge');
  if (badge) badge.textContent = getModeLabel(activeAiMode);

  const ta = getTargetTextarea(activeAiMode);
  const hasCurrent = Boolean(ta?.value?.trim());
  const includeCb = $('#ai-include-current');
  if (includeCb) {
    includeCb.checked = hasCurrent;
    includeCb.disabled = !hasCurrent;
  }

  setBoxError($('#ai-error-box'), '');
  syncResultActionButtons('ai');
  modal.classList.add('active');
  setTimeout(() => {
    try { $('#ai-prompt-input')?.focus({ preventScroll: true }); } catch { }
  }, 30);
}

function closeAiModal() {
  if (activeAiAbort) {
    try { activeAiAbort.abort(); } catch { }
    activeAiAbort = null;
  }
  $('#ai-modal')?.classList.remove('active');
}

function openOcrModal(mode) {
  if (!state.ocrFeatureEnabled) return;
  const modal = $('#ocr-modal');
  if (!modal) return;
  activeOcrMode = mode === 'notepad' ? 'notepad' : 'editor';

  const badge = $('#ocr-mode-badge');
  if (badge) badge.textContent = getModeLabel(activeOcrMode);

  setBoxError($('#ocr-error-box'), '');
  syncResultActionButtons('ocr');
  modal.classList.add('active');
}

function closeOcrModal() {
  if (activeOcrAbort) {
    try { activeOcrAbort.abort(); } catch { }
    activeOcrAbort = null;
  }
  $('#ocr-modal')?.classList.remove('active');
}

function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Αποτυχία ανάγνωσης εικόνας.'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Αδυναμία αποκωδικοποίησης της εικόνας.'));
    img.src = src;
  });
}

async function prepareImagePayload(file, defaultLabel = 'Εικόνα') {
  if (!file) throw new Error('Δεν επιλέχθηκε εικόνα.');
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Παρακαλώ επιλέξτε έγκυρο αρχείο εικόνας (PNG, JPEG, WebP, GIF).');
  }
  const rawDataUrl = await readBlobAsDataUrl(file);
  const rawMime = (file.type || '').toLowerCase();

  let finalDataUrl = rawDataUrl;
  let finalMime = rawMime;

  const needsConversion = !DIRECT_OCR_MIMES.has(rawMime) || file.size > 3.5 * 1024 * 1024;
  if (typeof document !== 'undefined' && (needsConversion || rawMime !== 'image/gif')) {
    try {
      const img = await loadImageElement(rawDataUrl);
      const scale = Math.min(1, MAX_OCR_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      if (needsConversion || scale < 1) {
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          finalMime = rawMime === 'image/png' ? 'image/png' : 'image/jpeg';
          finalDataUrl = canvas.toDataURL(finalMime, 0.9);
        }
      }
    } catch {
      if (!DIRECT_OCR_MIMES.has(rawMime)) {
        throw new Error('Μη υποστηριζόμενη μορφή εικόνας. Δοκιμάστε PNG, JPEG ή WebP.');
      }
    }
  }

  const commaIdx = finalDataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? finalDataUrl.slice(commaIdx + 1) : finalDataUrl;
  const headerMimeMatch = finalDataUrl.match(/^data:([^;]+);base64,/i);
  if (headerMimeMatch) finalMime = headerMimeMatch[1].toLowerCase();

  return {
    dataUrl: finalDataUrl,
    base64,
    mimeType: DIRECT_OCR_MIMES.has(finalMime) ? finalMime : 'image/png',
    name: file.name || defaultLabel,
  };
}

function renderAiAttachments() {
  const listEl = $('#ai-attachments-list');
  const clearBtn = $('#ai-clear-imgs-btn');
  if (clearBtn) clearBtn.hidden = aiAttachedImages.length === 0;
  if (!listEl) return;
  listEl.textContent = '';
  listEl.hidden = aiAttachedImages.length === 0;

  aiAttachedImages.forEach((img, idx) => {
    const card = document.createElement('div');
    card.className = 'mg-ai-thumb-card';
    card.title = img.name || `Εικόνα ${idx + 1}`;

    const thumb = document.createElement('img');
    thumb.className = 'mg-ai-thumb-img';
    thumb.src = img.dataUrl;
    thumb.alt = img.name || `Συνημμένη εικόνα ${idx + 1}`;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'mg-ai-thumb-remove';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', `Αφαίρεση εικόνας ${idx + 1}`);
    removeBtn.title = 'Αφαίρεση εικόνας';
    removeBtn.addEventListener('click', e => {
      e.stopPropagation();
      aiAttachedImages.splice(idx, 1);
      renderAiAttachments();
    });

    card.appendChild(thumb);
    card.appendChild(removeBtn);
    listEl.appendChild(card);
  });
}

async function addAiImageFiles(files) {
  const errBox = $('#ai-error-box');
  setBoxError(errBox, '');
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) return;

  for (const file of list) {
    if (aiAttachedImages.length >= MAX_AI_IMAGES) {
      setBoxError(errBox, `Επιτρέπονται έως ${MAX_AI_IMAGES} εικόνες στον Βοηθό AI.`);
      break;
    }
    try {
      const payload = await prepareImagePayload(file, `Εικόνα AI ${aiAttachedImages.length + 1}`);
      aiAttachedImages.push(payload);
    } catch (err) {
      setBoxError(errBox, err?.message || 'Αποτυχία φόρτωσης εικόνας.');
    }
  }
  renderAiAttachments();
}

function clearAiImages() {
  aiAttachedImages = [];
  const fileInput = $('#ai-file-input');
  const camInput = $('#ai-camera-input');
  if (fileInput) fileInput.value = '';
  if (camInput) camInput.value = '';
  renderAiAttachments();
}

function setOcrImageState(payload) {
  currentOcrImage = payload;
  const img = $('#ocr-preview-img');
  const emptyBox = $('#ocr-dropzone-empty');
  const clearBtn = $('#ocr-clear-img-btn');
  const runBtn = $('#ocr-run-btn');
  if (payload) {
    if (img) {
      img.src = payload.dataUrl;
      img.hidden = false;
    }
    if (emptyBox) emptyBox.hidden = true;
    if (clearBtn) clearBtn.hidden = false;
    if (runBtn) runBtn.disabled = false;
  } else {
    if (img) {
      img.removeAttribute('src');
      img.hidden = true;
    }
    if (emptyBox) emptyBox.hidden = false;
    if (clearBtn) clearBtn.hidden = true;
    if (runBtn) runBtn.disabled = true;
  }
}

async function runAiAssist() {
  const exec = resolveAiExecutionMode('/api/ai/assist');
  const errBox = $('#ai-error-box');

  const prompt = ($('#ai-prompt-input')?.value || '').trim();
  const includeCurrent = Boolean($('#ai-include-current')?.checked);
  const currentTex = includeCurrent ? (getTargetTextarea(activeAiMode)?.value || '').trim() : '';

  if (!prompt && !currentTex && aiAttachedImages.length === 0) {
    setBoxError(errBox, 'Γράψτε ένα αίτημα, επισυνάψτε εικόνα ή ενεργοποιήστε τη συμπερίληψη του τρέχοντος κειμένου.');
    return;
  }

  const runBtn = $('#ai-run-btn');
  const origLabel = runBtn?.textContent || 'Εκτέλεση AI';
  if (activeAiAbort) activeAiAbort.abort();
  activeAiAbort = new AbortController();

  setBoxError(errBox, '');
  if (runBtn) {
    runBtn.disabled = true;
    runBtn.textContent = 'Επεξεργασία AI…';
  }

  try {
    let data;
    if (exec.transport === 'server') {
      const payloadBody = {
        prompt,
        currentTex,
        mode: activeAiMode,
        task: activeAiTask,
      };
      if (aiAttachedImages.length > 0) {
        payloadBody.images = aiAttachedImages.map(img => ({
          imageBase64: img.base64,
          mimeType: img.mimeType,
        }));
      }
      const res = await fetch(exec.endpoint, {
        method: 'POST',
        headers: getAiRequestHeaders(),
        body: JSON.stringify(payloadBody),
        signal: activeAiAbort.signal,
      });
      data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Σφάλμα εξυπηρετητή (${res.status}).`);
      }
    } else {
      data = await requestGeminiAssistDirect({
        endpoint: exec.endpoint,
        apiKey: getByokApiKey(),
        prompt,
        currentTex,
        mode: activeAiMode,
        task: activeAiTask,
        images: aiAttachedImages,
        signal: activeAiAbort.signal,
      });
    }

    const outEl = $('#ai-result-output');
    const expEl = $('#ai-result-explanation');
    const pvEl = $('#ai-result-preview');
    const wrapEl = $('#ai-result-wrap');
    const outputText = String(data?.output || data?.latex || '').trim();
    const explanation = String(data?.explanation || '').trim();

    if (outEl) outEl.value = outputText;
    if (expEl) {
      expEl.textContent = explanation;
      expEl.hidden = !explanation;
    }
    if (pvEl) renderSafeMathPreview(pvEl, outputText, activeAiMode);
    if (wrapEl) wrapEl.hidden = false;
    syncResultActionButtons('ai');
  } catch (err) {
    if (err?.name === 'AbortError') return;
    setBoxError(errBox, err?.message || 'Αποτυχία επικοινωνίας με το AI.');
  } finally {
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.textContent = origLabel;
    }
    activeAiAbort = null;
  }
}

async function runOcrScan() {
  const exec = resolveAiExecutionMode('/api/ai/ocr');
  const errBox = $('#ocr-error-box');
  if (!currentOcrImage?.base64) {
    setBoxError(errBox, 'Επιλέξτε ή επικολλήστε πρώτα μια εικόνα.');
    return;
  }

  const runBtn = $('#ocr-run-btn');
  const origLabel = runBtn?.textContent || 'Αναγνώριση OCR';
  if (activeOcrAbort) activeOcrAbort.abort();
  activeOcrAbort = new AbortController();

  setBoxError(errBox, '');
  if (runBtn) {
    runBtn.disabled = true;
    runBtn.textContent = 'Ανάγνωση OCR…';
  }

  try {
    const hint = ($('#ocr-hint-input')?.value || '').trim();
    let data;
    if (exec.transport === 'server') {
      const res = await fetch(exec.endpoint, {
        method: 'POST',
        headers: getAiRequestHeaders(),
        body: JSON.stringify({
          imageBase64: currentOcrImage.base64,
          mimeType: currentOcrImage.mimeType,
          mode: activeOcrMode,
          hint,
        }),
        signal: activeOcrAbort.signal,
      });
      data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Σφάλμα εξυπηρετητή (${res.status}).`);
      }
    } else {
      data = await requestGeminiOcrDirect({
        endpoint: exec.endpoint,
        apiKey: getByokApiKey(),
        imageBase64: currentOcrImage.base64,
        mimeType: currentOcrImage.mimeType,
        mode: activeOcrMode,
        hint,
        signal: activeOcrAbort.signal,
      });
    }

    const outEl = $('#ocr-result-output');
    const notesEl = $('#ocr-result-notes');
    const pvEl = $('#ocr-result-preview');
    const wrapEl = $('#ocr-result-wrap');
    const outputText = String(data?.output || data?.latex || '').trim();
    const notes = String(data?.notes || '').trim();

    if (outEl) outEl.value = outputText;
    if (notesEl) {
      notesEl.textContent = notes;
      notesEl.hidden = !notes;
    }
    if (pvEl) renderSafeMathPreview(pvEl, outputText, activeOcrMode);
    if (wrapEl) wrapEl.hidden = false;
    syncResultActionButtons('ocr');
  } catch (err) {
    if (err?.name === 'AbortError') return;
    setBoxError(errBox, err?.message || 'Αποτυχία σάρωσης OCR.');
  } finally {
    if (runBtn) {
      runBtn.disabled = !currentOcrImage;
      runBtn.textContent = origLabel;
    }
    activeOcrAbort = null;
  }
}

export function init(ac) {
  const sig = ac.signal;

  on($('#editor-ai-btn'), 'click', () => openAiModal('editor'), false, sig);
  on($('#notepad-ai-btn'), 'click', () => openAiModal('notepad'), false, sig);
  on($('#editor-ocr-btn'), 'click', () => openOcrModal('editor'), false, sig);
  on($('#notepad-ocr-btn'), 'click', () => openOcrModal('notepad'), false, sig);

  // AI modal bindings
  on($('#close-ai-modal'), 'click', closeAiModal, false, sig);
  on($('#cancel-ai-modal'), 'click', closeAiModal, false, sig);
  on($('#ai-modal'), 'click', e => {
    if (e.target === $('#ai-modal')) closeAiModal();
  }, false, sig);

  document.querySelectorAll('#ai-task-group [data-ai-task]').forEach(btn => {
    on(btn, 'click', () => {
      setActiveTaskButtons(btn.getAttribute('data-ai-task') || 'convert');
    }, false, sig);
  });

  const aiFileInput = $('#ai-file-input');
  const aiCameraInput = $('#ai-camera-input');
  on($('#ai-pick-img-btn'), 'click', e => {
    e.stopPropagation();
    aiFileInput?.click();
  }, false, sig);
  on($('#ai-camera-img-btn'), 'click', e => {
    e.stopPropagation();
    aiCameraInput?.click();
  }, false, sig);
  on($('#ai-clear-imgs-btn'), 'click', e => {
    e.stopPropagation();
    clearAiImages();
  }, false, sig);

  on(aiFileInput, 'change', () => {
    if (aiFileInput?.files?.length) addAiImageFiles(aiFileInput.files);
    if (aiFileInput) aiFileInput.value = '';
  }, false, sig);
  on(aiCameraInput, 'change', () => {
    if (aiCameraInput?.files?.length) addAiImageFiles(aiCameraInput.files);
    if (aiCameraInput) aiCameraInput.value = '';
  }, false, sig);

  const aiDropzone = $('#ai-image-dropzone');
  if (aiDropzone) {
    on(aiDropzone, 'click', e => {
      if (e.target.closest('button')) return;
      aiFileInput?.click();
    }, false, sig);
    on(aiDropzone, 'keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        aiFileInput?.click();
      }
    }, false, sig);
    on(aiDropzone, 'dragover', e => {
      e.preventDefault();
      aiDropzone.classList.add('is-dragover');
    }, false, sig);
    on(aiDropzone, 'dragleave', () => {
      aiDropzone.classList.remove('is-dragover');
    }, false, sig);
    on(aiDropzone, 'drop', e => {
      e.preventDefault();
      aiDropzone.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) addAiImageFiles(e.dataTransfer.files);
    }, false, sig);
  }

  const aiPromptEl = $('#ai-prompt-input');
  if (aiPromptEl) {
    on(aiPromptEl, 'dragover', e => {
      if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        aiPromptEl.classList.add('is-dragover');
      }
    }, false, sig);
    on(aiPromptEl, 'dragleave', () => {
      aiPromptEl.classList.remove('is-dragover');
    }, false, sig);
    on(aiPromptEl, 'drop', e => {
      if (e.dataTransfer?.files?.length) {
        e.preventDefault();
        aiPromptEl.classList.remove('is-dragover');
        addAiImageFiles(e.dataTransfer.files);
      }
    }, false, sig);
  }

  on($('#ai-run-btn'), 'click', runAiAssist, false, sig);
  on($('#ai-prompt-input'), 'keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runAiAssist();
    }
  }, false, sig);

  on($('#ai-result-output'), 'input', e => {
    renderSafeMathPreview($('#ai-result-preview'), e.target.value, activeAiMode);
    syncResultActionButtons('ai');
  }, false, sig);

  on($('#copy-ai-result'), 'click', function () {
    const val = ($('#ai-result-output')?.value || '').trim();
    if (val) copyText(val, this);
  }, false, sig);

  on($('#insert-ai-result'), 'click', () => {
    const val = ($('#ai-result-output')?.value || '').trim();
    if (!val) return;
    applyOutputToEditor(activeAiMode, val, false);
    closeAiModal();
  }, false, sig);

  on($('#replace-ai-result'), 'click', () => {
    const val = ($('#ai-result-output')?.value || '').trim();
    if (!val) return;
    applyOutputToEditor(activeAiMode, val, true);
    closeAiModal();
  }, false, sig);

  // OCR modal bindings
  on($('#close-ocr-modal'), 'click', closeOcrModal, false, sig);
  on($('#cancel-ocr-modal'), 'click', closeOcrModal, false, sig);
  on($('#ocr-modal'), 'click', e => {
    if (e.target === $('#ocr-modal')) closeOcrModal();
  }, false, sig);

  const handlePickedFile = async file => {
    const errBox = $('#ocr-error-box');
    setBoxError(errBox, '');
    try {
      const payload = await prepareImagePayload(file, 'Εικόνα OCR');
      setOcrImageState(payload);
    } catch (err) {
      setBoxError(errBox, err?.message || 'Αποτυχία φόρτωσης εικόνας.');
    }
  };

  const fileInput = $('#ocr-file-input');
  const cameraInput = $('#ocr-camera-input');
  on($('#ocr-pick-file-btn'), 'click', () => fileInput?.click(), false, sig);
  on($('#ocr-camera-btn'), 'click', () => cameraInput?.click(), false, sig);
  on($('#ocr-clear-img-btn'), 'click', e => {
    e.stopPropagation();
    setOcrImageState(null);
    if (fileInput) fileInput.value = '';
    if (cameraInput) cameraInput.value = '';
  }, false, sig);

  on(fileInput, 'change', () => {
    const f = fileInput?.files?.[0];
    if (f) handlePickedFile(f);
    if (fileInput) fileInput.value = '';
  }, false, sig);
  on(cameraInput, 'change', () => {
    const f = cameraInput?.files?.[0];
    if (f) handlePickedFile(f);
    if (cameraInput) cameraInput.value = '';
  }, false, sig);

  const dropzone = $('#ocr-dropzone');
  if (dropzone) {
    on(dropzone, 'click', e => {
      if (e.target.closest('button')) return;
      fileInput?.click();
    }, false, sig);
    on(dropzone, 'dragover', e => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    }, false, sig);
    on(dropzone, 'dragleave', () => {
      dropzone.classList.remove('is-dragover');
    }, false, sig);
    on(dropzone, 'drop', e => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      const f = e.dataTransfer?.files?.[0];
      if (f) handlePickedFile(f);
    }, false, sig);
  }

  on(document, 'paste', e => {
    const isAiActive = $('#ai-modal')?.classList.contains('active');
    const isOcrActive = $('#ocr-modal')?.classList.contains('active');
    if (!isAiActive && !isOcrActive) return;

    const items = Array.from(e.clipboardData?.items || []);
    const imgFiles = items
      .filter(it => it.type && it.type.startsWith('image/'))
      .map(it => it.getAsFile())
      .filter(Boolean);
    if (!imgFiles.length) return;

    e.preventDefault();
    if (isAiActive) {
      addAiImageFiles(imgFiles);
    } else if (isOcrActive) {
      handlePickedFile(imgFiles[0]);
    }
  }, false, sig);

  on($('#ocr-run-btn'), 'click', runOcrScan, false, sig);
  on($('#ocr-result-output'), 'input', e => {
    renderSafeMathPreview($('#ocr-result-preview'), e.target.value, activeOcrMode);
    syncResultActionButtons('ocr');
  }, false, sig);

  syncResultActionButtons('ai');
  syncResultActionButtons('ocr');

  on($('#copy-ocr-result'), 'click', function () {
    const val = ($('#ocr-result-output')?.value || '').trim();
    if (val) copyText(val, this);
  }, false, sig);

  on($('#insert-ocr-result'), 'click', () => {
    const val = ($('#ocr-result-output')?.value || '').trim();
    if (!val) return;
    applyOutputToEditor(activeOcrMode, val, false);
    closeOcrModal();
  }, false, sig);

  on($('#replace-ocr-result'), 'click', () => {
    const val = ($('#ocr-result-output')?.value || '').trim();
    if (!val) return;
    applyOutputToEditor(activeOcrMode, val, true);
    closeOcrModal();
  }, false, sig);

  const byokInput = $('#byok-api-key-input');
  const byokStatus = $('#byok-status-text');
  const syncByokUi = nextVal => {
    const clean = String(nextVal || '').trim();
    cachedExtensionByokKey = clean;
    if (byokInput && byokInput.value !== clean) byokInput.value = clean;
  };
  syncByokUi(getByokApiKey());
  get([BYOK_STORAGE_KEY]).then(res => {
    const extVal = typeof res?.[BYOK_STORAGE_KEY] === 'string' ? res[BYOK_STORAGE_KEY].trim() : '';
    if (extVal) {
      syncByokUi(extVal);
      try { localStorage.setItem(BYOK_STORAGE_KEY, extVal); } catch { }
    }
  }).catch(() => { });
  const unsubByok = onChanged(changes => {
    if (changes && Object.prototype.hasOwnProperty.call(changes, BYOK_STORAGE_KEY)) {
      const next = changes[BYOK_STORAGE_KEY]?.newValue || '';
      syncByokUi(next);
      try {
        if (next) localStorage.setItem(BYOK_STORAGE_KEY, String(next));
        else localStorage.removeItem(BYOK_STORAGE_KEY);
      } catch { }
    }
  });
  sig.addEventListener('abort', unsubByok, { once: true });

  on($('#byok-save-btn'), 'click', () => {
    const val = (byokInput?.value || '').trim();
    try {
      if (val) {
        set(BYOK_STORAGE_KEY, val);
        cachedExtensionByokKey = val;
        if (byokStatus) byokStatus.textContent = 'Το κλειδί αποθηκεύτηκε τοπικά.';
      } else {
        remove(BYOK_STORAGE_KEY);
        cachedExtensionByokKey = '';
        if (byokStatus) byokStatus.textContent = 'Το κλειδί διαγράφηκε.';
      }
      setTimeout(() => {
        if (byokStatus) byokStatus.textContent = '';
      }, 3000);
    } catch {
      if (byokStatus) byokStatus.textContent = 'Σφάλμα αποθήκευσης.';
    }
  }, false, sig);

  if (typeof window !== 'undefined') {
    window.__openAiModal = openAiModal;
    window.__openOcrModal = openOcrModal;
    window.__feedbackAiOcr = feedback;
    sig.addEventListener('abort', () => {
      closeAiModal();
      closeOcrModal();
      delete window.__openAiModal;
      delete window.__openOcrModal;
    }, { once: true });
  }
}
