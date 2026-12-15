// Pre-init v3.5.3 — desktop shell, θέμα, διαφάνεια, θόλωμα, γραμματοσειρές και διάταξη
(function () {
  var SANS_MAP = {
    default: '"Segoe UI", "Noto Sans", system-ui, -apple-system, Helvetica, Arial, sans-serif',
    segoe: '"Segoe UI", system-ui, sans-serif',
    arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    verdana: 'Verdana, Geneva, Tahoma, sans-serif',
    tahoma: 'Tahoma, Geneva, sans-serif',
    georgia: 'Georgia, "Times New Roman", serif'
  };
  var MONO_MAP = {
    default: 'Consolas, "Cascadia Code", "DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
    fira: '"Fira Code", "Cascadia Mono", Consolas, monospace',
    courier: '"Courier New", Courier, monospace'
  };
  try {
    var root = document.documentElement;
    var isDesktop = Boolean((window.mathglassDesktop && window.mathglassDesktop.isDesktop) || /[?&]mode=desktop\b/.test(location.search));
    var isInline = /[?&]mode=inline\b/.test(location.search);
    var isFloating = /[?&]mode=floating\b/.test(location.search);
    var isExtension = location.protocol === 'chrome-extension:' || location.protocol === 'moz-extension:';
    var isCapacitorNative = Boolean(
      (window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())) ||
      window.MathGlassAndroid ||
      location.protocol === 'capacitor:' ||
      /[?&]mode=mobile\b/.test(location.search)
    );
    var isTouch = Boolean(
      isCapacitorNative ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0)
    );
    var isHttpWeb = location.protocol === 'http:' || location.protocol === 'https:';
    var isWebApp = Boolean(isHttpWeb && !isDesktop && !isExtension && !isInline && !isFloating && !isCapacitorNative);
    if (isInline) {
      root.setAttribute('data-inline', 'true');
    }
    if (isDesktop) {
      root.setAttribute('data-desktop', 'true');
    } else if (isFloating || (isExtension && window.parent !== window && !isInline)) {
      root.setAttribute('data-floating-panel', 'true');
    } else if (!isExtension) {
      root.setAttribute('data-web-standalone', 'true');
      if (isWebApp) {
        root.setAttribute('data-web-app', 'true');
      }
    }
    if (isExtension) {
      root.setAttribute('data-extension', 'true');
    }
    if (isCapacitorNative) {
      root.setAttribute('data-mobile', 'true');
    }
    if (isTouch) {
      root.setAttribute('data-touch', 'true');
    }
    var aiOcrMeta = document.querySelector && document.querySelector('meta[name="mg-ai-ocr"]');
    var aiOcrSupported = Boolean(
      !isInline &&
      (!aiOcrMeta || aiOcrMeta.getAttribute('content') !== 'disabled')
    );
    root.setAttribute('data-ai-ocr-supported', aiOcrSupported ? 'true' : 'false');
    var t = isInline ? localStorage.getItem('latex_inline_theme') : localStorage.getItem('latex_theme');
    root.setAttribute('data-theme', isInline ? (t === 'light' ? 'light' : 'dark') : (t === 'light' ? 'light' : 'dark'));

    var tr = localStorage.getItem('latex_transparency_level');
    var parsedTr = tr !== null ? parseFloat(tr) : NaN;
    var level = (isCapacitorNative || isInline || isWebApp) ? 0 : (!Number.isNaN(parsedTr) ? parsedTr : 35);
    if (!isCapacitorNative && !isInline && !isWebApp && !(level > 0) && tr === null && localStorage.getItem('latex_transparent') === 'true') {
      level = 50;
    }

    var hasSavedWallpaper = !isCapacitorNative && Boolean(localStorage.getItem('latex_wallpaper_active_id'));

    if (level > 0) {
      level = Math.min(100, level);
      root.setAttribute('data-transparent', 'true');
      root.setAttribute('data-full-transparent', level >= 100 ? 'true' : 'false');
      if (level >= 90 || hasSavedWallpaper) root.setAttribute('data-theme-locked', 'true');
      else root.removeAttribute('data-theme-locked');
      var panelAlpha = 1 - level / 100;
      root.style.setProperty('--panel-alpha', panelAlpha);
      root.style.setProperty('--mg-cc-panel-hover-alpha', String(Math.round(Math.min(1, panelAlpha + 0.5) * 1000) / 1000));
      root.style.setProperty('--wp-panel-alpha', '0');
      root.style.setProperty('--mg-wp-opacity', String(Math.round(Math.max(0, 1 - level / 100) * 1000) / 1000));
    } else {
      root.setAttribute('data-transparent', 'false');
      root.setAttribute('data-full-transparent', 'false');
      if (hasSavedWallpaper) root.setAttribute('data-theme-locked', 'true');
      else root.removeAttribute('data-theme-locked');
      root.style.setProperty('--panel-alpha', 1);
      root.style.setProperty('--mg-cc-panel-hover-alpha', '1');
      root.style.setProperty('--wp-panel-alpha', '0');
      root.style.setProperty('--mg-wp-opacity', '1');
    }

    var bl = localStorage.getItem('latex_blur_enabled');
    var blurOn = (isCapacitorNative || isInline || isWebApp) ? false : (bl !== 'false');
    var rawBlLvl = parseFloat(localStorage.getItem('latex_blur_level'));
    var blurLvl = (!Number.isNaN(rawBlLvl) && rawBlLvl >= 0) ? Math.min(28, Math.round(rawBlLvl)) : 14;
    var rawWpBlur = parseFloat(localStorage.getItem('latex_wallpaper_blur'));
    var wpBlurLvl = (!Number.isNaN(rawWpBlur) && rawWpBlur >= 0) ? Math.min(24, Math.round(rawWpBlur)) : 0;
    root.setAttribute('data-blur', blurOn ? 'true' : 'false');
    root.style.setProperty('--mg-blur-px', blurLvl + 'px');
    root.style.setProperty('--mg-overlay-blur-px', Math.min(blurLvl, 10) + 'px');
    root.style.setProperty('--mg-wp-active-blur', hasSavedWallpaper ? (((isInline || isWebApp || isCapacitorNative) ? wpBlurLvl : (blurOn ? blurLvl : 0)) + 'px') : '0px');
    if (isDesktop && window.mathglassDesktop && typeof window.mathglassDesktop.setBlur === 'function') {
      try { window.mathglassDesktop.setBlur({ blur: blurOn, blurLevel: blurLvl, transparent: level > 0 }); } catch (e) {}
    }

    var sx = localStorage.getItem('latex_syntax_highlight');
    root.setAttribute('data-syntax', sx === 'false' ? 'false' : 'true');

    root.setAttribute('data-cursor-lock', 'false');

    var VALID_LAYOUTS = ['left', 'right', 'top', 'bottom'];
    var storedPl = localStorage.getItem('latex_preview_layout');
    var nl = localStorage.getItem('latex_notepad_layout');
    var pl = VALID_LAYOUTS.indexOf(storedPl) !== -1
      ? storedPl
      : ((nl === 'right' || nl === 'bottom') ? nl : 'bottom');
    root.setAttribute('data-preview-layout', pl);
    root.setAttribute('data-notepad-layout', (pl === 'left' || pl === 'right') ? pl : 'bottom');

    var bh = parseFloat(localStorage.getItem('latex_notepad_bottom_height'));
    if (!Number.isNaN(bh) && bh >= 80) {
      root.style.setProperty('--notepad-bottom-height', Math.round(bh) + 'px');
    }

    var sf = localStorage.getItem('latex_sans_font');
    if (sf === 'jetbrains') { sf = 'default'; localStorage.setItem('latex_sans_font', 'default'); }
    if (sf && SANS_MAP[sf]) root.style.setProperty('--sans', SANS_MAP[sf]);

    var mf = localStorage.getItem('latex_mono_font');
    if (mf === 'jetbrains' || mf === 'consolas') { mf = 'default'; localStorage.setItem('latex_mono_font', 'default'); }
    if (mf && MONO_MAP[mf]) root.style.setProperty('--mono', MONO_MAP[mf]);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.documentElement.setAttribute('data-transparent', 'true');
    document.documentElement.setAttribute('data-full-transparent', 'false');
    document.documentElement.style.setProperty('--panel-alpha', 0.65);
    document.documentElement.style.setProperty('--mg-cc-panel-hover-alpha', '1');
    document.documentElement.style.setProperty('--wp-panel-alpha', '0');
    document.documentElement.style.setProperty('--mg-wp-opacity', '0.65');
    document.documentElement.style.setProperty('--mg-wp-active-blur', '0px');
    document.documentElement.setAttribute('data-blur', 'true');
    document.documentElement.setAttribute('data-syntax', 'true');
  }
})();
