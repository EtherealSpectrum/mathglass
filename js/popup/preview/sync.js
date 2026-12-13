// syncCursor — ενημερώνει highlight/slot/caret χωρίς full render (και χωρίς επαναμεταγλώττιση BusyTeX).
import { state } from '../settings/index.js';
import { getEngine, getBusyTexFallbackEngine, ENGINE_CLASSIC, ENGINE_BUSYTEX, BUSYTEX_FALLBACK_NONE } from '../../core/math-engine.js';
import { updateBusyTexSyncContent, alignBusyTexSyncLayer } from '../../core/busytex/index.js';
import { previewState } from './state.js';
import { getActiveCursorPos, getSelectionBounds, injectLatexCaret, markCaretElement } from './caret.js';
import { buildBalancedCandidate } from './balanced.js';
import {
  applyLatexSelectionHighlight,
  clearLatexSelectionHighlight,
  applyActiveSlotHighlight,
  clearActiveSlotHighlight,
} from '../../core/latex-click/index.js';
import { render, renderLatexWithCaret, applyPreviewOverlays } from './render.js';

export function syncCursor() {
  if (!state.ta) return;
  const pos = getActiveCursorPos(state.ta);
  const sel = getSelectionBounds(state.ta);
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const engine = getEngine();
  const srcChanged = state.ta.value !== previewState.lastRenderedSrc ||
    state.alignLeft !== previewState.lastRenderedAlign ||
    isLight !== previewState.lastRenderedTheme ||
    engine !== previewState.lastRenderedEngine;
  const selChanged = sel.start !== previewState.lastSelStart || sel.end !== previewState.lastSelEnd;

  if (!srcChanged && !selChanged && pos === previewState.lastCursorPos) return;

  if (!srcChanged && state.preview && state.ta.value.trim()) {
    const busytexHost = engine === ENGINE_BUSYTEX ? state.preview.querySelector('.mg-busytex-host') : null;
    if (busytexHost) {
      if (busytexHost.hasAttribute('data-mg-busytex-stale')) {
        previewState.lastCursorPos = pos;
        previewState.lastSelStart = sel.start;
        previewState.lastSelEnd = sel.end;
        previewState.lastWasSelection = sel.active;
        return;
      }
      const inReaderOnly = Boolean(
        document.body?.classList?.contains?.('notepad-reader-mode') ||
        document.body?.classList?.contains?.('editor-reader-mode')
      );
      const showCaret = !sel.active && !inReaderOnly && state.previewCaretEnabled !== false;
      const syncRes = renderLatexWithCaret(
        state.ta.value,
        showCaret ? pos : null,
        state.alignLeft,
        true,
        isLight,
        ENGINE_CLASSIC
      );
      const syncLayer = syncRes.ok
        ? updateBusyTexSyncContent(busytexHost, syncRes.html)
        : busytexHost.querySelector('.mg-busytex-sync-layer');
      if (syncLayer) {
        alignBusyTexSyncLayer(busytexHost);
        clearLatexSelectionHighlight(syncLayer);
        clearActiveSlotHighlight(syncLayer);
        if (sel.active) {
          applyLatexSelectionHighlight(state.ta.value, sel.start, sel.end, syncLayer, {
            displayMode: true,
            alignLeft: state.alignLeft,
            buildBalancedCandidate,
          });
        } else if (!inReaderOnly) {
          if (showCaret) markCaretElement(syncLayer);
          if (state.slotHintsEnabled !== false) {
            applyActiveSlotHighlight(state.ta.value, pos, syncLayer, {
              displayMode: true,
              alignLeft: state.alignLeft,
              buildBalancedCandidate,
              injectLatexCaret,
            });
          }
        }
      }
      previewState.lastCursorPos = pos;
      previewState.lastSelStart = sel.start;
      previewState.lastSelEnd = sel.end;
      previewState.lastWasSelection = sel.active;
      return;
    }

    if (engine === ENGINE_BUSYTEX) {
      const fbEngine = getBusyTexFallbackEngine();
      if (fbEngine === BUSYTEX_FALLBACK_NONE || state.preview.querySelector('.mg-busytex-pending-pill')) {
        previewState.lastCursorPos = pos;
        previewState.lastSelStart = sel.start;
        previewState.lastSelEnd = sel.end;
        previewState.lastWasSelection = sel.active;
        return;
      }
      if (previewState.busytexCompileTimer !== null) {
        const inReaderOnly = Boolean(
          document.body?.classList?.contains?.('notepad-reader-mode') ||
          document.body?.classList?.contains?.('editor-reader-mode')
        );
        const showCaret = !sel.active && !inReaderOnly && state.previewCaretEnabled !== false;
        const fbRes = renderLatexWithCaret(state.ta.value, showCaret ? pos : null, state.alignLeft, true, isLight, fbEngine);
        if (fbRes.html) {
          state.preview.innerHTML = fbRes.html;
          applyPreviewOverlays(state.ta.value, pos, sel, inReaderOnly);
        }
        previewState.lastCursorPos = pos;
        previewState.lastSelStart = sel.start;
        previewState.lastSelEnd = sel.end;
        previewState.lastWasSelection = sel.active;
        return;
      }
    }

    const targetRoot = state.preview.querySelector('.preview-partial-math') || state.preview;
    if (sel.active && (previewState.lastWasSelection || state.previewCaretEnabled === false)) {
      previewState.lastCursorPos = pos;
      previewState.lastSelStart = sel.start;
      previewState.lastSelEnd = sel.end;
      previewState.lastWasSelection = true;
      clearActiveSlotHighlight(targetRoot);
      clearLatexSelectionHighlight(targetRoot);
      applyLatexSelectionHighlight(state.ta.value, sel.start, sel.end, targetRoot, {
        displayMode: true,
        alignLeft: state.alignLeft,
        buildBalancedCandidate,
      });
      return;
    }
    if (!sel.active && state.previewCaretEnabled === false) {
      previewState.lastCursorPos = pos;
      previewState.lastSelStart = sel.start;
      previewState.lastSelEnd = sel.end;
      previewState.lastWasSelection = false;
      clearLatexSelectionHighlight(targetRoot);
      if (state.slotHintsEnabled !== false) {
        applyActiveSlotHighlight(state.ta.value, pos, targetRoot, {
          displayMode: true,
          alignLeft: state.alignLeft,
          buildBalancedCandidate,
          injectLatexCaret,
        });
      } else {
        clearActiveSlotHighlight(targetRoot);
      }
      return;
    }
  }

  render(false);
}