import { KEYS, DEFAULTS } from '../../core/constants.js';
import { $, on } from '../../core/dom.js';
import { get, set, mirrorGet, mirrorSet } from '../../core/storage.js';

export const PREVIEW_LAYOUTS = ['bottom', 'right', 'top', 'left'];

export function getLayoutTriggerSvg(lay) {
  let pane = '<rect x="3.5" y="13" width="17" height="7.5" fill="currentColor" opacity="0.28" stroke="none"></rect><line x1="3" y1="13" x2="21" y2="13"></line>';
  if (lay === 'left') {
    pane = '<rect x="3.5" y="3.5" width="7.5" height="17" fill="currentColor" opacity="0.28" stroke="none"></rect><line x1="11" y1="3" x2="11" y2="21"></line>';
  } else if (lay === 'right') {
    pane = '<rect x="13" y="3.5" width="7.5" height="17" fill="currentColor" opacity="0.28" stroke="none"></rect><line x1="13" y1="3" x2="13" y2="21"></line>';
  } else if (lay === 'top') {
    pane = '<rect x="3.5" y="3.5" width="17" height="7.5" fill="currentColor" opacity="0.28" stroke="none"></rect><line x1="3" y1="11" x2="21" y2="11"></line>';
  }
  return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pane}<rect x="3" y="3" width="18" height="18" rx="2"></rect></svg>`;
}

export const LAYOUT_OPTIONS = [
  { id: 'bottom', icon: getLayoutTriggerSvg('bottom'), shortLabel: 'Κάτω', label: 'Κάτω (Προεπισκόπηση κάτω)' },
  { id: 'right', icon: getLayoutTriggerSvg('right'), shortLabel: 'Δεξιά', label: 'Δεξιά (Προεπισκόπηση δεξιά)' },
  { id: 'top', icon: getLayoutTriggerSvg('top'), shortLabel: 'Πάνω', label: 'Πάνω (Προεπισκόπηση πάνω)' },
  { id: 'left', icon: getLayoutTriggerSvg('left'), shortLabel: 'Αριστερά', label: 'Αριστερά (Προεπισκόπηση αριστερά)' },
];

let activeLayout = DEFAULTS.previewLayout;

/**
 * Normalizes any candidate layout name (including legacy `notepadLayout` and removed `scroll`) into one of the 4 supported layouts.
 *
 * @param {string | null | undefined} value
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
export function normalizePreviewLayout(value) {
  const clean = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return PREVIEW_LAYOUTS.includes(clean) ? clean : DEFAULTS.previewLayout;
}

/**
 * Resolves the initial layout, migrating legacy `KEYS.notepadLayout` if `KEYS.previewLayout` is not yet stored.
 *
 * @param {Record<string, unknown>} [storedMap] - Optional storage snapshot.
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
export function migrateLegacyLayout(storedMap = {}) {
  const direct = storedMap[KEYS.previewLayout] ?? mirrorGet(KEYS.previewLayout);
  if (typeof direct === 'string' && PREVIEW_LAYOUTS.includes(direct)) {
    return direct;
  }
  const legacy = storedMap[KEYS.notepadLayout] ?? mirrorGet(KEYS.notepadLayout);
  if (legacy === 'right' || legacy === 'bottom') {
    return legacy;
  }
  return DEFAULTS.previewLayout;
}

/**
 * Returns the currently active preview layout.
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
export function getPreviewLayout() {
  return activeLayout;
}

export function closeLayoutPickers() {
  document.querySelectorAll('.layout-picker.open').forEach(p => {
    p.classList.remove('open', 'open-up');
    p.querySelector('.layout-trigger')?.setAttribute('aria-expanded', 'false');
    const menu = p.querySelector('.layout-menu');
    if (menu) menu.style.maxHeight = '';
  });
}

function updateResizerHints(lay) {
  const isHorizSplit = lay === 'top' || lay === 'bottom';
  const titleText = isHorizSplit ? 'Σύρετε για αλλαγή ύψους προεπισκόπησης' : 'Σύρετε για αλλαγή πλάτους προεπισκόπησης';
  for (const sel of ['#resizer-middle', '#notepad-resizer']) {
    const rz = $(sel);
    if (rz) rz.title = titleText;
  }
}

/**
 * Applies a preview layout to both Editor and Notepad headers/containers, updates picker active states,
 * and optionally persists to storage.
 *
 * @param {string} layout - Desired layout id (`left`, `right`, `top`, `bottom`).
 * @param {boolean} [shouldPersist=true]
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
export function applyPreviewLayout(layout, shouldPersist = true) {
  const lay = normalizePreviewLayout(layout);
  const npLay = lay === 'left' || lay === 'right' ? lay : 'bottom';
  activeLayout = lay;
  document.documentElement.setAttribute('data-preview-layout', lay);
  document.documentElement.setAttribute('data-notepad-layout', npLay);
  const npBody = $('.notepad-body');
  if (npBody) {
    npBody.setAttribute('data-preview-layout', lay);
    npBody.setAttribute('data-notepad-layout', npLay);
  }

  const meta = LAYOUT_OPTIONS.find(o => o.id === lay) || LAYOUT_OPTIONS[0];
  const triggerSvg = getLayoutTriggerSvg(lay);
  document.querySelectorAll('.layout-picker').forEach(picker => {
    const trigger = picker.querySelector('.layout-trigger');
    const triggerIcon = picker.querySelector('.layout-trigger-icon');
    if (triggerIcon) triggerIcon.innerHTML = triggerSvg;
    if (trigger) trigger.title = `Διάταξη Προεπισκόπησης: ${meta.shortLabel}`;
    picker.querySelectorAll('.layout-option[data-layout]').forEach(optBtn => {
      const isMatch = optBtn.getAttribute('data-layout') === lay;
      optBtn.classList.toggle('active', isMatch);
      optBtn.setAttribute('aria-checked', String(isMatch));
    });
  });

  updateResizerHints(lay);
  window.__invalidateNotepadMetricsCache?.();
  requestAnimationFrame(() => {
    window.__renderPreview?.(false);
    window.__renderHybridPreview?.(true, false);
    window.__refreshNotepadCaret?.(false);
    window.__refreshLatexCaret?.(false);
  });

  if (shouldPersist) {
    set(KEYS.previewLayout, lay);
  } else {
    mirrorSet(KEYS.previewLayout, lay);
  }
  return lay;
}

function createPickerElement(idAttr) {
  const wrap = document.createElement('div');
  wrap.className = 'layout-picker';
  if (idAttr) wrap.id = idAttr;

  const meta = LAYOUT_OPTIONS.find(o => o.id === activeLayout) || LAYOUT_OPTIONS[0];
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'layout-trigger';
  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', 'Διάταξη Ζωντανής Προεπισκόπησης');
  trigger.title = `Διάταξη Προεπισκόπησης: ${meta.shortLabel}`;

  const iconSpan = document.createElement('span');
  iconSpan.className = 'layout-trigger-icon';
  iconSpan.innerHTML = getLayoutTriggerSvg(activeLayout);
  trigger.append(iconSpan);

  const menu = document.createElement('div');
  menu.className = 'layout-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Διάταξη Ζωντανής Προεπισκόπησης');

  for (const opt of LAYOUT_OPTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'layout-option' + (opt.id === activeLayout ? ' active' : '');
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(opt.id === activeLayout));
    btn.setAttribute('data-layout', opt.id);
    btn.title = opt.label;
    const ico = document.createElement('span');
    ico.className = 'layout-opt-icon';
    ico.innerHTML = opt.icon;
    const lbl = document.createElement('span');
    lbl.className = 'layout-opt-label';
    lbl.textContent = opt.shortLabel;
    btn.append(ico, lbl);
    menu.appendChild(btn);
  }

  wrap.append(trigger, menu);
  return wrap;
}

/**
 * Mounts the unified layout dropdown picker into both live preview headers (Editor + Notepad).
 *
 * @param {AbortSignal} [sig]
 * @returns {void}
 */
export function mountLayoutPickers(sig) {
  const editorControls = $('.preview-controls');
  if (editorControls && !editorControls.querySelector('.layout-picker')) {
    const pickerEl = createPickerElement('layout-picker');
    const editorReaderBtn = $('#editor-reader-btn');
    if (editorReaderBtn && editorControls.contains(editorReaderBtn)) editorReaderBtn.insertAdjacentElement('afterend', pickerEl);
    else editorControls.append(pickerEl);
  }

  const npHeader = $('.notepad-preview-header');
  if (npHeader && !npHeader.querySelector('.layout-picker')) {
    const pickerEl = createPickerElement('notepad-layout-picker');
    const readerBtn = $('#notepad-reader-btn');
    if (readerBtn && npHeader.contains(readerBtn)) readerBtn.insertAdjacentElement('afterend', pickerEl);
    else npHeader.append(pickerEl);
  }

  const updateLayoutPickerPlacement = picker => {
    if (!picker) return;
    const rect = picker.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 156 && spaceAbove > spaceBelow;
    picker.classList.toggle('align-right', rect.left > window.innerWidth - 165);
    picker.classList.toggle('open-up', openUp);
    const menu = picker.querySelector('.layout-menu');
    if (menu) menu.style.maxHeight = `${Math.max(84, Math.floor(openUp ? spaceAbove : spaceBelow))}px`;
  };

  document.querySelectorAll('.layout-picker').forEach(picker => {
    on(picker, 'mousedown', e => e.preventDefault(), false, sig);
    on(picker, 'click', e => {
      const optBtn = e.target.closest('.layout-option[data-layout]');
      if (optBtn) {
        e.stopPropagation();
        applyPreviewLayout(optBtn.getAttribute('data-layout'), true);
        closeLayoutPickers();
        window.__focusActiveEditor?.();
        return;
      }
      const trigger = e.target.closest('.layout-trigger');
      if (!trigger) return;
      e.stopPropagation();
      const willOpen = !picker.classList.contains('open');
      closeLayoutPickers();
      document.querySelectorAll('.export-menu.active, .phpbb-dropdown-menu.active').forEach(m => m.classList.remove('active'));
      if (willOpen) {
        updateLayoutPickerPlacement(picker);
        picker.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
      }
    }, false, sig);
  });

  repositionOpenLayoutPickers = () => {
    document.querySelectorAll('.layout-picker.open').forEach(updateLayoutPickerPlacement);
  };

  on(window, 'resize', repositionOpenLayoutPickers, false, sig);

  on(document, 'click', e => {
    if (!e.target.closest?.('.layout-picker')) closeLayoutPickers();
  }, false, sig);
}

/**
 * Cycles through the 4 preview layouts (`bottom` -> `right` -> `top` -> `left`).
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
export function cyclePreviewLayout() {
  const idx = PREVIEW_LAYOUTS.indexOf(activeLayout);
  const next = PREVIEW_LAYOUTS[(idx + 1) % PREVIEW_LAYOUTS.length];
  return applyPreviewLayout(next, true);
}

/**
 * Initializes the preview layout subsystem: migrates legacy storage, mounts pickers, and applies initial layout.
 *
 * @param {AbortController} ac
 * @returns {Promise<void>}
 */
export async function init(ac) {
  const stored = await get([KEYS.previewLayout, KEYS.notepadLayout]);
  const initial = migrateLegacyLayout(stored);
  mountLayoutPickers(ac.signal);
  applyPreviewLayout(initial, !stored[KEYS.previewLayout]);
}

let repositionOpenLayoutPickers = () => {};

if (typeof window !== 'undefined') {
  window.__applyPreviewLayout = applyPreviewLayout;
  window.__getPreviewLayout = getPreviewLayout;
  window.__cyclePreviewLayout = cyclePreviewLayout;
  window.__closeLayoutPickers = closeLayoutPickers;
  window.__repositionLayoutPickers = () => repositionOpenLayoutPickers();
}
