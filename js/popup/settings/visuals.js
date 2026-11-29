import { KEYS, LIMITS, DEFAULTS, FONT_PRESETS, WINDOW_PRESETS } from '../../core/constants.js';
import { $, clamp } from '../../core/dom.js';
import { mirrorSet } from '../../core/storage.js';
import { state, SCALE_PROP, SCALE_KEY, persist, saveDesktopSwapUiState } from './state.js';

export function applyTheme(theme, shouldPersist = true) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  window.__refreshNotepadCaret?.();
  if (shouldPersist) persist(KEYS.theme, t);
  else mirrorSet(KEYS.theme, t);
}

export function snapTransparency(raw) {
  const v = clamp(Math.round(Number(raw) || 0), 0, 100);
  return v >= 88 && v <= 96 ? 90 : v;
}

function syncDesktopBackdrop(flushForBlurOff = false) {
  const blur = document.documentElement.getAttribute('data-blur') !== 'false';
  const transparent = document.documentElement.getAttribute('data-transparent') === 'true';
  if (flushForBlurOff && !blur && window.mathglassDesktop?.isDesktop) saveDesktopSwapUiState();
  try { window.mathglassDesktop?.setBlur?.({ blur, transparent }); } catch { }
}

export function applyTransparency(lvl, shouldPersist = true) {
  const level = clamp(Math.round(Number(lvl) || 0), 0, 100);
  document.documentElement.setAttribute('data-transparent', level > 0 ? 'true' : 'false');
  document.documentElement.setAttribute('data-full-transparent', level >= 100 ? 'true' : 'false');
  document.documentElement.style.setProperty('--panel-alpha', level > 0 ? 1 - level / 100 : 1);
  const trT = $('#transparency-toggle'), trS = $('#transparency-slider'), trV = $('#transparency-val');
  if (trT) { trT.classList.toggle('active', level > 0); trT.title = (level > 0 ? 'Αδιαφάνεια' : 'Διαφάνεια') + ' (Alt+O)'; }
  if (trS) {
    if (Number(trS.value) !== level) trS.value = String(level);
    trS.title = `Βαθμός Διαφάνειας: ${level}%${level === 90 ? ' (Μαγνήτης 90%)' : ' (μαγνήτης στο 90%)'}`;
  }
  if (trV) { trV.textContent = `${level}%`; trV.classList.toggle('at-magnet', level === 90); }
  syncDesktopBackdrop(false);
  if (shouldPersist) persist(KEYS.transparency, level);
  else mirrorSet(KEYS.transparency, level);
}

export function applyBlur(enabled, shouldPersist = true) {
  const b = enabled !== false;
  document.documentElement.setAttribute('data-blur', b ? 'true' : 'false');
  const btn = $('#blur-toggle');
  if (btn) { btn.classList.toggle('active', b); btn.title = (b ? 'Θόλωμα (Τζαμαρία): ΕΝΕΡΓΟ' : 'Θόλωμα (Τζαμαρία): ΑΝΕΝΕΡΓΟ') + ' (Alt+B)'; }
  if (shouldPersist) persist(KEYS.blurEnabled, b);
  else mirrorSet(KEYS.blurEnabled, b);
  syncDesktopBackdrop(Boolean(shouldPersist && !b));
}

export function applyToolbarHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('#toolbars-container')?.classList.toggle('hidden', h);
  const btn = $('#toolbar-toggle');
  if (btn) { btn.classList.toggle('active', h); btn.title = (h ? 'Εμφάνιση εργαλειοθήκης' : 'Απόκρυψη εργαλειοθήκης') + ' (Alt+K)'; }
  if (shouldPersist) persist(KEYS.toolbarHidden, h);
  else mirrorSet(KEYS.toolbarHidden, h);
}

export function applyNotepadToolbarHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('#phpbb-toolbar')?.classList.toggle('hidden', h);
  if (h) {
    $('#phpbb-headings-menu')?.classList.remove('active');
    $('#phpbb-size-menu')?.classList.remove('active');
    $('#phpbb-color-menu')?.classList.remove('active');
  }
  const btn = $('#notepad-toolbar-toggle-btn');
  if (btn) { btn.classList.toggle('active', !h); btn.setAttribute('aria-pressed', String(!h)); btn.title = (h ? 'Εμφάνιση' : 'Απόκρυψη') + ' εργαλειοθήκης σημειωματάριου phpBB (Alt+G)'; }
  requestAnimationFrame(() => window.__refreshNotepadCaret?.());
  if (shouldPersist) persist(KEYS.notepadToolbarHidden, h);
  else mirrorSet(KEYS.notepadToolbarHidden, h);
}

export function applyPreviewHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  for (const sel of ['.preview-outer', '#resizer-middle', '#notepad-preview-outer', '#notepad-resizer']) $(sel)?.classList.toggle('hidden', h);
  const btn = $('#preview-toggle');
  if (btn) { btn.classList.toggle('active', h); btn.title = (h ? 'Εμφάνιση ζωντανής προεπισκόπησης' : 'Απόκρυψη ζωντανής προεπισκόπησης') + ' (Alt+P)'; }
  if (!h) requestAnimationFrame(() => { window.__renderPreview?.(false); window.__renderHybridPreview?.(true, false); });
  if (shouldPersist) persist(KEYS.previewHidden, h);
  else mirrorSet(KEYS.previewHidden, h);
}

export function applyActionsHidden(hidden, shouldPersist = true) {
  const h = Boolean(hidden);
  $('footer')?.classList.toggle('hidden', h);
  $('.notepad-footer')?.classList.toggle('hidden', h);
  const btn = $('#actions-toggle');
  if (btn) {
    btn.classList.toggle('active', h);
    btn.setAttribute('aria-pressed', String(h));
    btn.title = (h ? 'Εμφάνιση μπάρας ενεργειών' : 'Απόκρυψη μπάρας ενεργειών') + ' (Alt+Shift+A)';
  }
  window.__reportNaturalSize?.(60);
  if (shouldPersist) persist(KEYS.actionsHidden, h);
  else mirrorSet(KEYS.actionsHidden, h);
}

// Legacy no-op: WYSIWYG LEDs were removed in v3.5.0.
export function syncNavIndicators() {}
if (typeof window !== 'undefined') window.__syncNavIndicators = syncNavIndicators;

// Hard-disabled in MathGlass v3.5.0: WYSIWYG preview editing is permanently turned off.
export function applyPreviewEdit(_enabled, shouldPersist = true) {
  state.previewEditEnabled = false;
  state.intuitiveNavEnabled = false;
  state.previewNavActive = false;
  window.__setNotepadPreviewNav?.(false);
  if (shouldPersist) persist(KEYS.previewEdit, false);
  else mirrorSet(KEYS.previewEdit, false);
}
export const applyIntuitiveNav = applyPreviewEdit;

export function applyPreviewClickCursorLock() {
  state.previewClickCursorLock = false;
  document.documentElement.setAttribute('data-cursor-lock', 'false');
}

export function applyNotepadLayout(layout, shouldPersist = true) {
  const lay = ['left', 'right', 'top', 'bottom'].includes(layout) ? layout : DEFAULTS.previewLayout;
  state.previewLayout = lay;
  state.notepadLayout = (lay === 'left' || lay === 'right') ? lay : 'bottom';
  if (window.__applyPreviewLayout) {
    window.__applyPreviewLayout(lay, shouldPersist);
  } else {
    document.documentElement.setAttribute('data-preview-layout', lay);
    if (shouldPersist) persist(KEYS.previewLayout, lay);
    else mirrorSet(KEYS.previewLayout, lay);
  }
}

export function applySansFont(preset, shouldPersist = true) {
  const key = Object.prototype.hasOwnProperty.call(FONT_PRESETS.sans, preset) ? preset : 'default';
  state.sansFont = key;
  document.documentElement.style.setProperty('--sans', FONT_PRESETS.sans[key]);
  const sel = $('#sans-font-select');
  if (sel && sel.value !== key) sel.value = key;
  window.__invalidateNotepadMetricsCache?.();
  requestAnimationFrame(() => { window.__renderPreview?.(false); window.__renderHybridPreview?.(true, false); window.__refreshNotepadCaret?.(false); });
  if (shouldPersist || preset === 'jetbrains') persist(KEYS.sansFont, key);
  else mirrorSet(KEYS.sansFont, key);
}

export function applyMonoFont(preset, shouldPersist = true) {
  const key = Object.prototype.hasOwnProperty.call(FONT_PRESETS.mono, preset) ? preset : 'default';
  state.monoFont = key;
  document.documentElement.style.setProperty('--mono', FONT_PRESETS.mono[key]);
  const sel = $('#mono-font-select');
  if (sel && sel.value !== key) sel.value = key;
  window.__invalidateNotepadMetricsCache?.();
  window.__syncHighlightFont?.('latex-input');
  window.__syncHighlightFont?.('notepad-input');
  requestAnimationFrame(() => window.__refreshNotepadCaret?.(false));
  if (shouldPersist || preset === 'jetbrains') persist(KEYS.monoFont, key);
  else mirrorSet(KEYS.monoFont, key);
}

export function applyWindowPreset(preset, shouldPersist = true, triggerResize = true) {
  const key = Object.prototype.hasOwnProperty.call(WINDOW_PRESETS, preset) ? preset : 'default';
  state.windowPreset = key;
  const sel = $('#window-size-select');
  if (sel && sel.value !== key) sel.value = key;
  const spec = WINDOW_PRESETS[key];
  if (triggerResize && spec) {
    if (window.mathglassDesktop?.setWindowSize) try { window.mathglassDesktop.setWindowSize(spec); } catch { }
    else if (window.parent !== window) try { window.parent.postMessage({ type: 'latex-panel-set-window-size', ...spec }, '*'); } catch { }
  }
  if (shouldPersist) persist(KEYS.windowPreset, key);
  else mirrorSet(KEYS.windowPreset, key);
}

function syncToggleButtonSet(sels, on, settingLabel, tipOn, tipOff) {
  for (const sel of sels) {
    const el = $(sel);
    if (!el) continue;
    el.classList.toggle('active', on);
    el.setAttribute('aria-pressed', String(on));
    if (el.id.endsWith('-toggle') && settingLabel) el.textContent = on ? settingLabel[0] : settingLabel[1];
    else el.title = on ? tipOn : tipOff;
  }
}

export function applyAutoBraces(_enabled, shouldPersist = true) {
  state.autoBracesEnabled = true;
  if (shouldPersist) persist(KEYS.autoBraces, true); else mirrorSet(KEYS.autoBraces, true);
}

export function applyPreviewFollow(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.previewFollowEnabled = on;
  if (on) { state.userScrolled = false; state.notepadUserScrolled = false; }
  syncToggleButtonSet(['#follow-led-btn', '#notepad-follow-led-btn'], on,
    null,
    'Παρακολούθηση Προεπισκόπησης: ΑΚΟΛΟΥΘΗΣΗ (Alt+5)', 'Παρακολούθηση Προεπισκόπησης: ΣΤΑΘΕΡΗ (Alt+5)');
  if (on && shouldPersist) {
    window.__renderPreview?.(true, true);
    window.__renderHybridPreview?.(false, true, true);
  }
  if (shouldPersist) persist(KEYS.previewFollow, on); else mirrorSet(KEYS.previewFollow, on);
}

export function applyPreviewCaret(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.previewCaretEnabled = on;
  syncToggleButtonSet(['#preview-caret-btn', '#notepad-preview-caret-btn', '#preview-caret-toggle'], on,
    ['Κέρσορας Προεπισκόπησης: ΕΜΦΑΝΗΣ', 'Κέρσορας Προεπισκόπησης: ΚΡΥΦΟΣ'],
    'Κέρσορας Προεπισκόπησης: ΕΜΦΑΝΗΣ (Alt+9)', 'Κέρσορας Προεπισκόπησης: ΚΡΥΦΟΣ (Alt+9)');
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  if (shouldPersist) persist(KEYS.previewCaret, on); else mirrorSet(KEYS.previewCaret, on);
}

export function applySlotHints(_enabled, shouldPersist = false) {
  state.slotHintsEnabled = true;
  window.__renderPreview?.(false);
  window.__renderHybridPreview?.(true, false);
  if (shouldPersist) persist(KEYS.slotHints, true);
  else mirrorSet(KEYS.slotHints, true);
}

export function applyUpdaterEnabled(enabled, shouldPersist = true) {
  const on = enabled !== false;
  state.updaterEnabled = on;
  const btn = $('#updater-enabled-toggle');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'Αυτόματες Ενημερώσεις: ΕΝΕΡΓΕΣ' : 'Αυτόματες Ενημερώσεις: ΑΝΕΝΕΡΓΕΣ';
  }
  if (shouldPersist) persist(KEYS.updaterEnabled, on);
  else mirrorSet(KEYS.updaterEnabled, on);
}

export function applyVisuals() {
  try {
    document.documentElement.style.setProperty('--toolbar-scale', state.toolbarScale);
    document.documentElement.style.setProperty('--header-btn-scale', state.headerBtnScale);
    document.documentElement.style.setProperty('--preview-ctrl-scale', state.headerBtnScale);
    if (window.parent !== window) try { window.parent.postMessage({ type: 'latex-panel-header-btn-scale', scale: state.headerBtnScale }, '*'); } catch { }
    if (state.ta) { state.ta.style.fontSize = (16 * state.editorScale) + 'px'; window.__syncHighlightFont?.('latex-input'); }
    const npTa = $('#notepad-input'), npPv = $('#notepad-preview');
    if (npTa) { npTa.style.fontSize = (16 * state.editorScale).toFixed(2) + 'px'; window.__syncHighlightFont?.('notepad-input'); }
    if (npPv) npPv.style.fontSize = (16 * state.previewScale).toFixed(2) + 'px';
    if (state.preview) state.preview.style.fontSize = state.previewScale + 'em';
    for (const [id, auto] of [
      ['toolbar-auto-badge', state.toolbarScaleAuto],
      ['header-btn-auto-badge', state.headerBtnScaleAuto],
      ['text-size-auto-badge', state.editorScaleAuto],
      ['preview-size-auto-badge', state.previewScaleAuto],
    ]) {
      const b = $(`#${id}`);
      if (b) { b.classList.toggle('active', auto); b.setAttribute('aria-pressed', String(auto)); }
    }
    const labels = [
      ['#toolbar-size-label', state.toolbarScale],
      ['#header-btn-size-label', state.headerBtnScale],
      ['#text-size-label', state.editorScale],
      ['#preview-size-label', state.previewScale],
    ];
    for (const [sel, val] of labels) { const el = $(sel); if (el) el.value = Math.round(val * 100); }
    window.__invalidateNotepadMetricsCache?.();
    window.__refreshNotepadCaret?.();
  } catch { }
}

export function setSize(kind, value, isAuto) {
  const normalizedKind = kind === 'notepad' ? 'editor' : (kind === 'notepadPreview' ? 'preview' : kind);
  const L = LIMITS[normalizedKind], prop = SCALE_PROP[normalizedKind];
  if (!L || !prop) return;
  const v = clamp(value, L.min, L.max);
  const unchanged = Math.abs(state[prop] - v) < 1e-4 && state[`${prop}Auto`] === isAuto;
  state[prop] = v;
  state[`${prop}Auto`] = isAuto;
  if (normalizedKind === 'editor') {
    state.notepadScale = v;
    state.notepadScaleAuto = isAuto;
    persist(SCALE_KEY.notepad.auto, isAuto);
    if (!isAuto) persist(SCALE_KEY.notepad.scale, v);
  } else if (normalizedKind === 'preview') {
    state.notepadPreviewScale = v;
    state.notepadPreviewScaleAuto = isAuto;
    persist(SCALE_KEY.notepadPreview.auto, isAuto);
    if (!isAuto) persist(SCALE_KEY.notepadPreview.scale, v);
  }
  if (!unchanged) {
    applyVisuals();
    if (normalizedKind === 'preview') window.__syncPreviewCursor?.();
  }
  persist(SCALE_KEY[normalizedKind].auto, isAuto);
  if (!isAuto) persist(SCALE_KEY[normalizedKind].scale, v);
}
