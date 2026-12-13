// js/core/dom.js
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function isAiOcrSupported() {
  if (typeof document !== 'undefined') {
    const docAttr = document.documentElement?.getAttribute?.('data-ai-ocr-supported');
    if (docAttr === 'false') return false;
    const meta = document.querySelector?.('meta[name="mg-ai-ocr"]');
    if (meta?.getAttribute('content') === 'disabled') return false;
    if (
      document.documentElement?.getAttribute?.('data-desktop') === 'true' ||
      document.documentElement?.getAttribute?.('data-mobile') === 'true' ||
      document.documentElement?.getAttribute?.('data-extension') === 'true' ||
      document.documentElement?.getAttribute?.('data-inline') === 'true'
    ) {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    if (window.mathglassDesktop?.isDesktop) return false;
    if (
      window.MathGlassAndroid ||
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform()))
    ) {
      return false;
    }
  }
  if (typeof location !== 'undefined') {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;
    if (/[?&]mode=(?:desktop|mobile|inline)\b/.test(location.search || '')) return false;
  }
  return true;
}

export function isWebAppMode() {
  if (typeof document !== 'undefined') {
    const docAttr = document.documentElement?.getAttribute?.('data-web-app');
    if (docAttr === 'true') return true;
    if (docAttr === 'false') return false;
    if (
      document.documentElement?.getAttribute?.('data-desktop') === 'true' ||
      document.documentElement?.getAttribute?.('data-mobile') === 'true' ||
      document.documentElement?.getAttribute?.('data-extension') === 'true' ||
      document.documentElement?.getAttribute?.('data-inline') === 'true'
    ) {
      return false;
    }
  }
  if (typeof window !== 'undefined') {
    if (window.mathglassDesktop?.isDesktop) return false;
    if (
      window.MathGlassAndroid ||
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform()))
    ) {
      return false;
    }
  }
  if (typeof location !== 'undefined') {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return false;
    if (/[?&]mode=(?:desktop|mobile|inline)\b/.test(location.search || '')) return false;
    return true;
  }
  return false;
}

export function isMobileAppMode() {
  if (typeof document !== 'undefined') {
    const docAttr = document.documentElement?.getAttribute?.('data-mobile');
    if (docAttr === 'true') return true;
    if (docAttr === 'false') return false;
  }
  if (typeof window !== 'undefined') {
    if (
      window.MathGlassAndroid ||
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform()))
    ) {
      return true;
    }
  }
  if (typeof location !== 'undefined') {
    if (location.protocol === 'capacitor:') return true;
    if (/[?&]mode=mobile\b/.test(location.search || '')) return true;
  }
  return false;
}

export function on(target, type, fn, opts, signal) {
  if (!target) {
    console.warn(`[dom.on] Target is null for event "${type}"`);
    return;
  }
  target.addEventListener(type, fn, opts || false);
  if (signal) {
    if (signal.aborted) {
      target.removeEventListener(type, fn, opts || false);
      return;
    }
    signal.addEventListener('abort', () => target.removeEventListener(type, fn, opts || false), { once: true });
  }
}

export function debounce(fn, ms) {
  let id = null;
  return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); };
}

export function rafThrottle(fn) {
  let id = null;
  return (...a) => {
    if (id !== null) return;
    id = requestAnimationFrame(() => { id = null; fn(...a); });
  };
}
