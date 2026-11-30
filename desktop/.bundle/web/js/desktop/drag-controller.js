/**
 * Manages pointer-captured window dragging from a frameless header bar
 * with guaranteed cleanup on pointerup, pointercancel, and window blur.
 */
export class DragController {
  /**
   * @param {Window} win - Host window object (for global pointer/blur cleanup).
   * @param {HTMLElement} headerEl - Draggable header element.
   * @param {{ onStart?: () => void, onMove?: (e: PointerEvent) => void, onEnd?: () => void, ignoreSelector?: string }} [callbacks]
   */
  constructor(win, headerEl, callbacks = {}) {
    this.win = win;
    this.header = headerEl;
    this.callbacks = callbacks || {};
    this.ignoreSelector = this.callbacks.ignoreSelector || 'button, input, select, .transparency-group, .mg-snap-flyout';
    this.dragging = false;
    this.pointerId = null;

    this._onDown = this.onDown.bind(this);
    this._onMove = this.onMove.bind(this);
    this._onUp = this.onUp.bind(this);
    this._forceStop = this.forceStop.bind(this);

    this.bind();
  }

  /**
   * Attaches pointer and blur event listeners to start and cleanly terminate drags.
   * @returns {void}
   */
  bind() {
    if (!this.header || !this.win) return;
    this.header.addEventListener('pointerdown', this._onDown);
    this.win.addEventListener('pointermove', this._onMove, true);
    this.win.addEventListener('pointerup', this._onUp, true);
    this.win.addEventListener('pointercancel', this._onUp, true);
    this.win.addEventListener('blur', this._forceStop);
  }

  /**
   * Removes all event listeners and aborts any active drag session.
   * @returns {void}
   */
  destroy() {
    this.forceStop();
    if (!this.header || !this.win) return;
    this.header.removeEventListener('pointerdown', this._onDown);
    this.win.removeEventListener('pointermove', this._onMove, true);
    this.win.removeEventListener('pointerup', this._onUp, true);
    this.win.removeEventListener('pointercancel', this._onUp, true);
    this.win.removeEventListener('blur', this._forceStop);
  }

  /**
   * Handles pointerdown on the header bar and captures the pointer.
   * @param {PointerEvent} e
   * @returns {void}
   */
  onDown(e) {
    if (e.button !== 0 || e.detail >= 2) return;
    if (e.target?.closest?.(this.ignoreSelector)) return;
    this.dragging = true;
    this.pointerId = e.pointerId;
    try {
      this.header.setPointerCapture?.(this.pointerId);
    } catch { }
    e.preventDefault?.();
    this.callbacks.onStart?.(e);
  }

  /**
   * Forwards pointer movement while a drag session is active.
   * @param {PointerEvent} e
   * @returns {void}
   */
  onMove(e) {
    if (!this.dragging) return;
    this.callbacks.onMove?.(e);
  }

  /**
   * Stops dragging when the pointer is released or cancelled.
   * @returns {void}
   */
  onUp() {
    if (!this.dragging) return;
    this.forceStop();
  }

  /**
   * Releases pointer capture and resets drag state, invoking `onEnd` if previously dragging.
   * @returns {void}
   */
  forceStop() {
    const wasDragging = this.dragging;
    if (this.pointerId !== null) {
      try {
        this.header?.releasePointerCapture?.(this.pointerId);
      } catch { }
    }
    this.dragging = false;
    this.pointerId = null;
    if (wasDragging) {
      this.callbacks.onEnd?.();
    }
  }
}
