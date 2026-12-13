import { KEYS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { replaceRangePreservingUndo } from '../../core/latex/index.js';
import { set } from '../../core/storage.js';
import { state } from '../settings/index.js';
import { copyText, feedback } from '../actions/index.js';

const MAX_OCR_DIMENSION = 2048;
const DIRECT_OCR_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

let activeAiMode = 'editor';
let activeOcrMode = 'editor';
let activeAiTask = 'convert';
let currentOcrImage = null; // { dataUrl, base64, mimeType, name }
let activeAiAbort = null;
let activeOcrAbort = null;

function resolveEndpoint(apiPath) {
  if (typeof window !== 'undefined' && typeof window.MATHGLASS_AI_BASE_URL === 'string' && window.MATHGLASS_AI_BASE_URL.trim()) {
    return `${window.MATHGLASS_AI_BASE_URL.replace(/\/+$/, '')}${apiPath}`;
  }
  if (typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:')) {
    return apiPath;
  }
  return '';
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

async function prepareOcrImagePayload(file) {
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
    name: file.name || 'Εικόνα OCR',
  };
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
  const endpoint = resolveEndpoint('/api/ai/assist');
  const errBox = $('#ai-error-box');
  if (!endpoint) {
    setBoxError(errBox, 'Οι κλήσεις AI απαιτούν ενεργό MathGlass Web Server. Δείτε τις οδηγίες από το κουμπί «i» στις Ρυθμίσεις.');
    return;
  }

  const prompt = ($('#ai-prompt-input')?.value || '').trim();
  const includeCurrent = Boolean($('#ai-include-current')?.checked);
  const currentTex = includeCurrent ? (getTargetTextarea(activeAiMode)?.value || '').trim() : '';

  if (!prompt && !currentTex) {
    setBoxError(errBox, 'Γράψτε ένα αίτημα ή ενεργοποιήστε τη συμπερίληψη του τρέχοντος κειμένου.');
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
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        currentTex,
        mode: activeAiMode,
        task: activeAiTask,
      }),
      signal: activeAiAbort.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Σφάλμα εξυπηρετητή (${res.status}).`);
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
  const endpoint = resolveEndpoint('/api/ai/ocr');
  const errBox = $('#ocr-error-box');
  if (!endpoint) {
    setBoxError(errBox, 'Η σάρωση OCR απαιτεί ενεργό MathGlass Web Server. Δείτε τις οδηγίες από το κουμπί «i» στις Ρυθμίσεις.');
    return;
  }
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
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: currentOcrImage.base64,
        mimeType: currentOcrImage.mimeType,
        mode: activeOcrMode,
        hint,
      }),
      signal: activeOcrAbort.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Σφάλμα εξυπηρετητή (${res.status}).`);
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
      const payload = await prepareOcrImagePayload(file);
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
    if (!$('#ocr-modal')?.classList.contains('active')) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find(it => it.type && it.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (file) {
      e.preventDefault();
      handlePickedFile(file);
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
