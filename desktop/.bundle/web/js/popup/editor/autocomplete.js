import { KEYS } from '../../core/constants.js';
import { $, on, clamp } from '../../core/dom.js';
import { render as renderMath, resolveItemForEngine } from '../../core/math-engine.js';
import { replaceRangePreservingUndo } from '../../core/latex-nav.js';
import { normalizeSearchStr } from '../../core/latex-search.js';
import { set } from '../../core/storage.js';
import { state } from '../settings.js';
import { isCursorInsideKaTeX } from '../notepad/tokenizer.js';
import { getAutocompleteCatalog, getAcRecentList, recordAcRecent, invalidateAutocompleteCatalog, filterAutocompleteCommands } from './autocomplete-data.js';

let acState = { open: false, target: null, slashPos: 0, endPos: 0, matches: [], activeIdx: 0 };
let acMirrorEl = null;

function isEscapedAt(str, idx) {
  let b = 0;
  for (let k = idx - 1; k >= 0 && str[k] === '\\'; k--) b++;
  return (b % 2) === 1;
}

function measureCaretRectInTextarea(ta, pos) {
  if (!ta) return null;
  const cs = getComputedStyle(ta);
  if (!acMirrorEl) {
    acMirrorEl = document.createElement('div');
    acMirrorEl.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden;pointer-events:none;white-space:pre-wrap;word-break:break-word;overflow-wrap:break-word;box-sizing:border-box;overflow:hidden;contain:layout style;';
  }
  if (!acMirrorEl.isConnected) document.body.appendChild(acMirrorEl);
  acMirrorEl.style.width = ta.clientWidth + 'px';
  acMirrorEl.style.fontFamily = cs.fontFamily;
  acMirrorEl.style.fontSize = cs.fontSize;
  acMirrorEl.style.lineHeight = cs.lineHeight;
  acMirrorEl.style.padding = cs.padding;
  const val = (ta.value || '').replace(/\r\n?/g, '\n');
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  acMirrorEl.replaceChildren(
    document.createTextNode(val.slice(0, pos)),
    mark,
    document.createTextNode(val.slice(pos) || ' ')
  );
  const mRect = acMirrorEl.getBoundingClientRect();
  const r = mark.getBoundingClientRect();
  const taRect = ta.getBoundingClientRect();
  acMirrorEl.textContent = '';
  return {
    left: taRect.left + (r.left - mRect.left) - ta.scrollLeft,
    top: taRect.top + (r.top - mRect.top) - ta.scrollTop,
    height: Math.max(16, r.height || 18),
  };
}

/**
 * Closes the backslash command autocomplete popup.
 * @returns {void}
 */
export function closeLatexAutocomplete() {
  acState.open = false;
  acState.matches = [];
  $('#latex-ac-popup')?.classList.remove('active');
}

/**
 * Accepts the selected autocomplete item and inserts it into the active textarea.
 * @param {number} [idx=acState.activeIdx]
 * @returns {void}
 */
export function acceptLatexAutocomplete(idx = acState.activeIdx) {
  const rawItem = acState.matches[idx];
  const ta = acState.target;
  if (!rawItem || !ta) { closeLatexAutocomplete(); return; }
  const item = resolveItemForEngine(rawItem);
  recordAcRecent(item.cmd);
  const val = ta.value || '';
  let insText = item.ins;
  let caretPos = acState.slashPos + insText.length - item.back;
  if (insText.endsWith('{}') && val[acState.endPos] === '{') {
    insText = item.cmd;
    caretPos = acState.slashPos + insText.length;
  }
  replaceRangePreservingUndo(ta, acState.slashPos, acState.endPos, insText, caretPos, caretPos);
  closeLatexAutocomplete();
  if (ta.id === 'notepad-input') {
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.notepadUserScrolled = false;
    window.__renderHybridPreview?.(true, follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshNotepadCaret?.(true);
    set(KEYS.notepadText, ta.value);
  } else {
    window.__draftUserEdited = true;
    const follow = Boolean(state.previewFollowEnabled);
    if (follow) state.userScrolled = false;
    window.__renderPreview?.(follow);
    window.__refreshSyntaxHighlight?.();
    window.__refreshLatexCaret?.(true);
    set(KEYS.draft, ta.value);
  }
}

function renderLatexAutocompletePopup(ta, caretPos) {
  const popup = $('#latex-ac-popup');
  if (!popup) return;
  if (!popup._mgScrollBound && typeof popup.addEventListener === 'function') {
    popup._mgScrollBound = true;
    popup.addEventListener('scroll', () => { popup._mgLastScrollAt = Date.now(); }, { passive: true });
    popup.addEventListener('mousedown', e => e.preventDefault());
  }

  const frag = document.createDocumentFragment();
  acState.matches.forEach((rawItem, i) => {
    const item = resolveItemForEngine(rawItem);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'latex-ac-item' + (i === acState.activeIdx ? ' active' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(i === acState.activeIdx));
    const icon = document.createElement('span');
    icon.className = 'latex-ac-preview';
    try { renderMath(item.tex, icon, { throwOnError: false, displayMode: false }); } catch { icon.textContent = item.cmd; }
    const cmdSpan = document.createElement('span');
    cmdSpan.className = 'latex-ac-cmd';
    cmdSpan.textContent = item.cmd;
    const descSpan = document.createElement('span');
    descSpan.className = 'latex-ac-desc';
    descSpan.textContent = item.desc;
    btn.append(icon, cmdSpan, descSpan);

    let gesture = null;
    let lastPointerAcceptedAt = 0;
    const commitTap = e => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      acceptLatexAutocomplete(i);
    };

    // Preserve textarea focus on desktop mouse click without blocking native touch pan-y scrolling
    on(btn, 'mousedown', e => {
      e.preventDefault();
    });
    on(btn, 'pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      gesture = {
        pointerId: e.pointerId,
        startX: Number(e.clientX) || 0,
        startY: Number(e.clientY) || 0,
        startScrollTop: popup.scrollTop || 0,
        moved: false,
      };
    });
    on(btn, 'pointermove', e => {
      if (!gesture) return;
      if (e.pointerId !== undefined && gesture.pointerId !== undefined && e.pointerId !== gesture.pointerId) return;
      const dx = (Number(e.clientX) || gesture.startX) - gesture.startX;
      const dy = (Number(e.clientY) || gesture.startY) - gesture.startY;
      const scrollDelta = Math.abs((popup.scrollTop || 0) - gesture.startScrollTop);
      if (Math.hypot(dx, dy) > 6 || scrollDelta > 2) {
        gesture.moved = true;
      }
    });
    on(btn, 'pointercancel', () => {
      if (gesture) gesture.moved = true;
    });
    on(btn, 'pointerup', e => {
      if (!gesture) return;
      if (e.pointerId !== undefined && gesture.pointerId !== undefined && e.pointerId !== gesture.pointerId) return;
      const cur = gesture;
      gesture = null;
      const scrollDelta = Math.abs((popup.scrollTop || 0) - cur.startScrollTop);
      const recentlyScrolled = (Date.now() - (popup._mgLastScrollAt || 0)) <= 120;
      if (cur.moved || scrollDelta > 2 || recentlyScrolled) return;
      lastPointerAcceptedAt = Date.now();
      commitTap(e);
    });
    on(btn, 'click', e => {
      if ((Date.now() - lastPointerAcceptedAt) <= 250) {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        return;
      }
      const recentlyScrolled = (Date.now() - (popup._mgLastScrollAt || 0)) <= 120;
      if (recentlyScrolled || gesture?.moved) {
        gesture = null;
        return;
      }
      gesture = null;
      commitTap(e);
    });
    frag.appendChild(btn);
  });
  popup.replaceChildren(frag);
  popup.scrollTop = 0;
  popup.classList.add('active');

  const rect = measureCaretRectInTextarea(ta, caretPos);
  if (rect) {
    const kbdEl = $('#mg-mobile-keyboard.active');
    const kbdRect = kbdEl?.getBoundingClientRect?.();
    const maxBottom = (kbdRect && kbdRect.height > 0) ? Math.min(innerHeight, kbdRect.top) - 6 : innerHeight - 8;
    const pw = popup.offsetWidth || 200;
    const ph = popup.offsetHeight || 140;
    const left = clamp(rect.left, 8, Math.max(8, innerWidth - pw - 8));
    let top = rect.top + rect.height + 4;
    if (top + ph > maxBottom && rect.top - ph - 4 >= 8) top = rect.top - ph - 4;
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(clamp(top, 8, Math.max(8, maxBottom - ph)))}px`;
  }
}

/**
 * Evaluates the current cursor context and opens/updates the backslash autocomplete popup.
 * @param {HTMLTextAreaElement} ta
 * @returns {void}
 */
export function updateLatexAutocompleteFor(ta) {
  if (!ta || document.activeElement !== ta) { closeLatexAutocomplete(); return; }
  const s = ta.selectionStart ?? 0;
  const e = ta.selectionEnd ?? 0;
  if (s !== e) { closeLatexAutocomplete(); return; }
  const val = ta.value || '';
  const m = val.slice(Math.max(0, s - 28), s).match(/\\([a-zA-Z\u0370-\u03FF\u1F00-\u1FFF]{1,24})$/);
  if (!m) { closeLatexAutocomplete(); return; }
  const slashPos = s - m[0].length;
  if (isEscapedAt(val, slashPos)) { closeLatexAutocomplete(); return; }
  if (ta.id === 'notepad-input' && !isCursorInsideKaTeX(val, s)) { closeLatexAutocomplete(); return; }

  const qRaw = m[1];
  const matches = filterAutocompleteCommands(qRaw, getAutocompleteCatalog(), getAcRecentList());
  const singleExactNoArgs = matches.length === 1 && matches[0].cmd === '\\' + qRaw && matches[0].back === 0
    && !matches[0].ins.includes('{') && !matches[0].ins.includes('(');

  if (!matches.length || singleExactNoArgs) { closeLatexAutocomplete(); return; }
  acState = { open: true, target: ta, slashPos, endPos: s, matches, activeIdx: 0 };
  renderLatexAutocompletePopup(ta, s);
}

/**
 * Wires backslash command autocomplete (`Tab`/`Enter`/`ArrowUp`/`ArrowDown`/`Escape`) onto a textarea.
 * @param {HTMLTextAreaElement | null} ta
 * @param {AbortSignal} sig
 * @returns {void}
 */
export function wireAutocomplete(ta, sig) {
  if (!ta) return;
  on(ta, 'input', () => updateLatexAutocompleteFor(ta), false, sig);
  on(ta, 'pointerdown', () => {
    if (acState.open && acState.target === ta) closeLatexAutocomplete();
  }, true, sig);
  on(ta, 'blur', () => setTimeout(() => { if (document.activeElement !== ta) closeLatexAutocomplete(); }, 90), false, sig);
  on(ta, 'keydown', e => {
    if (!acState.open || acState.target !== ta || !acState.matches.length) return;
    const count = acState.matches.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopImmediatePropagation();
      acState.activeIdx = e.key === 'ArrowDown' ? (acState.activeIdx + 1) % count : (acState.activeIdx - 1 + count) % count;
      const items = $('#latex-ac-popup')?.querySelectorAll('.latex-ac-item') || [];
      items.forEach((el, idx) => {
        const active = idx === acState.activeIdx;
        el.classList.toggle('active', active);
        el.setAttribute('aria-selected', String(active));
      });
      items[acState.activeIdx]?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if ((e.key === 'Tab' || e.key === 'Enter') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      acceptLatexAutocomplete(acState.activeIdx);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeLatexAutocomplete();
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End' || e.key === 'PageUp' || e.key === 'PageDown') {
      closeLatexAutocomplete();
    }
  }, true, sig);
}

if (typeof window !== 'undefined') {
  window.__isLatexAutocompleteOpen = () => acState.open;
  window.__closeLatexAutocomplete = closeLatexAutocomplete;
  window.__updateLatexAutocompleteFor = updateLatexAutocompleteFor;
  window.__invalidateAutocompleteCatalog = invalidateAutocompleteCatalog;
}
