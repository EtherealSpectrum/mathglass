import { $ } from '../core/dom.js';
import { DragController } from './drag-controller.js';

/**
 * Mounts invisible 8-direction resize edge handles on frameless desktop windows.
 *
 * @param {object} desktop - Exposed `window.mathglassDesktop` IPC bridge.
 * @returns {() => void} Cleanup callback to abort an active edge drag.
 */
export function mountDesktopResizeHandles(desktop) {
  if (!desktop?.isDesktop || !desktop.getBounds || !desktop.setBounds) return () => { };
  if (document.querySelector('.mg-edge-handle')) return () => { };

  const dirs = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  let dragState = null;

  const onUp = () => {
    if (!dragState) return;
    dragState = null;
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onUp, true);
  };

  const isResizeLocked = () =>
    document.documentElement.getAttribute('data-maximized') === 'true' ||
    document.documentElement.getAttribute('data-fullscreen') === 'true';

  const onMove = e => {
    if (!dragState) return;
    if (isResizeLocked()) {
      onUp();
      return;
    }
    const dx = e.screenX - dragState.sx;
    const dy = e.screenY - dragState.sy;
    const b = { ...dragState.bounds };
    const hdr = document.querySelector('.standalone-header');
    const hdrReqW = hdr ? Array.from(hdr.children).reduce((s, el) => el.classList.contains('standalone-drag-spacer') ? s : s + el.getBoundingClientRect().width + 5, 20) : 580;
    const minW = Math.max(580, Math.ceil(hdrReqW));
    const minH = 420;

    if (dragState.dir.includes('e')) b.width = Math.max(minW, dragState.bounds.width + dx);
    if (dragState.dir.includes('s')) b.height = Math.max(minH, dragState.bounds.height + dy);
    if (dragState.dir.includes('w')) {
      const newW = Math.max(minW, dragState.bounds.width - dx);
      b.x = dragState.bounds.x + (dragState.bounds.width - newW);
      b.width = newW;
    }
    if (dragState.dir.includes('n')) {
      const newH = Math.max(minH, dragState.bounds.height - dy);
      b.y = dragState.bounds.y + (dragState.bounds.height - newH);
      b.height = newH;
    }
    desktop.setBounds(b);
  };

  for (const dir of dirs) {
    const el = document.createElement('div');
    el.className = `mg-edge-handle mg-edge-${dir}`;
    el.dataset.dir = dir;
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('pointerdown', async e => {
      if (e.button !== 0 || isResizeLocked()) return;
      e.preventDefault();
      e.stopPropagation();
      const bounds = await desktop.getBounds();
      if (!bounds || isResizeLocked()) return;
      dragState = { dir, sx: e.screenX, sy: e.screenY, bounds };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    });
    document.body.appendChild(el);
  }

  return onUp;
}

/**
 * Binds Desktop IPC window controls, Snap layout flyout, edge resizing, and `DragController`.
 *
 * @param {AbortController} ac - Lifecycle controller for detaching listeners on teardown.
 * @returns {void}
 */
export function bindDesktopBridge(ac) {
  const desktop = window.mathglassDesktop;
  if (!desktop?.isDesktop) return;

  const cancelEdgeDrag = mountDesktopResizeHandles(desktop);

  const applyWinState = st => {
    if (!st) return;
    document.documentElement.setAttribute('data-maximized', st.maximized ? 'true' : 'false');
    document.documentElement.setAttribute('data-fullscreen', st.fullscreen ? 'true' : 'false');
    document.documentElement.setAttribute('data-snapped', st.snapped ? 'true' : 'false');
    if (st.maximized || st.fullscreen) cancelEdgeDrag?.();
    const pinBtn = $('#desktop-pin-btn');
    const maxBtn = $('#desktop-max-btn');
    if (pinBtn) {
      pinBtn.classList.toggle('active', Boolean(st.alwaysOnTop));
      pinBtn.setAttribute('aria-pressed', String(Boolean(st.alwaysOnTop)));
    }
    if (maxBtn) {
      maxBtn.classList.toggle('active', Boolean(st.maximized || st.fullscreen));
      maxBtn.title = st.fullscreen
        ? 'Έξοδος από πλήρη οθόνη (Alt+Enter / F11)'
        : (st.maximized ? 'Επαναφορά παραθύρου (Shift+κλικ για Πλήρη οθόνη)' : 'Μεγιστοποίηση / Πλήρης οθόνη (Alt+Enter / F11)');
    }
    document.querySelectorAll('.mg-snap-tile[data-snap-zone]').forEach(tile => {
      tile.classList.toggle('is-active', tile.getAttribute('data-snap-zone') === st.snapZone);
    });
    document.querySelectorAll('.mg-snap-fs-btn').forEach(btn => {
      btn.classList.toggle('is-active', Boolean(st.fullscreen));
    });
  };

  desktop.getState?.().then(applyWinState).catch(() => { });
  const unsubState = desktop.onWindowState?.(applyWinState);
  const unsubShortcut = desktop.onShortcut?.(payload => window.__handlePanelShortcut?.(payload));

  const maxWrap = $('#desktop-max-wrap');
  const snapFlyout = $('#mg-snap-flyout');
  let snapHoverTimer = null;
  let snapHideTimer = null;
  function hideSnapFlyout() {
    clearTimeout(snapHoverTimer);
    clearTimeout(snapHideTimer);
    snapFlyout?.classList.remove('open');
  }

  $('#desktop-pin-btn')?.addEventListener('click', () => desktop.winAction('pin'));
  $('#desktop-min-btn')?.addEventListener('click', () => desktop.winAction('minimize'));
  $('#desktop-max-btn')?.addEventListener('click', e => {
    hideSnapFlyout();
    desktop.winAction(e.shiftKey ? 'fullscreen' : 'maximize');
  });
  $('#desktop-close-btn')?.addEventListener('click', () => desktop.winAction('close'));

  const headerBar = $('.standalone-header');
  let dragController = null;
  if (headerBar && desktop.startDrag && desktop.dragMove && desktop.endDrag) {
    dragController = new DragController(window, headerBar, {
      onStart: () => desktop.startDrag(),
      onMove: () => desktop.dragMove(),
      onEnd: () => desktop.endDrag(),
    });
    headerBar.addEventListener('dblclick', e => {
      if (e.target.closest('button, input, select, .transparency-group, .mg-snap-flyout')) return;
      desktop.winAction('maximize');
    });
  }

  if (maxWrap && snapFlyout && desktop.snapZone) {
    const scheduleShow = () => {
      clearTimeout(snapHideTimer);
      clearTimeout(snapHoverTimer);
      snapHoverTimer = setTimeout(() => snapFlyout.classList.add('open'), 260);
    };
    const scheduleHide = () => {
      clearTimeout(snapHoverTimer);
      clearTimeout(snapHideTimer);
      snapHideTimer = setTimeout(() => snapFlyout.classList.remove('open'), 180);
    };
    maxWrap.addEventListener('mouseenter', scheduleShow);
    maxWrap.addEventListener('mouseleave', scheduleHide);
    snapFlyout.addEventListener('click', e => {
      const fsBtn = e.target.closest('[data-win-action="fullscreen"]');
      if (fsBtn) {
        e.stopPropagation();
        hideSnapFlyout();
        desktop.winAction('fullscreen');
        return;
      }
      const tile = e.target.closest('[data-snap-zone]');
      if (!tile) return;
      e.stopPropagation();
      const zone = tile.getAttribute('data-snap-zone');
      hideSnapFlyout();
      desktop.snapZone(zone);
    });
  }

  ac.signal.addEventListener('abort', () => {
    cancelEdgeDrag?.();
    dragController?.destroy();
    unsubState?.();
    unsubShortcut?.();
  }, { once: true });
}
