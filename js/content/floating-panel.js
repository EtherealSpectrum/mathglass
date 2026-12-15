(() => {
  'use strict';

  const PANEL_ID = 'latex-editor-floating-panel';
  const STYLE_ID = 'latex-editor-floating-styles';
  const K_GEOM = 'latex_panel_geometry';
  const K_THEME = 'latex_theme';
  const K_TRANSP = 'latex_transparency_level';
  const K_BLUR = 'latex_blur_enabled';
  const K_BLUR_LVL = 'latex_blur_level';
  const K_TB_HIDDEN = 'latex_toolbar_hidden';
  const K_PV_HIDDEN = 'latex_preview_hidden';
  const K_ACT_HIDDEN = 'latex_actions_hidden';
  const K_HDR_SCALE = 'latex_header_btn_scale';
  const K_HDR_AUTO = 'latex_header_btn_scale_auto';
  const K_SANS_FONT = 'latex_sans_font';
  const K_MONO_FONT = 'latex_mono_font';
  const K_MATH_ENGINE = 'latex_math_engine';
  const K_BUSYTEX_FALLBACK = 'latex_busytex_fallback_engine';
  const K_FORUM_OVERRIDE = 'latex_forum_override_enabled';

  const SANS_STACKS = {
    default: '"Segoe UI", "Noto Sans", system-ui, -apple-system, Helvetica, Arial, sans-serif',
    roboto: 'Roboto, "Noto Sans", "Segoe UI", Arial, sans-serif',
    inter: 'Inter, "Segoe UI", "Noto Sans", system-ui, sans-serif',
    noto: '"Noto Sans", "Liberation Sans", Arial, sans-serif',
    segoe: '"Segoe UI", system-ui, sans-serif',
    arial: 'Arial, "Helvetica Neue", Helvetica, sans-serif',
    calibri: 'Calibri, Candara, "Trebuchet MS", sans-serif',
    trebuchet: '"Trebuchet MS", "Noto Sans", sans-serif',
    verdana: 'Verdana, Geneva, Tahoma, sans-serif',
    tahoma: 'Tahoma, Geneva, sans-serif',
    georgia: 'Georgia, "Times New Roman", serif',
    notoSerif: '"Noto Serif", Georgia, "Times New Roman", serif',
    times: '"Times New Roman", "Noto Serif", Georgia, serif',
    palatino: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
  };
  const MONO_STACKS = {
    default: 'Consolas, "Cascadia Code", "DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
    fira: '"Fira Code", "Cascadia Mono", Consolas, monospace',
    cascadia: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
    robotoMono: '"Roboto Mono", "Droid Sans Mono", "DejaVu Sans Mono", monospace',
    dejavu: '"DejaVu Sans Mono", "Liberation Mono", Menlo, monospace',
    courier: '"Courier New", Courier, monospace',
  };

  const M_SCROLL = 'latex-panel-scroll';
  const M_SIZE = 'latex-panel-natural-size';
  const M_CLOSE = 'latex-panel-will-close';
  const M_SAVE = 'latex-panel-save-draft';
  const M_ACTION = 'latex-panel-action';
  const M_POPUP_STATE = 'latex-panel-popup-state';

  const MIN_W = 540, HANDLE_H = 36;
  const bridgeRuntime = (typeof window !== 'undefined' && window.__mathglassInlineRuntime) || null;
  const storageLocal = (typeof chrome !== 'undefined' && chrome.storage?.local)
    ? chrome.storage.local
    : (typeof browser !== 'undefined' && browser.storage?.local
      ? browser.storage.local
      : (bridgeRuntime?.storageGet && bridgeRuntime?.storageSet
        ? {
            get(keys, cb) {
              Promise.resolve(bridgeRuntime.storageGet(keys)).then(res => cb?.(res || {})).catch(() => cb?.({}));
            },
            set(obj, cb) {
              Promise.resolve(bridgeRuntime.storageSet(obj)).then(() => cb?.()).catch(() => cb?.());
            },
            remove(keys, cb) {
              const list = Array.isArray(keys) ? keys : (typeof keys === 'string' ? [keys] : []);
              const patch = {};
              for (const k of list) patch[k] = null;
              Promise.resolve(bridgeRuntime.storageSet(patch)).then(() => cb?.()).catch(() => cb?.());
            },
          }
        : null));
  const storageOnChanged = (typeof chrome !== 'undefined' && chrome.storage?.onChanged)
    ? chrome.storage.onChanged
    : (typeof browser !== 'undefined' && browser.storage?.onChanged ? browser.storage.onChanged : null);
  const runtimeApi = (typeof chrome !== 'undefined' && chrome.runtime?.getURL)
    ? chrome.runtime
    : (typeof browser !== 'undefined' && browser.runtime?.getURL
      ? browser.runtime
      : (bridgeRuntime && typeof bridgeRuntime.getURL === 'function' ? bridgeRuntime : null));
  if (!runtimeApi) return;

  const existing = document.getElementById(PANEL_ID);
  if (existing) {
    existing.id = '';
    existing.style.display = 'none';
    existing.style.pointerEvents = 'none';
    const f = existing.querySelector('iframe');
    try { f?.contentWindow?.postMessage({ type: M_ACTION, action: 'music-handoff' }, '*'); } catch { }
    try { f?.contentWindow?.postMessage({ type: M_SAVE }, '*'); } catch { }
    if (typeof window.__latexPanelCleanup === 'function') {
      try { window.__latexPanelCleanup(); } catch { }
    }
    setTimeout(() => {
      try { existing.remove(); } catch { }
    }, 50);
    document.getElementById(STYLE_ID)?.remove();
    window.__latexPanelMounted = false;
    return;
  }

  if (window.__latexPanelMounted) return;
  window.__latexPanelMounted = true;
  const mountedAt = Date.now();
  let tutorialActive = false;
  let tutorialTargets = null;
  let tutorialToken = 0;

  const listeners = [];
  const add = (t, e, f, o) => { t.addEventListener(e, f, o); listeners.push([t, e, f, o]); };
  let storageUnsub = null;
  let lumTimer = null;
  let blurRaf = 0;
  const teardown = () => {
    listeners.forEach(([t, e, f, o]) => { try { t.removeEventListener(e, f, o); } catch { } });
    listeners.length = 0;
    if (storageUnsub) { try { storageUnsub(); } catch { } storageUnsub = null; }
    if (lumTimer) { clearInterval(lumTimer); lumTimer = null; }
    if (blurRaf) { cancelAnimationFrame(blurRaf); blurRaf = 0; }
    document.getElementById(STYLE_ID)?.remove();
    ssStop();
    window.__latexPanelMounted = false;
    window.__latexPanelCleanup = null;
  };
  window.__latexPanelCleanup = teardown;

  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
    #${PANEL_ID} {
      --lfp-sans: ${SANS_STACKS.default};
      --lfp-mono: ${MONO_STACKS.default};
      --lfp-accent: #8b7bff;
      --lfp-accent-soft: rgba(139, 123, 255, 0.2);
      --lfp-ink: #eceef2;
      --lfp-ink-soft: #9298a6;
      --lfp-btn-bg: rgba(255, 255, 255, 0.06);
      --lfp-line: rgba(255, 255, 255, 0.12);
      --lfp-btn-scale: 1;
      font-family: var(--lfp-sans);
      font-size: 16px;
      line-height: normal;
      letter-spacing: normal;
      font-weight: 400;
      font-synthesis: none;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      text-rendering: optimizeLegibility;
    }
    #${PANEL_ID}[data-theme="light"] {
      --lfp-accent: #4338ca;
      --lfp-accent-soft: rgba(67, 56, 202, 0.16);
      --lfp-ink: #111214;
      --lfp-ink-soft: #363940;
      --lfp-btn-bg: rgba(17, 18, 20, 0.08);
      --lfp-line: rgba(17, 18, 20, 0.22);
    }
    #${PANEL_ID}[data-theme-locked="true"][data-theme="dark"] {
      --lfp-ink: #ffffff;
      --lfp-ink-soft: #dce3ef;
      --lfp-line: rgba(255, 255, 255, 0.20);
    }
    #${PANEL_ID}[data-theme-locked="true"][data-theme="light"] {
      --lfp-ink: #07090e;
      --lfp-ink-soft: #1f2532;
      --lfp-line: rgba(17, 18, 20, 0.26);
    }
    #${PANEL_ID} .lfp-bar-btn {
      width: 24px;
      height: 24px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 50%;
      color: var(--lfp-ink);
      cursor: pointer;
      padding: 0;
      margin: 0;
      flex: 0 0 auto;
      transition: background 0.15s, color 0.15s, border-color 0.15s, transform 0.08s;
      box-sizing: border-box;
      box-shadow: none !important;
      text-shadow: none !important;
    }
    #${PANEL_ID} .lfp-bar-btn:not(.lfp-win-btn) {
      width: calc(24px * var(--lfp-btn-scale, 1));
      height: calc(24px * var(--lfp-btn-scale, 1));
    }
    #${PANEL_ID} .lfp-bar-btn:not(.lfp-win-btn) svg {
      width: calc(15px * var(--lfp-btn-scale, 1));
      height: calc(15px * var(--lfp-btn-scale, 1));
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-win-btn {
      border-radius: 4px;
    }
    #${PANEL_ID} .lfp-bar-btn:hover {
      background: var(--lfp-accent-soft);
      border-color: var(--lfp-accent);
      color: var(--lfp-accent);
    }
    #${PANEL_ID} .lfp-bar-btn:active {
      transform: scale(0.92);
    }
    #${PANEL_ID} .lfp-bar-btn:disabled {
      opacity: 0.42;
      filter: grayscale(1);
      cursor: not-allowed;
    }
    #${PANEL_ID} .lfp-bar-btn:disabled:hover,
    #${PANEL_ID} .lfp-bar-btn:disabled:active {
      background: transparent;
      border-color: transparent;
      color: var(--lfp-ink);
      transform: none;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-active {
      background: var(--lfp-accent);
      border-color: var(--lfp-accent);
      color: #ffffff;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-active:hover {
      filter: brightness(1.1);
      color: #ffffff;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn {
      position: relative;
      overflow: visible;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn.is-playing {
      background: var(--lfp-accent);
      border-color: var(--lfp-accent);
      color: #ffffff;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn.is-playing:hover {
      filter: brightness(1.1);
      color: #ffffff;
    }
    #${PANEL_ID} .lfp-music-eq {
      position: absolute;
      right: calc(2.5px * var(--lfp-btn-scale, 1));
      bottom: calc(2.5px * var(--lfp-btn-scale, 1));
      display: inline-flex;
      align-items: flex-end;
      gap: calc(1.5px * var(--lfp-btn-scale, 1));
      height: calc(7px * var(--lfp-btn-scale, 1));
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.16s ease;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn.is-playing .lfp-music-eq {
      opacity: 1;
    }
    #${PANEL_ID} .lfp-music-eq span {
      width: calc(2px * var(--lfp-btn-scale, 1));
      height: calc(3px * var(--lfp-btn-scale, 1));
      border-radius: 1px;
      background: #ffffff;
      transform-origin: bottom center;
      animation: lfpMusicEq 0.9s ease-in-out infinite alternate;
    }
    #${PANEL_ID} .lfp-music-eq span:nth-child(2) {
      height: calc(6px * var(--lfp-btn-scale, 1));
      animation-delay: 0.22s;
    }
    #${PANEL_ID} .lfp-music-eq span:nth-child(3) {
      height: calc(4px * var(--lfp-btn-scale, 1));
      animation-delay: 0.44s;
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn.is-waiting::after {
      content: "";
      position: absolute;
      top: calc(2.5px * var(--lfp-btn-scale, 1));
      right: calc(2.5px * var(--lfp-btn-scale, 1));
      width: calc(5px * var(--lfp-btn-scale, 1));
      height: calc(5px * var(--lfp-btn-scale, 1));
      border-radius: 50%;
      background: var(--lfp-accent);
      box-shadow: 0 0 6px rgba(139, 123, 255, 0.75);
    }
    #${PANEL_ID} .lfp-bar-btn.lfp-music-btn.lfp-active.is-waiting::after {
      background: #ffffff;
    }
    @keyframes lfpMusicEq {
      0% { transform: scaleY(0.45); }
      100% { transform: scaleY(1); }
    }
    #${PANEL_ID} .lfp-slider-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
      width: 62px;
      margin: 0 1px;
      flex: 0 0 auto;
    }
    #${PANEL_ID} .lfp-slider-tick {
      position: absolute;
      left: calc(6px + (100% - 12px) * 0.9);
      top: 50%;
      transform: translate(-50%, -50%);
      width: 2px;
      height: 9px;
      border-radius: 1px;
      background: var(--lfp-accent);
      opacity: 0.78;
      pointer-events: none;
      z-index: 0;
    }
    #${PANEL_ID} .lfp-slider {
      position: relative;
      z-index: 1;
      width: 100%;
      height: 4px;
      margin: 0;
      padding: 0;
      border: none;
      border-radius: 2px;
      background: var(--lfp-line);
      accent-color: var(--lfp-accent);
      cursor: pointer;
      outline: none;
      -webkit-appearance: none;
      appearance: none;
      flex: 0 0 auto;
      box-shadow: none !important;
    }
    #${PANEL_ID} .lfp-transp-val {
      font-family: var(--lfp-mono);
      font-size: 10px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      min-width: 28px;
      text-align: right;
      color: var(--lfp-ink-soft);
      flex: 0 0 auto;
      box-shadow: none !important;
      text-shadow: none !important;
    }
    #${PANEL_ID} .lfp-transp-val.at-magnet {
      color: var(--lfp-accent);
    }
    #${PANEL_ID} .lfp-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--lfp-accent);
      cursor: pointer;
      border: none;
      box-shadow: none !important;
    }
    #${PANEL_ID} .lfp-slider::-moz-range-thumb {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--lfp-accent);
      cursor: pointer;
      border: none;
      box-shadow: none !important;
    }
    #${PANEL_ID} .lfp-tut-bar-overlay {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: none;
      overflow: hidden;
      pointer-events: auto;
    }
    #${PANEL_ID} .lfp-tut-bar-overlay.active {
      display: block;
    }
    #${PANEL_ID} .lfp-tut-bar-overlay.is-full {
      background: rgba(8, 10, 18, 0.58);
    }
    #${PANEL_ID} .lfp-tut-spotlight {
      position: absolute;
      border-radius: 9px;
      border: 2px solid var(--lfp-accent);
      box-shadow:
        0 0 0 9999px rgba(8, 10, 18, 0.58),
        0 0 0 4px var(--lfp-accent-soft);
      pointer-events: none;
      display: none;
      box-sizing: border-box;
      transition: left 0.2s ease, top 0.2s ease, width 0.2s ease, height 0.2s ease;
    }
    #${PANEL_ID} .lfp-controls {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      justify-content: flex-start;
      gap: 3px;
      flex: 0 1 auto;
      min-width: 0;
      max-width: 100%;
      overflow-x: auto;
      overflow-y: hidden;
      scrollbar-width: none;
    }
    #${PANEL_ID} .lfp-controls::-webkit-scrollbar {
      display: none;
    }
  `;
    (document.head || document.documentElement).appendChild(st);
  }

  let theme = 'dark', transparency = 35, blurEnabled = true, blurLevel = 14, wallpaperActive = false, wallpaperEffectiveTheme = null, toolbarHidden = false, previewHidden = false, actionsHidden = false, headerBtnScale = 1;
  let sansFont = 'default', monoFont = 'default';
  let mathEngine = null, busytexFallbackEngine = null, forumOverrideEnabled = null;
  let initialStorageResolve = null;
  const initialStoragePromise = new Promise(r => { initialStorageResolve = r; });
  let minimized = false, fullscreen = false;
  let readerOpenedFs = false, readerModeActive = false, preFsGeo = null, dynamicMinH = 380;
  let isDraggingSlider = false;

  const normEngine = v => (v === 'katex' || v === 'classic' || v === 'latex' || v === 'cm' || v === 'busytex') ? v : null;
  const normFallback = v => (v === 'none' || v === 'classic' || v === 'latex' || v === 'katex' || v === 'cm') ? v : null;
  const getForumTargetWindow = () => {
    try {
      const tw = typeof window.__mgBmGetTargetWindow === 'function' ? window.__mgBmGetTargetWindow() : null;
      return tw && tw.document ? tw : window;
    } catch {
      return window;
    }
  };
  const forwardToInlineIframe = msg => {
    if (storageOnChanged) return;
    try {
      const targetWin = getForumTargetWindow();
      const inlineFrame = targetWin.document?.querySelector?.('#mathglass-inline-panel iframe');
      if (inlineFrame?.contentWindow && inlineFrame.contentWindow !== iframe.contentWindow) {
        inlineFrame.contentWindow.postMessage(msg, '*');
      }
    } catch { }
  };
  const applyHostForumEngine = nextEng => {
    const targetWin = getForumTargetWindow();
    try { targetWin.__mathglassOverrideEngine = nextEng; } catch { }
    try { targetWin.__mathglassSetForumEngine?.(nextEng); } catch { }
    forwardToInlineIframe({ type: M_ACTION, action: 'set-math-engine', engine: nextEng });
  };
  const applyHostBusytexFallback = nextFb => {
    const targetWin = getForumTargetWindow();
    try { targetWin.__mathglassOverrideBusytexFallback = nextFb; } catch { }
    try { targetWin.__mathglassSetForumBusytexFallback?.(nextFb); } catch { }
    forwardToInlineIframe({ type: M_ACTION, action: 'set-busytex-fallback', fallbackEngine: nextFb });
  };
  const applyHostForumOverride = async nextEnabled => {
    const on = nextEnabled !== false;
    const targetWin = getForumTargetWindow();
    try { targetWin.__mathglassOverrideEnabled = on; } catch { }
    try { targetWin.localStorage?.setItem?.('mg_forum_override_enabled', on ? '1' : '0'); } catch { }
    if (on && typeof targetWin.__mathglassSetForumOverrideEnabled !== 'function' && typeof targetWin.__mgEnsureForumOverride === 'function') {
      try { await targetWin.__mgEnsureForumOverride(); } catch { }
    }
    try { targetWin.__mathglassSetForumOverrideEnabled?.(on); } catch { }
    forwardToInlineIframe({ type: M_ACTION, action: 'set-forum-override', enabled: on });
  };

  const wrapper = document.createElement('div');
  wrapper.id = PANEL_ID;
  wrapper.setAttribute('data-theme', theme);
  const backdropLayer = document.createElement('div');
  Object.assign(backdropLayer.style, {
    position: 'absolute', inset: '0', borderRadius: 'inherit',
    pointerEvents: 'none', zIndex: '0', contain: 'strict', transform: 'translateZ(0)',
  });
  const handle = document.createElement('div');
  const controlsGroup = document.createElement('div');
  const getHandleH = () => Math.max(HANDLE_H, handle.offsetHeight || Math.round(HANDLE_H * headerBtnScale));
  const getMinW = () => {
    const cw = document.documentElement.clientWidth || window.innerWidth || 1280;
    const ctrlW = controlsGroup?.scrollWidth || 440;
    const titleReserve = cw >= 740 ? 110 : 0;
    return Math.min(cw - 16, Math.max(MIN_W, Math.ceil(ctrlW + 24 + titleReserve)));
  };
  const getDefaultGeo = () => {
    const cw = document.documentElement.clientWidth || window.innerWidth || 1280;
    const ch = document.documentElement.clientHeight || window.innerHeight || 800;
    const hh = getHandleH();
    const width = Math.max(getMinW(), Math.min(920, Math.round(cw * 0.72), cw - 24));
    const height = Math.max(Math.min(460, ch - hh - 16), Math.min(700, Math.round(ch * 0.85), ch - hh - 24));
    const left = Math.max(8, Math.round((cw - width) / 2));
    const top = Math.max(8, Math.round(Math.min(48, Math.max(8, (ch - height) / 2))));
    return { left, top, width, height };
  };
  let geo = getDefaultGeo();
  let savedHeight = geo.height;
  const clampGeo = g => {
    const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
    const hh = getHandleH();
    const minW = getMinW(), minH = Math.min(dynamicMinH, ch - hh - 16);
    g.width = Math.max(minW, Math.min(g.width, cw - 16));
    g.height = Math.max(minH, Math.min(g.height, ch - hh - 16));
    g.left = Math.max(0, Math.min(g.left, cw - g.width));
    g.top = Math.max(0, Math.min(g.top, ch - hh * 2));
    return g;
  };
  const iframe = document.createElement('iframe');
  iframe.setAttribute('allowtransparency', 'true');
  iframe.setAttribute('allow', 'clipboard-write; fullscreen');
  iframe.allowFullscreen = true;
  iframe.tabIndex = 0;
  iframe.src = runtimeApi.getURL(bridgeRuntime ? 'popup.html?mode=floating' : 'popup.html');
  const resizeHandle = document.createElement('div');

  const ICON = {
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    recent: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    notepad: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/>',
    transp: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" stroke="none" opacity="0.5"/>',
    blur: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
    preview: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    toolbar: '<rect x="3" y="3" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="17" width="18" height="4" rx="1"/>',
    actions: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="15" x2="21" y2="15"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    wallpaper: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    music: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    tutorial: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    min: '<path d="M3 7h8"/>',
    restore: '<rect x="3" y="3" width="8" height="8" rx="1"/>',
    close: '<path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/>',
    full: '<path d="M2 5V2h3M12 5V2H9M2 9v3h3M12 9v3H9"/>',
    exit: '<path d="M5 2v3H2M9 2v3h3M5 12v-3H2M9 12v-3h3"/>',
  };
  const svg = (p, size = 14, vb = 14) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

  const mkBarBtn = (icon, label, vb = 24, size = 15, isWin = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = isWin ? 'lfp-bar-btn lfp-win-btn' : 'lfp-bar-btn';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = svg(icon, size, vb);
    return b;
  };

  const btnSettings = mkBarBtn(ICON.settings, 'Ρυθμίσεις (Alt+S)');
  const btnRecent = mkBarBtn(ICON.recent, 'Πρόσφατα σύμβολα (Alt+R)');
  const btnNotepad = mkBarBtn(ICON.notepad, 'Σημειωματάριο phpBB (Alt+N)');
  const btnTransp = mkBarBtn(ICON.transp, 'Διαφάνεια (Alt+O)');
  const sliderWrap = document.createElement('span');
  sliderWrap.className = 'lfp-slider-wrap';
  const sliderTick = document.createElement('span');
  sliderTick.className = 'lfp-slider-tick';
  sliderTick.setAttribute('aria-hidden', 'true');
  const sliderTransp = document.createElement('input');
  sliderTransp.type = 'range';
  sliderTransp.className = 'lfp-slider';
  sliderTransp.min = '0';
  sliderTransp.max = '100';
  sliderTransp.step = '5';
  sliderTransp.value = '35';
  sliderTransp.title = 'Βαθμός Διαφάνειας (%) — βήμα 5%, μαγνήτης στο 90% (Alt+O εναλλαγή)';
  sliderWrap.append(sliderTick, sliderTransp);
  const transpVal = document.createElement('span');
  transpVal.className = 'lfp-transp-val';
  transpVal.textContent = '35%';

  const btnBlur = mkBarBtn(ICON.blur, 'Θόλωμα (Τζαμαρία) (Alt+B)');

  const btnPreview = mkBarBtn(ICON.preview, 'Απόκρυψη ζωντανής προεπισκόπησης (Alt+P)');
  const btnToolbar = mkBarBtn(ICON.toolbar, 'Απόκρυψη εργαλειοθήκης (Alt+K)');
  const btnActions = mkBarBtn(ICON.actions, 'Απόκρυψη μπάρας ενεργειών (Alt+Shift+A)');
  const btnTheme = mkBarBtn(ICON.sun, 'Εναλλαγή θέματος (Alt+T)');
  const btnWallpaper = mkBarBtn(ICON.wallpaper, 'Ταπετσαρία παρασκηνίου (Alt+Shift+W)');
  const btnMusic = mkBarBtn(ICON.music, 'Μουσική περιβάλλοντος (Alt+J)');
  btnMusic.classList.add('lfp-music-btn');
  const musicEq = document.createElement('span');
  musicEq.className = 'lfp-music-eq';
  musicEq.setAttribute('aria-hidden', 'true');
  musicEq.innerHTML = '<span></span><span></span><span></span>';
  btnMusic.appendChild(musicEq);
  const btnTutorial = mkBarBtn(ICON.tutorial, 'Οδηγός χρήσης (F1)');

  const divider = document.createElement('span');
  divider.style.cssText = 'width:1px;height:16px;background:var(--lfp-line);margin:0 2px;flex-shrink:0';

  const btnMin = mkBarBtn(ICON.min, 'Ελαχιστοποίηση', 14, 14, true);
  const btnFull = mkBarBtn(ICON.full, 'Μεγιστοποίηση (Alt / AltGr+Enter ή F11)', 14, 14, true);
  const btnClose = mkBarBtn(ICON.close, 'Κλείσιμο', 14, 14, true);

  Object.assign(wrapper.style, {
    position: 'fixed', zIndex: '2147483647', borderRadius: '10px',
    boxShadow: '0 12px 40px rgba(0,0,0,0.45)', overflow: 'hidden', display: 'flex', flexDirection: 'column',
    transition: 'height .18s ease, box-shadow .18s ease', userSelect: 'none'
  });
  Object.assign(handle.style, {
    position: 'relative', zIndex: '2', transform: 'translateZ(0)', minHeight: HANDLE_H + 'px', height: 'auto', flexShrink: '0', cursor: 'grab', display: 'flex', flexWrap: 'nowrap',
    alignItems: 'center', padding: '5px 6px 5px 10px', gap: '6px', fontSize: '12px', fontWeight: '700',
    fontFamily: 'var(--lfp-sans)', boxShadow: 'none', textShadow: 'none',
    touchAction: 'none', borderBottom: '1px solid rgba(128,128,128,0.18)', overflow: 'hidden', whiteSpace: 'nowrap',
    backdropFilter: 'none', webkitBackdropFilter: 'none'
  });

  const titleSpan = document.createElement('span');
  titleSpan.textContent = 'MathGlass';
  titleSpan.style.cssText = 'flex:1 1 0px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:none;font-size:12px;font-weight:700;letter-spacing:0.25px;color:var(--lfp-ink-soft);text-shadow:none;box-shadow:none';

  controlsGroup.className = 'lfp-controls';
  controlsGroup.append(
    btnSettings, btnRecent, btnNotepad, btnTransp, sliderWrap, transpVal, btnBlur,
    btnPreview, btnToolbar, btnActions, btnTheme, btnWallpaper, btnMusic, btnTutorial, divider, btnMin, btnFull, btnClose
  );
  const tutOverlay = document.createElement('div');
  tutOverlay.className = 'lfp-tut-bar-overlay';
  const tutSpotlight = document.createElement('div');
  tutSpotlight.className = 'lfp-tut-spotlight';
  tutOverlay.appendChild(tutSpotlight);
  handle.append(titleSpan, controlsGroup, tutOverlay);

  Object.assign(iframe.style, { position: 'relative', zIndex: '1', transform: 'translateZ(0)', flex: '1', width: '100%', border: 'none', display: 'block', background: 'transparent' });
  Object.assign(resizeHandle.style, {
    position: 'absolute', bottom: '0', right: '0', width: '16px', height: '16px',
    cursor: 'nwse-resize', zIndex: '10', touchAction: 'none'
  });
  resizeHandle.innerHTML = svg('<path d="M3 11L11 3M6 11L11 6M9 11L11 9"/>', 14, 14);
  wrapper.append(backdropLayer, handle, iframe, resizeHandle);
  document.body.appendChild(wrapper);
  geo = clampGeo(getDefaultGeo());
  savedHeight = geo.height;
  Object.assign(wrapper.style, { left: geo.left + 'px', top: geo.top + 'px', width: geo.width + 'px', height: geo.height + 'px' });
  try { iframe.focus({ preventScroll: true }); } catch { try { iframe.focus(); } catch { } }

  const updateResponsiveBar = () => {
    if (readerModeActive) return;
    const availForTitle = (wrapper.offsetWidth || geo.width) - (controlsGroup.scrollWidth || 0) - 24;
    titleSpan.style.display = availForTitle < 48 ? 'none' : '';
    requestAnimationFrame(() => {
      syncPanelAnchors();
      if (tutorialActive) syncTutorialHostHighlight(tutorialTargets, tutorialToken, true);
    });
  };
  const syncReaderHeaderVisibility = active => {
    const next = Boolean(active);
    readerModeActive = next;
    handle.style.display = next ? 'none' : 'flex';
    handle.setAttribute('aria-hidden', String(next));
    btnRecent.style.display = next ? 'none' : '';
    btnToolbar.style.display = next ? 'none' : '';
    btnActions.style.display = next ? 'none' : '';
    btnPreview.style.display = next ? 'none' : '';
    if (!next) updateResponsiveBar();
  };

  let initialFocusPending = true;
  let lastFocused = document.activeElement;
  add(document, 'focusin', e => {
    if (e.target === iframe || wrapper.contains(e.target)) return;
    lastFocused = e.target;
  }, true);
  add(document, 'pointerdown', e => {
    if (!wrapper.contains(e.target)) postToPanel({ type: M_ACTION, action: 'close-popups' });
  }, true);
  try {
    const targetDoc = getForumTargetWindow()?.document;
    if (targetDoc && targetDoc !== document) {
      add(targetDoc, 'pointerdown', () => {
        initialFocusPending = false;
        postToPanel({ type: M_ACTION, action: 'close-popups' });
      }, true);
    }
  } catch { }
  window.__latexGetLastFocused = () => lastFocused;

  const postToPanel = msg => {
    try { iframe.contentWindow?.postMessage(msg, '*'); } catch { }
  };
  const closeFloatingPanelForToggle = () => {
    try { iframe.contentWindow?.postMessage({ type: M_ACTION, action: 'music-handoff' }, '*'); } catch { }
    try { iframe.contentWindow?.postMessage({ type: M_SAVE }, '*'); } catch { }
    wrapper.id = '';
    wrapper.style.display = 'none';
    wrapper.style.pointerEvents = 'none';
    teardown();
    setTimeout(() => {
      try { wrapper.remove(); } catch { }
    }, 50);
  };
  const HOST_TUTORIAL_TARGET_MAP = {
    '#settings-toggle': btnSettings,
    '#recent-toggle': btnRecent,
    '#notepad-toggle': btnNotepad,
    '#transparency-toggle': btnTransp,
    '.transparency-group': [btnTransp, sliderWrap, transpVal],
    '#blur-toggle': btnBlur,
    '#preview-toggle': btnPreview,
    '#toolbar-toggle': btnToolbar,
    '#actions-toggle': btnActions,
    '#theme-toggle': btnTheme,
    '#wallpaper-toggle': btnWallpaper,
    '#music-toggle': btnMusic,
    '#tutorial-toggle': btnTutorial,
  };
  function syncTutorialHostHighlight(targets, token = tutorialToken, shouldPost = true) {
    if (!tutorialActive || minimized || readerModeActive) {
      tutOverlay.classList.remove('active', 'is-full');
      tutSpotlight.style.display = 'none';
      if (shouldPost) {
        postToPanel({ type: 'latex-panel-tutorial-host-rect', token, rect: null });
      }
      return;
    }
    const list = Array.isArray(targets) ? targets : [];
    let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
    let found = 0;
    for (const sel of list) {
      const mapped = HOST_TUTORIAL_TARGET_MAP[sel];
      if (!mapped) continue;
      const btns = Array.isArray(mapped) ? mapped : [mapped];
      for (const btn of btns) {
        if (!btn) continue;
        const cs = getComputedStyle(btn);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const r = btn.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        minL = Math.min(minL, r.left);
        minT = Math.min(minT, r.top);
        maxR = Math.max(maxR, r.right);
        maxB = Math.max(maxB, r.bottom);
        found++;
      }
    }
    tutOverlay.classList.add('active');
    if (found > 0) {
      const hRect = handle.getBoundingClientRect();
      const iRect = iframe.getBoundingClientRect();
      const pad = 3;
      const sLeft = Math.max(2, Math.min(minL - hRect.left - pad, hRect.width - 12));
      const sTop = Math.max(1, Math.min(minT - hRect.top - pad, hRect.height - 10));
      const sRight = Math.min(hRect.width - 2, Math.max(sLeft + 8, maxR - hRect.left + pad));
      const sBottom = Math.min(hRect.height - 1, Math.max(sTop + 8, maxB - hRect.top + pad));
      tutOverlay.classList.remove('is-full');
      tutSpotlight.style.display = 'block';
      tutSpotlight.style.left = Math.round(sLeft) + 'px';
      tutSpotlight.style.top = Math.round(sTop) + 'px';
      tutSpotlight.style.width = Math.round(sRight - sLeft) + 'px';
      tutSpotlight.style.height = Math.round(sBottom - sTop) + 'px';
      if (shouldPost) {
        postToPanel({
          type: 'latex-panel-tutorial-host-rect',
          token,
          rect: {
            left: (minL - pad) - iRect.left,
            top: (minT - pad) - iRect.top,
            right: (maxR + pad) - iRect.left,
            bottom: (maxB + pad) - iRect.top,
            width: (maxR - minL) + pad * 2,
            height: (maxB - minT) + pad * 2,
          },
        });
      }
    } else {
      tutSpotlight.style.display = 'none';
      tutOverlay.classList.add('is-full');
      if (shouldPost) {
        postToPanel({ type: 'latex-panel-tutorial-host-rect', token, rect: null });
      }
    }
  }
  const focusEditorInPanel = () => {
    try { iframe.focus({ preventScroll: true }); } catch { try { iframe.focus(); } catch { } }
    postToPanel({ type: M_ACTION, action: 'focus-editor' });
  };
  controlsGroup.addEventListener('mousedown', e => {
    if (e.target.closest('button')) e.preventDefault();
  });
  let suppressHostAltKeyup = false;
  add(window, 'keydown', e => {
    const ae = document.activeElement;
    const inPanel = wrapper.contains(ae) || ae === iframe;
    const inExternalFrame = Boolean(ae && ae.tagName === 'IFRAME' && ae !== iframe);
    let effectiveAe = ae;
    if (inExternalFrame) {
      try {
        if (ae.contentDocument?.activeElement) effectiveAe = ae.contentDocument.activeElement;
      } catch { }
    }
    const onBarePage = !minimized && !inExternalFrame && (!ae || ae === document.body || ae === document.documentElement);
    const isMod = e.ctrlKey || e.metaKey;
    const isAltGr = Boolean(e.getModifierState?.('AltGraph') || (e.ctrlKey && e.altKey));
    const keyLower = typeof e.key === 'string' ? e.key.toLowerCase() : '';
    const isToggleShortcut = isMod && e.shiftKey && !e.altKey && !isAltGr && (e.code === 'KeyY' || keyLower === 'y' || keyLower === 'υ');
    if (isToggleShortcut) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      if (!e.repeat && Date.now() - mountedAt > 250) closeFloatingPanelForToggle();
      return;
    }
    const isPanelAlt = e.altKey && !isMod && !e.shiftKey && /^(Key[NCTOBKPSRMELFXGIHAVQUYZJ]|Digit[0-9]|Slash|Equal|Minus|NumpadAdd|NumpadSubtract|Numpad[0-9])$/.test(e.code);
    const isPanelAltShift = e.altKey && !isMod && e.shiftKey && /^(Key[ABCHSIGEDLPWJ]|Backspace|Equal|Minus|NumpadAdd|NumpadSubtract|Digit0|Numpad0)$/.test(e.code);
    const isPanelCtrl = inPanel && isMod && !e.altKey && (e.key === 'Enter' || /^(Key[BFIKU]|Backslash)$/.test(e.code) || (e.shiftKey && /^(Key[FX]|Digit[78])$/.test(e.code)));
    const isPanelEsc = inPanel && e.key === 'Escape';
    const isPanelF1 = inPanel && !isMod && !e.altKey && !e.shiftKey && e.code === 'F1';
    const isHostEditable = Boolean(effectiveAe && (
      effectiveAe.tagName === 'INPUT' ||
      effectiveAe.tagName === 'TEXTAREA' ||
      effectiveAe.tagName === 'SELECT' ||
      effectiveAe.isContentEditable
    ));
    const isPanelF11 = inPanel && !isMod && !e.altKey && !e.shiftKey && e.code === 'F11';
    const isAltGrEnter = Boolean(e.getModifierState?.('AltGraph') || (e.altKey && e.ctrlKey && !e.metaKey));
    const isPanelAltEnter = (inPanel || (!minimized && !inExternalFrame && !isHostEditable)) &&
      !e.metaKey && !e.shiftKey &&
      ((e.altKey && !e.ctrlKey) || isAltGrEnter) &&
      (e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter');
    const isTutorialNav = tutorialActive && inPanel && !isMod && !e.altKey && !e.shiftKey && /^(ArrowLeft|ArrowRight)$/.test(e.code);
    if (isPanelF11 || isPanelAltEnter) {
      e.preventDefault();
      e.stopPropagation();
      if (e.altKey || isAltGrEnter) suppressHostAltKeyup = true;
      btnFull.click();
      return;
    }
    if ((inPanel || (onBarePage && (isPanelAlt || isPanelAltShift))) && (isPanelAlt || isPanelAltShift || isPanelCtrl || isPanelEsc || isPanelF1 || isTutorialNav)) {
      e.preventDefault();
      e.stopPropagation();
      if (e.altKey) suppressHostAltKeyup = true;
      postToPanel({
        type: M_ACTION,
        action: 'run-shortcut',
        key: e.key,
        code: e.code,
        altKey: e.altKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        settingsLeft: anchorLeftFor(btnSettings),
        recentLeft: anchorLeftFor(btnRecent),
        wallpaperLeft: anchorLeftFor(btnWallpaper),
        musicLeft: anchorLeftFor(btnMusic),
      });
      if (!tutorialActive && !isPanelF1) requestAnimationFrame(focusEditorInPanel);
    }
  }, true);
  add(window, 'keyup', e => {
    if (suppressHostAltKeyup && (e.key === 'Alt' || e.key === 'AltGraph' || !e.altKey)) {
      e.preventDefault();
      e.stopPropagation();
      suppressHostAltKeyup = false;
      focusEditorInPanel();
    }
  }, true);

  let lastAdaptivePolarity = null;
  let pixelSamplerActive = false;
  let pixelUnavailable = false;
  let lastPixelPolarityAt = 0;
  let themeLockedSince = 0;
  let lastPostedRectKey = '';
  let domPendingPolarity = null;
  let domPendingStreak = 0;
  let lastDomSwitchAt = 0;
  let colorProbe = null;
  let colorCanvasCtx = null;
  const parseCssColor = str => {
    if (!str || str === 'none' || str === 'transparent') return null;
    let m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(str);
    if (!m && typeof document !== 'undefined' && document.body) {
      if (!colorProbe) {
        colorProbe = document.createElement('span');
        colorProbe.style.cssText = 'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none';
        document.body.appendChild(colorProbe);
      }
      colorProbe.style.color = '';
      colorProbe.style.color = str;
      const computed = getComputedStyle(colorProbe).color;
      m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i.exec(computed || '');
      if (!m && computed && computed !== 'transparent') {
        try {
          if (!colorCanvasCtx) {
            const c = document.createElement('canvas');
            c.width = 1;
            c.height = 1;
            colorCanvasCtx = c.getContext('2d', { willReadFrequently: true });
          }
          if (colorCanvasCtx) {
            colorCanvasCtx.clearRect(0, 0, 1, 1);
            colorCanvasCtx.fillStyle = 'rgba(0,0,0,0)';
            colorCanvasCtx.fillStyle = computed;
            colorCanvasCtx.fillRect(0, 0, 1, 1);
            const px = colorCanvasCtx.getImageData(0, 0, 1, 1).data;
            return [px[0], px[1], px[2], px[3] / 255];
          }
        } catch { }
      }
    }
    if (!m) return null;
    const a = m[4] === undefined ? 1 : Number(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), Number.isFinite(a) ? a : 1];
  };
  const parseGradientFallback = bgImg => {
    if (!bgImg || bgImg === 'none' || !bgImg.includes('gradient(')) return null;
    const matches = bgImg.match(/rgba?\([^)]+\)|#[0-9a-fA-F]{3,8}|oklch\([^)]+\)|oklab\([^)]+\)|hsl[a]?\([^)]+\)/g);
    if (!matches || !matches.length) return null;
    const cols = matches.map(parseCssColor).filter(c => c && c[3] > 0.08);
    if (!cols.length) return null;
    const n = cols.length;
    return [
      cols.reduce((s, c) => s + c[0], 0) / n,
      cols.reduce((s, c) => s + c[1], 0) / n,
      cols.reduce((s, c) => s + c[2], 0) / n,
      cols.reduce((s, c) => s + c[3], 0) / n,
    ];
  };
  const isCanvasDark = () => {
    const cs = `${getComputedStyle(document.documentElement).colorScheme || ''} ${getComputedStyle(document.body || document.documentElement).colorScheme || ''}`;
    if (cs.includes('only dark') || (/\bdark\b/.test(cs) && !/\blight\b/.test(cs))) return true;
    if (cs.includes('dark') && window.matchMedia?.('(prefers-color-scheme: dark)').matches) return true;
    return false;
  };
  const sampleHostPointRgb = (x, y) => {
    const stack = document.elementsFromPoint ? document.elementsFromPoint(x, y) : [];
    const layers = [];
    for (const el of stack) {
      if (!el || el === wrapper || wrapper.contains(el) || el === colorProbe) continue;
      const cs = getComputedStyle(el);
      const op = Math.max(0, Math.min(1, parseFloat(cs.opacity ?? '1') || 1));
      if (op <= 0.02) continue;
      const rgba = parseCssColor(cs.backgroundColor) || parseGradientFallback(cs.backgroundImage);
      if (rgba && rgba[3] * op > 0.02) {
        const effA = rgba[3] * op;
        layers.push([rgba[0], rgba[1], rgba[2], effA]);
        if (effA >= 0.98) break;
      }
    }
    const base = isCanvasDark() ? [18, 18, 18] : [255, 255, 255];
    let r = base[0], g = base[1], b = base[2];
    for (let i = layers.length - 1; i >= 0; i--) {
      const [lr, lg, lb, la] = layers[i];
      r = la * lr + (1 - la) * r;
      g = la * lg + (1 - la) * g;
      b = la * lb + (1 - la) * b;
    }
    return [r, g, b];
  };
  const postHostRect = (rect, force = false) => {
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const key = rect
      ? `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)},${vw},${vh},${minimized ? 1 : 0}`
      : `null,${minimized ? 1 : 0}`;
    if (!force && key === lastPostedRectKey) return;
    lastPostedRectKey = key;
    postToPanel({
      type: 'latex-panel-host-rect',
      minimized,
      rect: rect ? {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        vw,
        vh,
      } : null,
    });
  };
  const sampleHostBackground = (forceEmit = false) => {
    if (transparency < 90) {
      if (lastAdaptivePolarity !== null || pixelSamplerActive || forceEmit) {
        lastAdaptivePolarity = null;
        pixelSamplerActive = false;
        pixelUnavailable = false;
        lastPixelPolarityAt = 0;
        themeLockedSince = 0;
        lastPostedRectKey = '';
        domPendingPolarity = null;
        domPendingStreak = 0;
        postToPanel({ type: 'latex-panel-bg-luminance', active: false, polarity: null, source: 'dom' });
        applyLook(true);
      }
      return;
    }
    if (minimized || document.hidden) return;
    const rect = wrapper.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 60) return;
    if (!themeLockedSince) themeLockedSince = Date.now();
    postHostRect(rect, forceEmit);

    const now = Date.now();
    // Pixel sampler (captureVisibleTab) is authoritative; never let DOM heuristics fight it.
    if (pixelSamplerActive && now - lastPixelPolarityAt < 10000) return;

    const lums = [];
    for (let r = 0; r < 3; r++) {
      const py = Math.min(window.innerHeight - 2, Math.max(2, Math.round(rect.top + rect.height * (0.28 + r * 0.22))));
      for (let c = 0; c < 3; c++) {
        const px = Math.min(window.innerWidth - 2, Math.max(2, Math.round(rect.left + rect.width * (0.2 + c * 0.3))));
        const [cr, cg, cb] = sampleHostPointRgb(px, py);
        lums.push((0.2126 * cr + 0.7152 * cg + 0.0722 * cb) / 255);
      }
    }
    lums.sort((a, b) => a - b);
    const lum = lums[Math.floor(lums.length / 2)];
    let polarity = lastAdaptivePolarity;
    if (!polarity) {
      polarity = lum >= 0.5 ? 'dark' : 'light';
      lastDomSwitchAt = now;
    } else {
      let candidate = polarity;
      if (polarity === 'light' && lum >= 0.58) candidate = 'dark';
      else if (polarity === 'dark' && lum <= 0.42) candidate = 'light';
      if (candidate !== polarity) {
        polarity = candidate;
        domPendingPolarity = null;
        domPendingStreak = 0;
        lastDomSwitchAt = now;
      }
    }
    if (polarity !== lastAdaptivePolarity || forceEmit) {
      lastAdaptivePolarity = polarity;
      postToPanel({ type: 'latex-panel-bg-luminance', active: true, polarity, luminance: lum, source: 'dom' });
      applyLook(true);
    }
  };
  const syncSamplerTimer = (forceEmit = false) => {
    if (transparency >= 90 && !minimized) {
      if (!themeLockedSince) themeLockedSince = Date.now();
      sampleHostBackground(forceEmit);
      if (!lumTimer) lumTimer = setInterval(() => sampleHostBackground(false), 110);
    } else {
      if (lumTimer) { clearInterval(lumTimer); lumTimer = null; }
      sampleHostBackground(forceEmit);
    }
  };
  let lastScrollSampleAt = 0;
  let scrollSampleTimer = 0;
  add(window, 'scroll', () => {
    if (transparency < 90 || minimized) return;
    const now = Date.now();
    if (now - lastScrollSampleAt >= 120) {
      lastScrollSampleAt = now;
      requestAnimationFrame(() => {
        sampleHostBackground(false);
        postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
      });
    } else if (!scrollSampleTimer) {
      scrollSampleTimer = setTimeout(() => {
        scrollSampleTimer = 0;
        lastScrollSampleAt = Date.now();
        if (transparency >= 90 && !minimized) {
          sampleHostBackground(false);
          postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
        }
      }, 120);
    }
  }, { passive: true });

  const COLORS = {
    dark: { bg: '31,34,42', handleRgb: '19,21,27', solidBg: '#15161b', solidHandle: '#13151b' },
    light: { bg: '226,228,232', handleRgb: '224,227,232', solidBg: '#cfd1d5', solidHandle: '#e3e6eb' },
  };
  const isTransparencyLocked = () => transparency >= 90;
  const isThemeLocked = () => transparency >= 90 || wallpaperActive;
  const getEffectiveTheme = () => {
    if (isTransparencyLocked() && (lastAdaptivePolarity === 'dark' || lastAdaptivePolarity === 'light')) {
      return lastAdaptivePolarity === 'dark' ? 'light' : 'dark';
    }
    if (!isTransparencyLocked() && wallpaperActive && (wallpaperEffectiveTheme === 'light' || wallpaperEffectiveTheme === 'dark')) {
      return wallpaperEffectiveTheme;
    }
    return theme;
  };
  const applyPanelFonts = () => {
    const sKey = Object.prototype.hasOwnProperty.call(SANS_STACKS, sansFont) ? sansFont : 'default';
    const normMono = (monoFont === 'jetbrains' || monoFont === 'consolas') ? 'default' : monoFont;
    const mKey = Object.prototype.hasOwnProperty.call(MONO_STACKS, normMono) ? normMono : 'default';
    wrapper.style.setProperty('--lfp-sans', SANS_STACKS[sKey]);
    wrapper.style.setProperty('--lfp-mono', MONO_STACKS[mKey]);
  };
  let lastThemeIconName = '';
  let lastAppliedBlurVal = '';
  let drag = null;
  let rs = null;

  function computeEffectiveBlurVal() {
    if (minimized || transparency <= 0 || !blurEnabled) return 'none';
    const clampedBlur = Math.max(0, Math.min(28, Math.round(Number(blurLevel) ?? 14)));
    if (clampedBlur <= 0) return 'none';
    if (drag || rs) {
      return `blur(${Math.min(clampedBlur, 8)}px)`;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const maxSafe = fullscreen ? 16 : (dpr >= 1.75 ? 18 : 22);
    return `blur(${Math.min(clampedBlur, maxSafe)}px)`;
  }

  function commitBackdropBlur() {
    blurRaf = 0;
    const blurVal = computeEffectiveBlurVal();
    if (blurVal === lastAppliedBlurVal) return;
    lastAppliedBlurVal = blurVal;
    backdropLayer.style.backdropFilter = blurVal;
    backdropLayer.style.webkitBackdropFilter = blurVal;
  }

  function applyBackdropBlur(immediate = false) {
    if (immediate) {
      if (blurRaf) {
        cancelAnimationFrame(blurRaf);
        blurRaf = 0;
      }
      commitBackdropBlur();
    } else if (!blurRaf) {
      blurRaf = requestAnimationFrame(commitBackdropBlur);
    }
  }

  function applyLook(skipSamplerSync = false, skipLayout = false) {
    const effectiveTheme = getEffectiveTheme();
    const transpLocked = isTransparencyLocked();
    const themeLocked = isThemeLocked();
    wrapper.setAttribute('data-theme', effectiveTheme);
    wrapper.setAttribute('data-theme-locked', themeLocked ? 'true' : 'false');
    const c = COLORS[effectiveTheme] || COLORS.dark;
    const isTransp = transparency > 0;
    if (isTransp) {
      wrapper.style.background = 'transparent';
      wrapper.style.boxShadow = 'none';
    } else {
      wrapper.style.background = c.solidBg;
      wrapper.style.boxShadow = '0 12px 40px rgba(0,0,0,0.45)';
    }
    applyBackdropBlur(true);
    handle.style.boxShadow = 'none';
    handle.style.textShadow = 'none';
    if (transpLocked) {
      const headerAlpha = Math.max(0, Math.min(1, Number((1 - transparency / 100).toFixed(2))));
      handle.style.background = `rgba(${c.handleRgb}, ${headerAlpha})`;
      handle.style.borderBottom = effectiveTheme === 'light'
        ? '1px solid rgba(17, 18, 20, 0.22)'
        : '1px solid rgba(255, 255, 255, 0.16)';
    } else {
      handle.style.background = c.solidHandle;
      handle.style.borderBottom = effectiveTheme === 'light' ? '1px solid #c7ccd4' : '1px solid #2a2e38';
    }
    handle.style.color = effectiveTheme === 'light' ? '#111318' : '#f1f4f9';
    const nextIconName = effectiveTheme === 'light' ? 'moon' : 'sun';
    if (nextIconName !== lastThemeIconName) {
      lastThemeIconName = nextIconName;
      btnTheme.innerHTML = svg(nextIconName === 'moon' ? ICON.moon : ICON.sun, 15, 24);
    }
    btnTheme.style.display = '';
    btnTheme.disabled = themeLocked;
    btnTheme.setAttribute('aria-hidden', 'false');
    btnTheme.setAttribute('aria-disabled', String(themeLocked));
    if (!themeLocked) {
      btnTheme.title = 'Εναλλαγή θέματος (Alt+T)';
    } else if (wallpaperActive && !transpLocked) {
      btnTheme.title = 'Εναλλαγή θέματος — Κλειδωμένο (αυτόματο θέμα από την ταπετσαρία)';
    } else {
      btnTheme.title = 'Εναλλαγή θέματος — Κλειδωμένο (αυτόματο θέμα στο 90%–100%)';
    }
    if (!skipLayout) updateResponsiveBar();
    if (!skipSamplerSync) syncSamplerTimer();
  }

  function syncBarStates() {
    btnTransp.classList.toggle('lfp-active', transparency > 0);
    const trLabel = (transparency > 0 ? 'Αδιαφάνεια' : 'Διαφάνεια') + ' (Alt+O)';
    btnTransp.title = trLabel;
    btnTransp.setAttribute('aria-label', trLabel);
    if (Number(sliderTransp.value) !== transparency) sliderTransp.value = String(transparency);
    transpVal.textContent = transparency + '%';
    transpVal.classList.toggle('at-magnet', transparency === 90);
    sliderTransp.title = `Βαθμός Διαφάνειας: ${transparency}%${transparency === 90 ? ' (Μαγνήτης 90%)' : ' (μαγνήτης στο 90%)'} — Alt+O εναλλαγή`;

    btnBlur.classList.toggle('lfp-active', blurEnabled);
    btnBlur.title = blurEnabled
      ? 'Θόλωμα (Τζαμαρία): ΕΝΕΡΓΟ — Κλικ για απενεργοποίηση (Alt+B)'
      : 'Θόλωμα (Τζαμαρία): ΑΝΕΝΕΡΓΟ — Κλικ για ενεργοποίηση (Alt+B)';

    btnToolbar.classList.toggle('lfp-active', toolbarHidden);
    const tbLabel = (toolbarHidden ? 'Εμφάνιση εργαλειοθήκης' : 'Απόκρυψη εργαλειοθήκης') + ' (Alt+K)';
    btnToolbar.title = tbLabel;
    btnToolbar.setAttribute('aria-label', tbLabel);

    btnPreview.classList.toggle('lfp-active', previewHidden);
    const pvLabel = (previewHidden ? 'Εμφάνιση ζωντανής προεπισκόπησης' : 'Απόκρυψη ζωντανής προεπισκόπησης') + ' (Alt+P)';
    btnPreview.title = pvLabel;
    btnPreview.setAttribute('aria-label', pvLabel);

    btnActions.classList.toggle('lfp-active', actionsHidden);
    const actLabel = (actionsHidden ? 'Εμφάνιση μπάρας ενεργειών' : 'Απόκρυψη μπάρας ενεργειών') + ' (Alt+Shift+A)';
    btnActions.title = actLabel;
    btnActions.setAttribute('aria-label', actLabel);
  }

  function syncPanelAnchors() {
    if (minimized) return;
    postToPanel({
      type: M_ACTION,
      action: 'set-panel-anchors',
      settingsLeft: anchorLeftFor(btnSettings),
      recentLeft: anchorLeftFor(btnRecent),
      wallpaperLeft: anchorLeftFor(btnWallpaper),
      musicLeft: anchorLeftFor(btnMusic),
    });
  }

  function applyHeaderBtnScale(s) {
    const v = Number(s);
    headerBtnScale = Number.isFinite(v) ? Math.max(0.8, Math.min(2.2, v)) : 1;
    wrapper.style.setProperty('--lfp-btn-scale', String(headerBtnScale));
    if (minimized) {
      wrapper.style.height = getHandleH() + 'px';
    }
    requestAnimationFrame(() => {
      if (!fullscreen) {
        const minW = getMinW();
        if (wrapper.offsetWidth < minW) {
          wrapper.style.width = minW + 'px';
        }
      }
      updateResponsiveBar();
    });
  }

  function syncAllToIframe() {
    postToPanel({ type: M_ACTION, action: 'set-transparency', level: transparency });
    postToPanel({ type: M_ACTION, action: 'set-theme', theme });
    postToPanel({ type: M_ACTION, action: 'set-blur-level', level: blurLevel });
    postToPanel({ type: M_ACTION, action: 'set-blur', enabled: blurEnabled });
    postToPanel({ type: M_ACTION, action: 'set-toolbar-hidden', hidden: toolbarHidden });
    postToPanel({ type: M_ACTION, action: 'set-preview-hidden', hidden: previewHidden });
    postToPanel({ type: M_ACTION, action: 'set-actions-hidden', hidden: actionsHidden });
    if (!storageOnChanged) {
      if (mathEngine) postToPanel({ type: M_ACTION, action: 'set-math-engine', engine: mathEngine });
      if (busytexFallbackEngine) postToPanel({ type: M_ACTION, action: 'set-busytex-fallback', fallbackEngine: busytexFallbackEngine });
      if (typeof forumOverrideEnabled === 'boolean') postToPanel({ type: M_ACTION, action: 'set-forum-override', enabled: forumOverrideEnabled });
    }
    syncPanelAnchors();
    lastAdaptivePolarity = null;
    syncSamplerTimer(true);
  }

  applyPanelFonts();
  applyLook();
  syncBarStates();

  try {
    if (!storageLocal?.get) {
      initialStorageResolve?.();
    } else {
      storageLocal.get([K_GEOM, K_THEME, K_TRANSP, K_BLUR, K_BLUR_LVL, K_TB_HIDDEN, K_PV_HIDDEN, K_ACT_HIDDEN, K_HDR_SCALE, K_HDR_AUTO, K_SANS_FONT, K_MONO_FONT, K_MATH_ENGINE, K_BUSYTEX_FALLBACK, K_FORUM_OVERRIDE], res => {
        res = res || {};
        if (res[K_GEOM]) Object.assign(geo, res[K_GEOM]);
        theme = res[K_THEME] === 'light' ? 'light' : 'dark';
        transparency = typeof res[K_TRANSP] === 'number' ? Math.max(0, Math.min(100, res[K_TRANSP])) : 35;
        blurEnabled = res[K_BLUR] === false ? false : true;
        blurLevel = typeof res[K_BLUR_LVL] === 'number' ? Math.max(0, Math.min(28, Math.round(res[K_BLUR_LVL]))) : 14;
        toolbarHidden = Boolean(res[K_TB_HIDDEN]);
        previewHidden = Boolean(res[K_PV_HIDDEN]);
        actionsHidden = Boolean(res[K_ACT_HIDDEN]);
        if (typeof res[K_SANS_FONT] === 'string') sansFont = res[K_SANS_FONT];
        if (typeof res[K_MONO_FONT] === 'string') monoFont = res[K_MONO_FONT];
        if (normEngine(res[K_MATH_ENGINE])) mathEngine = normEngine(res[K_MATH_ENGINE]);
        if (normFallback(res[K_BUSYTEX_FALLBACK])) busytexFallbackEngine = normFallback(res[K_BUSYTEX_FALLBACK]);
        if (typeof res[K_FORUM_OVERRIDE] === 'boolean') forumOverrideEnabled = res[K_FORUM_OVERRIDE];
        applyPanelFonts();
        if (res[K_HDR_AUTO] === false && typeof res[K_HDR_SCALE] === 'number') {
          applyHeaderBtnScale(res[K_HDR_SCALE]);
        }
        clampGeo(geo);
        Object.assign(wrapper.style, { left: geo.left + 'px', top: geo.top + 'px', width: geo.width + 'px', height: geo.height + 'px' });
        savedHeight = geo.height;
        updateResponsiveBar();
        applyLook();
        syncBarStates();
        initialStorageResolve?.();
        syncAllToIframe();
      });
    }
    if (storageOnChanged) {
      const h = (changes, area) => {
        if (area !== 'local') return;
        let changedLook = false;
        if (changes[K_THEME]) { theme = changes[K_THEME].newValue === 'light' ? 'light' : 'dark'; changedLook = true; }
        if (changes[K_TRANSP]) {
          transparency = typeof changes[K_TRANSP].newValue === 'number'
            ? Math.max(0, Math.min(100, changes[K_TRANSP].newValue))
            : 35;
          changedLook = true;
        }
        if (changes[K_BLUR]) { blurEnabled = changes[K_BLUR].newValue === false ? false : true; changedLook = true; }
        if (changes[K_BLUR_LVL] && typeof changes[K_BLUR_LVL].newValue === 'number') {
          blurLevel = Math.max(0, Math.min(28, Math.round(changes[K_BLUR_LVL].newValue)));
          changedLook = true;
        }
        if (changes[K_TB_HIDDEN]) toolbarHidden = Boolean(changes[K_TB_HIDDEN].newValue);
        if (changes[K_PV_HIDDEN]) previewHidden = Boolean(changes[K_PV_HIDDEN].newValue);
        if (changes[K_ACT_HIDDEN]) actionsHidden = Boolean(changes[K_ACT_HIDDEN].newValue);
        if (changes[K_SANS_FONT]) { sansFont = changes[K_SANS_FONT].newValue || 'default'; applyPanelFonts(); }
        if (changes[K_MONO_FONT]) { monoFont = changes[K_MONO_FONT].newValue || 'default'; applyPanelFonts(); }
        if (changes[K_HDR_SCALE] && typeof changes[K_HDR_SCALE].newValue === 'number') {
          applyHeaderBtnScale(changes[K_HDR_SCALE].newValue);
        }
        if (changes[K_MATH_ENGINE] && normEngine(changes[K_MATH_ENGINE].newValue)) {
          mathEngine = normEngine(changes[K_MATH_ENGINE].newValue);
        }
        if (changes[K_BUSYTEX_FALLBACK] && normFallback(changes[K_BUSYTEX_FALLBACK].newValue)) {
          busytexFallbackEngine = normFallback(changes[K_BUSYTEX_FALLBACK].newValue);
        }
        if (changes[K_FORUM_OVERRIDE] && typeof changes[K_FORUM_OVERRIDE].newValue === 'boolean') {
          forumOverrideEnabled = changes[K_FORUM_OVERRIDE].newValue;
        }
        if (changedLook) applyLook();
        syncBarStates();
      };
      storageOnChanged.addListener(h);
      storageUnsub = () => storageOnChanged.removeListener(h);
    }
  } catch {
    initialStorageResolve?.();
  }

  setTimeout(() => { initialFocusPending = false; }, 900);
  add(window, 'blur', () => { initialFocusPending = false; });
  add(document, 'pointerdown', e => {
    if (!wrapper.contains(e.target)) initialFocusPending = false;
  }, true);
  add(window, 'keyup', e => {
    if (!initialFocusPending) return;
    if (e.code === 'KeyY' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') {
      requestAnimationFrame(focusEditorInPanel);
    }
  }, true);
  iframe.addEventListener('load', () => {
    syncAllToIframe();
    focusEditorInPanel();
    if (initialFocusPending) {
      setTimeout(() => { if (initialFocusPending) focusEditorInPanel(); }, 60);
      setTimeout(() => { if (initialFocusPending) focusEditorInPanel(); }, 180);
      setTimeout(() => { if (initialFocusPending) focusEditorInPanel(); }, 340);
    }
  });

  const ensureUnminimized = () => { if (minimized) btnMin.click(); };
  const anchorLeftFor = btn => Math.round(btn.getBoundingClientRect().left - iframe.getBoundingClientRect().left);

  btnSettings.addEventListener('click', e => { e.stopPropagation(); ensureUnminimized(); postToPanel({ type: M_ACTION, action: 'toggle-settings', anchorLeft: anchorLeftFor(btnSettings) }); });
  btnRecent.addEventListener('click', e => { e.stopPropagation(); ensureUnminimized(); postToPanel({ type: M_ACTION, action: 'toggle-recent', anchorLeft: anchorLeftFor(btnRecent) }); });
  btnNotepad.addEventListener('click', e => { e.stopPropagation(); ensureUnminimized(); postToPanel({ type: M_ACTION, action: 'toggle-notepad' }); requestAnimationFrame(focusEditorInPanel); });
  btnWallpaper.addEventListener('click', e => { e.stopPropagation(); ensureUnminimized(); postToPanel({ type: M_ACTION, action: 'toggle-wallpaper', anchorLeft: anchorLeftFor(btnWallpaper) }); });
  btnMusic.addEventListener('click', e => { e.stopPropagation(); ensureUnminimized(); postToPanel({ type: M_ACTION, action: 'toggle-music', anchorLeft: anchorLeftFor(btnMusic) }); });

  const snapTransparency = raw => {
    const v = Math.max(0, Math.min(100, Math.round(Number(raw) || 0)));
    return v >= 88 && v <= 96 ? 90 : v;
  };

  const applyTransp = (lvl, persistLevel) => {
    transparency = Math.max(0, Math.min(100, Math.round(Number(lvl) || 0)));
    postToPanel({ type: M_ACTION, action: 'set-transparency', level: transparency });
    applyLook(false, !persistLevel); syncBarStates();
    if (persistLevel) { try { storageLocal?.set({ [K_TRANSP]: transparency }); } catch { } }
  };

  const releaseSliderDrag = () => {
    if (!isDraggingSlider) return;
    isDraggingSlider = false;
    applyLook();
  };
  const startSliderDrag = () => {
    isDraggingSlider = true;
    for (const ev of ['pointerup', 'mouseup', 'pointercancel', 'blur']) {
      window.addEventListener(ev, releaseSliderDrag, { once: true, capture: true });
    }
  };
  btnTransp.addEventListener('click', e => {
    e.stopPropagation();
    isDraggingSlider = false;
    applyTransp(transparency > 0 ? 0 : 35, true);
    requestAnimationFrame(focusEditorInPanel);
  });
  sliderTransp.addEventListener('pointerdown', e => { e.stopPropagation(); startSliderDrag(); });
  sliderTransp.addEventListener('mousedown', e => { e.stopPropagation(); startSliderDrag(); });
  sliderTransp.addEventListener('input', e => {
    e.stopPropagation();
    const snapped = snapTransparency(sliderTransp.value);
    sliderTransp.value = String(snapped);
    applyTransp(snapped, false);
  });
  sliderTransp.addEventListener('change', e => {
    e.stopPropagation();
    isDraggingSlider = false;
    const snapped = snapTransparency(sliderTransp.value);
    sliderTransp.value = String(snapped);
    applyTransp(snapped, true);
    requestAnimationFrame(focusEditorInPanel);
  });
  sliderTransp.addEventListener('keydown', e => {
    isDraggingSlider = false;
    if (transparency === 90) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        applyTransp(100, true);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        applyTransp(85, true);
      }
    }
  });

  btnBlur.addEventListener('click', e => {
    e.stopPropagation();
    blurEnabled = !blurEnabled;
    if (blurEnabled && blurLevel === 0) {
      blurLevel = 14;
      try { storageLocal?.set({ [K_BLUR_LVL]: blurLevel }); } catch { }
      postToPanel({ type: M_ACTION, action: 'set-blur-level', level: blurLevel });
    }
    if (blurEnabled && !wallpaperActive && transparency === 0) applyTransp(40, true);
    else applyLook();
    syncBarStates();
    try { storageLocal?.set({ [K_BLUR]: blurEnabled }); } catch { }
    postToPanel({ type: M_ACTION, action: 'set-blur', enabled: blurEnabled });
    requestAnimationFrame(focusEditorInPanel);
  });

  btnPreview.addEventListener('click', e => {
    e.stopPropagation(); previewHidden = !previewHidden; syncBarStates();
    try { storageLocal?.set({ [K_PV_HIDDEN]: previewHidden }); } catch { }
    postToPanel({ type: M_ACTION, action: 'set-preview-hidden', hidden: previewHidden });
    requestAnimationFrame(focusEditorInPanel);
  });
  btnToolbar.addEventListener('click', e => {
    e.stopPropagation(); toolbarHidden = !toolbarHidden; syncBarStates();
    try { storageLocal?.set({ [K_TB_HIDDEN]: toolbarHidden }); } catch { }
    postToPanel({ type: M_ACTION, action: 'set-toolbar-hidden', hidden: toolbarHidden });
    requestAnimationFrame(focusEditorInPanel);
  });
  btnActions.addEventListener('click', e => {
    e.stopPropagation(); actionsHidden = !actionsHidden; syncBarStates();
    try { storageLocal?.set({ [K_ACT_HIDDEN]: actionsHidden }); } catch { }
    postToPanel({ type: M_ACTION, action: 'set-actions-hidden', hidden: actionsHidden });
    requestAnimationFrame(focusEditorInPanel);
  });
  btnTheme.addEventListener('click', e => {
    e.stopPropagation();
    if (isThemeLocked()) return;
    theme = theme === 'light' ? 'dark' : 'light';
    applyLook();
    try { storageLocal?.set({ [K_THEME]: theme }); } catch { }
    postToPanel({ type: M_ACTION, action: 'set-theme', theme });
    requestAnimationFrame(focusEditorInPanel);
  });
  btnTutorial.addEventListener('click', e => {
    e.stopPropagation(); ensureUnminimized();
    postToPanel({ type: M_ACTION, action: 'toggle-tutorial' });
    requestAnimationFrame(focusEditorInPanel);
  });

  let ssTX = 0, ssTY = 0, ssRaf = null, ssLastT = 0, ssLastRaf = 0, ssProgY = -1, ssPending = false;
  const SS_EASE = 0.40, SS_SNAP = 1;
  const ssClamp = () => {
    const root = document.scrollingElement || document.documentElement;
    ssTX = Math.max(0, Math.min(ssTX, root.scrollWidth - innerWidth));
    ssTY = Math.max(0, Math.min(ssTY, root.scrollHeight - innerHeight));
  };
  const ssSet = (x, y) => {
    const root = document.scrollingElement || document.documentElement;
    ssProgY = Math.round(y); ssPending = true;
    root.scrollLeft = Math.round(x); root.scrollTop = ssProgY;
    requestAnimationFrame(() => { ssPending = false; });
  };
  function ssLoop(now) {
    ssRaf = null; ssLastRaf = now;
    if (!ssLastT) ssLastT = now - 16.667;
    const dt = Math.max(1, Math.min(50, now - ssLastT)); ssLastT = now;
    const dx = ssTX - scrollX, dy = ssTY - scrollY;
    if (Math.abs(dx) < SS_SNAP && Math.abs(dy) < SS_SNAP) { if (dx || dy) ssSet(ssTX, ssTY); return; }
    const t = 1 - Math.pow(1 - SS_EASE, dt / 16.667);
    ssSet(scrollX + dx * t, scrollY + dy * t);
    ssRaf = requestAnimationFrame(ssLoop);
  }
  function ssStop() {
    if (ssRaf !== null) { cancelAnimationFrame(ssRaf); ssRaf = null; }
    ssLastT = 0; ssTX = scrollX; ssTY = scrollY;
  }
  function ssBy(dx, dy) {
    if (ssRaf !== null && performance.now() - ssLastRaf > 150) { cancelAnimationFrame(ssRaf); ssRaf = null; }
    if (ssRaf === null) { ssTX = scrollX; ssTY = scrollY; ssLastT = 0; }
    ssTX += dx; ssTY += dy; ssClamp();
    if (ssRaf === null) ssRaf = requestAnimationFrame(ssLoop);
  }
  add(window, 'scroll', () => {
    if (ssRaf === null) return;
    if (ssPending && Math.abs(scrollY - ssProgY) <= 2) return;
    ssStop();
  }, { passive: true });
  add(window, 'wheel', e => { if (!e.ctrlKey && !e.metaKey) ssStop(); }, { passive: true });
  add(document, 'visibilitychange', () => { if (document.hidden) ssStop(); });
  add(window, 'blur', ssStop);

  add(window, 'message', e => {
    if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
    const d = e.data;
    if (d?.type === 'latex-inline-insert' && typeof d.code === 'string') {
      let ok = false;
      try {
        const targetWin = getForumTargetWindow();
        const targetDoc = targetWin.document || document;
        const isEditable = el => {
          if (!el) return false;
          const tag = (el.tagName || '').toLowerCase();
          if (tag === 'textarea') return true;
          if (tag === 'input') return ['text', 'search', 'email', 'url'].includes((el.type || 'text').toLowerCase());
          return Boolean(el.isContentEditable);
        };
        let target = (typeof targetWin.__latexGetLastFocused === 'function') ? targetWin.__latexGetLastFocused() : null;
        if (!isEditable(target)) target = targetDoc.activeElement;
        if (!isEditable(target)) target = targetDoc.forms?.postform?.elements?.message || targetDoc.getElementById('message');
        if (!isEditable(target)) {
          target = Array.prototype.slice.call(targetDoc.querySelectorAll('textarea'))
            .find(t => t.offsetParent !== null && !t.disabled && !t.readOnly) || null;
        }
        if (isEditable(target)) {
          target.focus();
          if (target.isContentEditable) {
            const sel = targetWin.getSelection ? targetWin.getSelection() : getSelection();
            if (sel?.rangeCount) {
              const r = sel.getRangeAt(0); r.deleteContents();
              const tn = targetDoc.createTextNode(d.code); r.insertNode(tn);
              r.setStartAfter(tn); r.collapse(true);
              sel.removeAllRanges(); sel.addRange(r);
            } else {
              target.textContent += d.code;
            }
          } else {
            const start = typeof target.selectionStart === 'number' ? target.selectionStart : (target.value || '').length;
            const end = typeof target.selectionEnd === 'number' ? target.selectionEnd : start;
            if (typeof target.setRangeText === 'function') {
              target.setRangeText(d.code, start, end, 'end');
            } else {
              target.value = (target.value || '').slice(0, start) + d.code + (target.value || '').slice(end);
            }
          }
          target.dispatchEvent(new Event('input', { bubbles: true }));
          target.dispatchEvent(new Event('change', { bubbles: true }));
          ok = true;
        }
      } catch { }
      postToPanel({ type: 'latex-inline-insert-result', requestId: d.requestId, success: ok });
      return;
    }
    if (d?.type === 'latex-music-sync') {
      forwardToInlineIframe(d);
      return;
    }
    if (d?.type === 'latex-panel-sync-engine' && typeof d.engine === 'string') {
      const nextEng = normEngine(d.engine) || 'latex';
      mathEngine = nextEng;
      try { storageLocal?.set({ [K_MATH_ENGINE]: nextEng }); } catch { }
      applyHostForumEngine(nextEng);
      return;
    }
    if (d?.type === 'latex-panel-sync-busytex-fallback' && typeof d.fallbackEngine === 'string') {
      const nextFb = normFallback(d.fallbackEngine) || 'classic';
      busytexFallbackEngine = nextFb;
      try { storageLocal?.set({ [K_BUSYTEX_FALLBACK]: nextFb }); } catch { }
      applyHostBusytexFallback(nextFb);
      return;
    }
    if (d?.type === 'latex-panel-sync-forum-override' && typeof d.enabled === 'boolean') {
      const nextOv = d.enabled !== false;
      forumOverrideEnabled = nextOv;
      try { storageLocal?.set({ [K_FORUM_OVERRIDE]: nextOv }); } catch { }
      void applyHostForumOverride(nextOv);
      return;
    }
    if (d?.type === 'latex-panel-ready') {
      initialStoragePromise.then(() => {
        if (!storageOnChanged) {
          const patch = {};
          if (mathEngine === null) {
            const adoptedEng = normEngine(d.mathEngine);
            if (adoptedEng) {
              mathEngine = adoptedEng;
              patch[K_MATH_ENGINE] = adoptedEng;
              applyHostForumEngine(adoptedEng);
            }
          }
          if (busytexFallbackEngine === null) {
            const adoptedFb = normFallback(d.busytexFallbackEngine);
            if (adoptedFb) {
              busytexFallbackEngine = adoptedFb;
              patch[K_BUSYTEX_FALLBACK] = adoptedFb;
              applyHostBusytexFallback(adoptedFb);
            }
          }
          if (forumOverrideEnabled === null && typeof d.forumOverrideEnabled === 'boolean') {
            forumOverrideEnabled = d.forumOverrideEnabled;
            patch[K_FORUM_OVERRIDE] = d.forumOverrideEnabled;
            void applyHostForumOverride(d.forumOverrideEnabled);
          }
          if (Object.keys(patch).length > 0) {
            try { storageLocal?.set(patch); } catch { }
          }
        }
        syncReaderHeaderVisibility(false);
        syncAllToIframe();
        focusEditorInPanel();
      });
      return;
    }
    if (d?.type === 'latex-panel-header-btn-scale') {
      applyHeaderBtnScale(d.scale);
      return;
    }
    if (d?.type === 'latex-panel-transparency') {
      const nextTr = Math.max(0, Math.min(100, Math.round(Number(d.level) ?? 35)));
      if (nextTr !== transparency) {
        transparency = nextTr;
        applyLook(false, !d.persist);
        syncBarStates();
      }
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_TRANSP]: transparency }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-theme') {
      const nextTheme = d.theme === 'light' ? 'light' : 'dark';
      if (nextTheme !== theme) {
        theme = nextTheme;
        applyLook(true, true);
      }
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_THEME]: theme }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-toolbar-hidden') {
      toolbarHidden = Boolean(d.hidden);
      syncBarStates();
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_TB_HIDDEN]: toolbarHidden }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-preview-hidden') {
      previewHidden = Boolean(d.hidden);
      syncBarStates();
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_PV_HIDDEN]: previewHidden }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-actions-hidden') {
      actionsHidden = Boolean(d.hidden);
      syncBarStates();
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_ACT_HIDDEN]: actionsHidden }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-fonts') {
      if (typeof d.sansFont === 'string') sansFont = d.sansFont;
      if (typeof d.monoFont === 'string') monoFont = d.monoFont;
      applyPanelFonts();
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_SANS_FONT]: sansFont, [K_MONO_FONT]: monoFont }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-blur-level') {
      const next = Math.max(0, Math.min(28, Math.round(Number(d.level) ?? 14)));
      if (next !== blurLevel) {
        blurLevel = next;
        applyBackdropBlur(Boolean(d.persist));
      }
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_BLUR_LVL]: blurLevel }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-panel-blur-enabled') {
      const nextEn = Boolean(d.enabled);
      if (nextEn !== blurEnabled) {
        blurEnabled = nextEn;
        applyBackdropBlur(true);
        syncBarStates();
      }
      if (d.persist && !storageOnChanged) {
        try { storageLocal?.set({ [K_BLUR]: blurEnabled }); } catch { }
      }
      return;
    }
    if (d?.type === 'latex-request-anchors') {
      syncPanelAnchors();
      return;
    }
    if (d?.type === 'latex-panel-toggle-close') {
      if (Date.now() - mountedAt > 250) closeFloatingPanelForToggle();
      return;
    }
    if (d?.type === 'latex-panel-tutorial-state') {
      tutorialActive = Boolean(d.active);
      tutorialTargets = Array.isArray(d.targets) ? d.targets : null;
      tutorialToken = Number(d.token) || 0;
      syncTutorialHostHighlight(tutorialTargets, tutorialToken, true);
      return;
    }
    if (d?.type === 'latex-panel-ext-polarity' && transparency >= 90) {
      if (d.active === false) {
        pixelSamplerActive = false;
        if (d.supported === false) pixelUnavailable = true;
      } else if (d.polarity === 'dark' || d.polarity === 'light') {
        pixelSamplerActive = true;
        pixelUnavailable = false;
        lastPixelPolarityAt = Date.now();
        if (d.polarity !== lastAdaptivePolarity) {
          lastAdaptivePolarity = d.polarity;
          applyLook(true);
        }
      }
      return;
    }
    if (d?.type === 'latex-panel-toggle-fullscreen') {
      btnFull.click();
      requestAnimationFrame(focusEditorInPanel);
      return;
    }
    if (d?.type === 'latex-panel-reader-mode') {
      syncReaderHeaderVisibility(d.active);
      if (d.active) {
        ensureUnminimized();
        if (!fullscreen) { readerOpenedFs = true; btnFull.click(); }
      } else {
        if (readerOpenedFs && fullscreen) { readerOpenedFs = false; btnFull.click(); }
        else { readerOpenedFs = false; }
        requestAnimationFrame(focusEditorInPanel);
      }
      return;
    }
    if (d?.type === 'latex-panel-set-window-size') {
      ensureUnminimized();
      if (d.maximize) {
        if (!fullscreen) btnFull.click();
      } else {
        if (fullscreen) btnFull.click();
        const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
        const hh = getHandleH();
        const reqW = Number(d.width) > 0 ? Number(d.width) : wrapper.offsetWidth;
        const reqH = Number(d.height) > 0 ? Number(d.height) : wrapper.offsetHeight;
        const w = Math.max(getMinW(), Math.min(reqW, cw - 16));
        const h = Math.max(Math.min(dynamicMinH, ch - hh - 16), Math.min(reqH, ch - hh - 16));
        const left = Math.max(8, Math.round((cw - w) / 2));
        const top = Math.max(8, Math.round((ch - h) / 2));
        Object.assign(wrapper.style, {
          left: left + 'px',
          top: top + 'px',
          width: w + 'px',
          height: h + 'px',
        });
        savedHeight = h;
        updateResponsiveBar();
        persist();
        requestAnimationFrame(syncPanelAnchors);
      }
      return;
    }
    if (d?.type === M_POPUP_STATE) {
      const inReaderMode = Boolean(
        (d.notepadOpen && d.notepadViewMode === 'reader') ||
        (!d.notepadOpen && d.editorViewMode === 'reader')
      );
      const prevWallpaperActive = wallpaperActive;
      const prevWallpaperEffectiveTheme = wallpaperEffectiveTheme;
      wallpaperActive = Boolean(d.wallpaperActive);
      wallpaperEffectiveTheme = (wallpaperActive && (d.effectiveTheme === 'light' || d.effectiveTheme === 'dark'))
        ? d.effectiveTheme
        : null;
      btnSettings.classList.toggle('lfp-active', Boolean(d.settingsOpen));
      btnRecent.classList.toggle('lfp-active', Boolean(d.recentOpen));
      btnNotepad.classList.toggle('lfp-active', Boolean(d.notepadOpen));
      btnWallpaper.classList.toggle('lfp-active', Boolean(d.wallpaperOpen || d.wallpaperActive));
      btnMusic.classList.toggle('lfp-active', Boolean(d.musicPlaying));
      btnMusic.classList.toggle('is-playing', Boolean(d.musicPlaying));
      btnMusic.classList.toggle('is-waiting', Boolean(d.musicWaiting && !d.musicPlaying));
      syncReaderHeaderVisibility(inReaderMode);
      if (wallpaperActive !== prevWallpaperActive) {
        applyLook(true, true);
      } else if (wallpaperEffectiveTheme !== prevWallpaperEffectiveTheme) {
        applyLook(true, true);
      }
      return;
    }
    if (d?.type === M_SCROLL) { ssBy(d.deltaX || 0, d.deltaY || 0); return; }
    if (d?.type !== M_SIZE || fullscreen) return;
    const maxH = Math.max(240, document.documentElement.clientHeight - HANDLE_H - 16);
    if (typeof d.height === 'number' && d.height > 0) dynamicMinH = Math.max(380, Math.min(maxH, Math.round(d.height)));
    if (!minimized && wrapper.getBoundingClientRect().height < Math.min(dynamicMinH, maxH)) {
      wrapper.style.height = Math.min(dynamicMinH, maxH) + 'px';
      savedHeight = wrapper.offsetHeight;
      const r = wrapper.getBoundingClientRect();
      if (r.top + r.height > document.documentElement.clientHeight)
        wrapper.style.top = Math.max(0, document.documentElement.clientHeight - r.height) + 'px';
    }
  });

  const setIcon = (btn, icon, label) => { btn.innerHTML = svg(icon, 14, 14); btn.title = label; btn.setAttribute('aria-label', label); };
  function persist() {
    if (fullscreen) return;
    const r = wrapper.getBoundingClientRect();
    try {
      storageLocal?.set({
        [K_GEOM]: {
          left: Math.round(r.left), top: Math.round(r.top),
          width: Math.max(getMinW(), Math.round(r.width)),
          height: Math.max(dynamicMinH, Math.round(minimized ? savedHeight : r.height)),
        }
      });
    } catch { }
  }

  btnMin.addEventListener('click', e => {
    e.stopPropagation(); ssStop();
    if (fullscreen) btnFull.click();
    const hh = getHandleH();
    if (minimized) {
      const ch = document.documentElement.clientHeight;
      const h = Math.max(Math.min(dynamicMinH, ch - hh - 16), Math.min(savedHeight, ch - hh - 16));
      wrapper.style.height = h + 'px';
      iframe.style.display = 'block'; resizeHandle.style.display = 'flex';
      wrapper.style.boxShadow = transparency > 0 ? 'none' : '0 12px 40px rgba(0,0,0,0.45)';
      const r = wrapper.getBoundingClientRect();
      if (r.top + r.height > ch - 8) wrapper.style.top = Math.max(0, ch - r.height - 8) + 'px';
      minimized = false; setIcon(btnMin, ICON.min, 'Ελαχιστοποίηση');
      applyBackdropBlur(true);
      syncSamplerTimer();
    } else {
      postToPanel({ type: M_ACTION, action: 'close-popups' });
      savedHeight = wrapper.offsetHeight;
      wrapper.style.height = hh + 'px';
      iframe.style.display = 'none'; resizeHandle.style.display = 'none';
      wrapper.style.boxShadow = '0 4px 12px rgba(0,0,0,0.35)';
      minimized = true; setIcon(btnMin, ICON.restore, 'Επαναφορά');
      applyBackdropBlur(true);
    }
    requestAnimationFrame(syncPanelAnchors);
    persist();
  });

  function setViewportMaximize(nextMax) {
    const targetState = Boolean(nextMax);
    if (targetState === fullscreen) return;
    ssStop();
    drag = null; rs = null; iframe.style.pointerEvents = '';
    fullscreen = targetState;
    if (fullscreen) {
      preFsGeo = { left: wrapper.offsetLeft, top: wrapper.offsetTop, width: wrapper.offsetWidth, height: minimized ? savedHeight : wrapper.offsetHeight };
      if (minimized) { minimized = false; iframe.style.display = 'block'; setIcon(btnMin, ICON.min, 'Ελαχιστοποίηση'); }
      wrapper.style.transition = 'none';
      wrapper.style.left = '0px'; wrapper.style.top = '0px';
      wrapper.style.width = document.documentElement.clientWidth + 'px';
      wrapper.style.height = document.documentElement.clientHeight + 'px';
      wrapper.style.borderRadius = '0';
      resizeHandle.style.display = 'none';
      resizeHandle.style.pointerEvents = 'none';
      handle.style.cursor = 'default';
      setIcon(btnFull, ICON.exit, 'Έξοδος από Μεγιστοποίηση (Alt / AltGr+Enter ή F11)');
    } else {
      const t = preFsGeo || getDefaultGeo();
      const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
      const hh = getHandleH();
      const w = Math.max(getMinW(), Math.min(t.width, cw - 16));
      const h = Math.min(t.height, Math.max(dynamicMinH, ch - hh - 16));
      wrapper.style.transition = 'none';
      wrapper.style.left = Math.max(0, Math.min(t.left, cw - w)) + 'px';
      wrapper.style.top = Math.max(0, Math.min(t.top, ch - h)) + 'px';
      wrapper.style.width = w + 'px'; wrapper.style.height = h + 'px';
      minimized = false; iframe.style.display = 'block';
      resizeHandle.style.display = 'flex';
      resizeHandle.style.pointerEvents = 'auto';
      wrapper.style.borderRadius = '10px'; handle.style.cursor = 'grab';
      savedHeight = wrapper.offsetHeight;
      setIcon(btnMin, ICON.min, 'Ελαχιστοποίηση');
      setIcon(btnFull, ICON.full, 'Μεγιστοποίηση (Alt / AltGr+Enter ή F11)');
      persist();
    }
    updateResponsiveBar();
    applyLook(true);
    requestAnimationFrame(() => {
      wrapper.style.transition = 'height .18s ease, box-shadow .18s ease';
      syncPanelAnchors();
      if (transparency >= 90) {
        sampleHostBackground(true);
        postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
      }
    });
  }

  btnFull.addEventListener('click', e => {
    e.stopPropagation();
    setViewportMaximize(!fullscreen);
  });

  btnClose.addEventListener('click', e => {
    e.stopPropagation();
    try { iframe.contentWindow.postMessage({ type: M_ACTION, action: 'music-handoff' }, '*'); } catch { }
    try { iframe.contentWindow.postMessage({ type: M_CLOSE }, '*'); } catch { }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      teardown();
      wrapper.remove();
      try { storageLocal?.remove('latex_editor_text'); } catch { }
    }));
  });

  add(handle, 'dblclick', e => {
    if (e.target.closest('button, input, .lfp-tut-bar-overlay')) return;
    btnFull.click();
  });
  add(handle, 'pointerdown', e => {
    if (e.button !== 0 || fullscreen || e.target.closest('button, input, .lfp-tut-bar-overlay')) return;
    postToPanel({ type: M_ACTION, action: 'close-popups' });
    drag = { x: e.clientX, y: e.clientY, l: wrapper.offsetLeft, t: wrapper.offsetTop };
    applyBackdropBlur(true);
    handle.setPointerCapture(e.pointerId);
    handle.style.cursor = 'grabbing'; iframe.style.pointerEvents = 'none'; e.preventDefault();
  });
  let dragSampleRaf = 0;
  let lastDragSampleAt = 0;
  const scheduleMoveSample = () => {
    if (transparency < 90 || dragSampleRaf) return;
    const now = Date.now();
    if (now - lastDragSampleAt < 120) return;
    dragSampleRaf = requestAnimationFrame(() => {
      dragSampleRaf = 0;
      lastDragSampleAt = Date.now();
      sampleHostBackground(false);
      postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
    });
  };
  add(handle, 'pointermove', e => {
    if (!drag || fullscreen) return;
    const w = wrapper.offsetWidth, h = minimized ? getHandleH() : wrapper.offsetHeight;
    const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
    wrapper.style.left = Math.max(0, Math.min(drag.l + e.clientX - drag.x, cw - w)) + 'px';
    wrapper.style.top = Math.max(0, Math.min(drag.t + e.clientY - drag.y, ch - h)) + 'px';
    scheduleMoveSample();
  });
  const endDrag = e => {
    if (!drag) return; drag = null;
    try { handle.releasePointerCapture(e.pointerId); } catch { }
    handle.style.cursor = fullscreen ? 'default' : 'grab'; iframe.style.pointerEvents = '';
    applyBackdropBlur(true);
    persist();
    sampleHostBackground();
    if (transparency >= 90) postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
  };
  add(handle, 'pointerup', endDrag); add(handle, 'pointercancel', endDrag);

  add(resizeHandle, 'pointerdown', e => {
    if (e.button !== 0 || fullscreen) return;
    rs = { x: e.clientX, y: e.clientY, w: wrapper.offsetWidth, h: wrapper.offsetHeight };
    applyBackdropBlur(true);
    wrapper.style.transition = 'none';
    resizeHandle.setPointerCapture(e.pointerId);
    iframe.style.pointerEvents = 'none'; e.preventDefault(); e.stopPropagation();
  });
  add(resizeHandle, 'pointermove', e => {
    if (!rs || fullscreen) return;
    const cw = document.documentElement.clientWidth, ch = document.documentElement.clientHeight;
    const hh = getHandleH();
    const minW = getMinW(), minH = Math.min(dynamicMinH, ch - hh - 16);
    wrapper.style.width = Math.max(minW, Math.min(rs.w + e.clientX - rs.x, cw - wrapper.offsetLeft - 8)) + 'px';
    wrapper.style.height = Math.max(minH, Math.min(rs.h + e.clientY - rs.y, ch - wrapper.offsetTop - 8)) + 'px';
    savedHeight = wrapper.offsetHeight;
    updateResponsiveBar();
    syncPanelAnchors();
    scheduleMoveSample();
  });
  const endResize = e => {
    if (!rs) return; rs = null;
    try { resizeHandle.releasePointerCapture(e.pointerId); } catch { }
    iframe.style.pointerEvents = '';
    wrapper.style.transition = 'height .18s ease, box-shadow .18s ease';
    applyBackdropBlur(true);
    persist();
    updateResponsiveBar();
    syncPanelAnchors();
    sampleHostBackground();
    if (transparency >= 90) postToPanel({ type: M_ACTION, action: 'nudge-sampler' });
  };
  add(resizeHandle, 'pointerup', endResize); add(resizeHandle, 'pointercancel', endResize);

  add(window, 'resize', () => {
    if (fullscreen) {
      wrapper.style.left = '0px';
      wrapper.style.top = '0px';
      wrapper.style.width = document.documentElement.clientWidth + 'px';
      wrapper.style.height = document.documentElement.clientHeight + 'px';
      updateResponsiveBar();
      syncPanelAnchors();
      return;
    }
    if (minimized) return;
    const clamped = clampGeo({ left: wrapper.offsetLeft, top: wrapper.offsetTop, width: wrapper.offsetWidth, height: wrapper.offsetHeight });
    Object.assign(wrapper.style, {
      left: clamped.left + 'px',
      top: clamped.top + 'px',
      width: clamped.width + 'px',
      height: clamped.height + 'px',
    });
    savedHeight = clamped.height;
    updateResponsiveBar();
    syncPanelAnchors();
  });
})();
