// Insert κειμένου/εξίσωσης στην ενεργή σελίδα (inline iframe, extension, ή desktop fallback σε copy).
import { MSG } from '../../core/constants.js';
import { feedback } from './shared.js';
import { copyText } from './clipboard.js';

const isFirefox = typeof browser !== 'undefined' && typeof browser.runtime?.getBrowserInfo === 'function';
const api = isFirefox ? browser : (typeof chrome !== 'undefined' ? chrome : null);

function isInlineModeContext() {
  return (
    typeof window !== 'undefined' &&
    window.parent !== window &&
    (document.documentElement.getAttribute('data-inline') === 'true' || /[?&]mode=inline\b/.test(location.search))
  );
}

function insertViaInlineParent(code) {
  return new Promise(resolve => {
    const requestId = `mgi-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let done = false;
    const finish = result => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener('message', onMsg);
      resolve(result);
    };
    const onMsg = e => {
      if (e.source !== window.parent) return;
      const d = e.data;
      if (!d || d.type !== MSG.INLINE_INSERT_RESULT || d.requestId !== requestId) return;
      finish({ responded: true, success: Boolean(d.success) });
    };
    const timer = setTimeout(() => finish({ responded: false, success: false }), 800);
    window.addEventListener('message', onMsg);
    try {
      window.parent.postMessage({ type: MSG.INLINE_INSERT, requestId, code }, '*');
    } catch {
      finish({ responded: false, success: false });
    }
  });
}

export async function insertTextToPage(code, btn) {
  if (isInlineModeContext()) {
    const inlineResult = await insertViaInlineParent(code);
    if (inlineResult?.success) {
      feedback(btn, 'Εισήχθη!', '#4caf50');
      return;
    }
  }

  if (isFirefox) {
    try {
      const r = await api?.runtime?.sendMessage({ action: MSG.INSERT_INTO_PAGE, code });
      r?.success
        ? feedback(btn, 'Εισήχθη!', '#4caf50')
        : (feedback(btn, 'Αντιγράφηκε (όχι πεδίο)', '#b78103'), copyText(code));
    } catch {
      feedback(btn, "Αντιγράφηκε αντ' αυτού", '#b78103');
      copyText(code);
    }
    return;
  }

  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.scripting) {
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const tab = tabs[0];
      if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('no-eligible-tab');
      const fn = window.__insertIntoPageFn;
      if (!fn) throw new Error('insert function not available');
      const res = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: fn, args: [code] });
      res?.[0]?.result?.success
        ? feedback(btn, 'Εισήχθη!', '#4caf50')
        : (feedback(btn, 'Αντιγράφηκε (όχι πεδίο)', '#b78103'), copyText(code));
      return;
    } catch { }
  }

  try {
    if (!api?.runtime?.sendMessage) {
      if (typeof window !== 'undefined' && window.parent !== window) {
        const hostResult = await insertViaInlineParent(code);
        if (hostResult?.success) {
          feedback(btn, 'Εισήχθη!', '#4caf50');
          return;
        }
      }
      throw new Error('no-runtime');
    }
    const r = await api.runtime.sendMessage({ action: MSG.INSERT_INTO_PAGE, code });
    r?.success
      ? feedback(btn, 'Εισήχθη!', '#4caf50')
      : (feedback(btn, 'Αντιγράφηκε (όχι πεδίο)', '#b78103'), copyText(code));
  } catch {
    feedback(btn, "Αντιγράφηκε αντ' αυτού", '#b78103');
    copyText(code);
  }
}