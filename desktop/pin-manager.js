/**
 * Creates a controller for aggressive always-on-top pinning of the desktop BrowserWindow.
 *
 * @param {{ getWindow: () => Electron.BrowserWindow | null, onStateChange: () => void }} deps
 * @returns {object} Pin manager API.
 */
function createPinManager({ getWindow, onStateChange }) {
  let isAlwaysOnTopPinned = false;
  let isReassertingPin = false;
  let pinWatchdogTimer = null;
  let pinBlurTimers = [];

  function clearTimers() {
    if (pinWatchdogTimer) {
      clearInterval(pinWatchdogTimer);
      pinWatchdogTimer = null;
    }
    if (pinBlurTimers.length) {
      for (const t of pinBlurTimers) clearTimeout(t);
      pinBlurTimers = [];
    }
  }

  function applyAggressive(hardReset = false) {
    const win = getWindow();
    if (!isAlwaysOnTopPinned || !win || win.isDestroyed()) return;
    if (win.isMinimized() || !win.isVisible()) return;

    isReassertingPin = true;
    try {
      if (typeof win.setVisibleOnAllWorkspaces === 'function') {
        try {
          win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        } catch { }
      }
      if (hardReset) {
        try { win.setAlwaysOnTop(false); } catch { }
      }
      win.setAlwaysOnTop(true, 'screen-saver', 1);
      if (typeof win.moveTop === 'function') {
        win.moveTop();
      }
    } catch {
    } finally {
      isReassertingPin = false;
    }
  }

  function scheduleBlurReinforcement() {
    for (const t of pinBlurTimers) clearTimeout(t);
    pinBlurTimers = [];
    if (!isAlwaysOnTopPinned) return;

    pinBlurTimers.push(setTimeout(() => {
      const cur = getWindow();
      if (!isAlwaysOnTopPinned || !cur || cur.isDestroyed()) return;
      if (cur.isMinimized() || !cur.isVisible()) return;
      if (typeof cur.isAlwaysOnTop === 'function' && cur.isAlwaysOnTop()) return;
      applyAggressive(false);
    }, 120));
  }

  function setPinned(nextPinned, { fromGlobalShortcut = false } = {}) {
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    isAlwaysOnTopPinned = Boolean(nextPinned);

    if (isAlwaysOnTopPinned) {
      if (fromGlobalShortcut) {
        if (win.isMinimized()) win.restore();
        if (!win.isVisible()) {
          if (typeof win.showInactive === 'function') win.showInactive();
          else win.show();
        }
      }
      applyAggressive(true);
      if (!pinWatchdogTimer) {
        pinWatchdogTimer = setInterval(() => {
          const cur = getWindow();
          if (!isAlwaysOnTopPinned || !cur || cur.isDestroyed()) return;
          if (cur.isMinimized() || !cur.isVisible()) return;
          if (typeof cur.isAlwaysOnTop === 'function' && cur.isAlwaysOnTop()) return;
          applyAggressive(true);
        }, 1500);
      }
    } else {
      clearTimers();
      isReassertingPin = true;
      try {
        win.setAlwaysOnTop(false);
        if (typeof win.setVisibleOnAllWorkspaces === 'function') {
          try { win.setVisibleOnAllWorkspaces(false); } catch { }
        }
      } catch {
      } finally {
        isReassertingPin = false;
      }
    }

    onStateChange();
  }

  function reset() {
    clearTimers();
    isAlwaysOnTopPinned = false;
    isReassertingPin = false;
  }

  return {
    isPinned: () => isAlwaysOnTopPinned,
    isReasserting: () => isReassertingPin,
    applyAggressive,
    scheduleBlurReinforcement,
    setPinned,
    clearTimers,
    reset,
  };
}

module.exports = { createPinManager };
