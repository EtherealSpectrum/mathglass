(() => {
  'use strict';

  const PANEL_ID = 'mathglass-inline-panel';
  const K_THEME = 'latex_inline_theme';
  const K_HEIGHT = 'latex_inline_height';
  const K_COLLAPSED = 'latex_inline_collapsed';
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
  const M_ACTION = 'latex-panel-action';
  const M_POPUP_STATE = 'latex-panel-popup-state';
  const M_INLINE_INSERT = 'latex-inline-insert';
  const M_INLINE_INSERT_RESULT = 'latex-inline-insert-result';

  const DEFAULT_HEIGHT = 560;
  const MIN_HEIGHT = 300;
  const MAX_HEIGHT = 820;

  function getViewportMaxHeight() {
    const vh = Number(window.innerHeight) || 900;
    return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, vh - 48));
  }

  function getDefaultHeight() {
    const maxH = getViewportMaxHeight();
    const vh = Number(window.innerHeight) || 900;
    const ideal = vh < 720 ? Math.max(MIN_HEIGHT, Math.round(vh * 0.8)) : DEFAULT_HEIGHT;
    return Math.max(MIN_HEIGHT, Math.min(maxH, ideal));
  }

  function isTargetReplyUrl(rawUrl) {
    try {
      const u = new URL(rawUrl, 'https://www.mathematica.gr');
      return (
        u.protocol === 'https:' &&
        u.hostname === 'www.mathematica.gr' &&
        u.pathname === '/forum/posting.php' &&
        u.searchParams.has('mode') &&
        String(u.searchParams.get('mode') || '').trim().length > 0
      );
    } catch {
      return false;
    }
  }

  function findMessageBox(doc = document) {
    const byId = doc.getElementById('message-box');
    if (byId && byId.querySelector('textarea#message, textarea[name="message"]')) {
      return byId;
    }
    const ta = doc.getElementById('message') || doc.querySelector('form#postform textarea[name="message"]');
    return ta?.closest?.('#message-box, .message-box') || null;
  }

  function findMessageTextarea(doc = document) {
    const box = findMessageBox(doc);
    if (box) {
      const innerTa = box.querySelector('textarea#message, textarea[name="message"]');
      if (innerTa) return innerTa;
    }
    return doc.getElementById('message') || doc.querySelector('form#postform textarea[name="message"]') || null;
  }

  function insertIntoMessageTextarea(textarea, code, fallbackCaret = null) {
    if (!textarea || typeof code !== 'string') return { success: false };
    const value = textarea.value || '';
    const hasStart = typeof textarea.selectionStart === 'number';
    const hasEnd = typeof textarea.selectionEnd === 'number';
    const rawStart = hasStart ? textarea.selectionStart : (fallbackCaret?.start ?? value.length);
    const rawEnd = hasEnd ? textarea.selectionEnd : (fallbackCaret?.end ?? rawStart);
    const start = Math.max(0, Math.min(value.length, rawStart));
    const end = Math.max(start, Math.min(value.length, rawEnd));
    const nextPos = start + code.length;

    try { textarea.focus({ preventScroll: true }); } catch { try { textarea.focus(); } catch { } }
    if (typeof textarea.setRangeText === 'function') {
      textarea.setRangeText(code, start, end, 'end');
    } else {
      textarea.value = value.slice(0, start) + code + value.slice(end);
    }
    try { textarea.setSelectionRange(nextPos, nextPos); } catch { }
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    return { success: true, start, end, caret: nextPos };
  }

  if (typeof window !== 'undefined') {
    window.__mathglassInlineHelpers = {
      isTargetReplyUrl,
      findMessageBox,
      findMessageTextarea,
      insertIntoMessageTextarea,
    };
  }

  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const effectiveUrl = (typeof window.__mathglassVirtualUrl === 'string' && window.__mathglassVirtualUrl)
    ? window.__mathglassVirtualUrl
    : window.location.href;
  if (!isTargetReplyUrl(effectiveUrl)) return;
  if (document.getElementById(PANEL_ID) || window.__mathglassInlineMounted) return;

  const bridgeRuntime = (typeof window !== 'undefined' && window.__mathglassInlineRuntime) || null;
  const runtimeApi = (typeof chrome !== 'undefined' && chrome.runtime?.getURL)
    ? chrome.runtime
    : (typeof browser !== 'undefined' && browser.runtime?.getURL
      ? browser.runtime
      : (bridgeRuntime && typeof bridgeRuntime.getURL === 'function' ? bridgeRuntime : null));
  if (!runtimeApi) return;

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
          }
        : {
            get(keys, cb) {
              const list = Array.isArray(keys) ? keys : [keys];
              const out = {};
              for (const k of list) {
                try {
                  const v = localStorage.getItem('mg_inline_' + k);
                  if (v !== null) out[k] = JSON.parse(v);
                } catch { }
              }
              cb?.(out);
            },
            set(obj, cb) {
              if (obj && typeof obj === 'object') {
                for (const [k, v] of Object.entries(obj)) {
                  try { localStorage.setItem('mg_inline_' + k, JSON.stringify(v)); } catch { }
                }
              }
              cb?.();
            },
          }));
  const storageOnChanged = (typeof chrome !== 'undefined' && chrome.storage?.onChanged)
    ? chrome.storage.onChanged
    : (typeof browser !== 'undefined' && browser.storage?.onChanged ? browser.storage.onChanged : null);

  let theme = 'dark';
  let hasCustomHeight = false;
  let panelHeight = getDefaultHeight();
  let dynamicMinH = MIN_HEIGHT;
  let collapsed = false;
  let toolbarHidden = false;
  let previewHidden = false;
  let actionsHidden = false;
  let headerBtnScale = 1;
  let sansFont = 'default';
  let monoFont = 'default';
  let mathEngine = 'cm';
  let busytexFallbackEngine = 'none';
  let forumOverrideEnabled = true;
  let hasStoredMathEngine = false;
  let hasStoredFallback = false;
  let hasStoredForumOverride = false;
  let initialStorageResolve = null;
  const initialStoragePromise = new Promise(r => { initialStorageResolve = r; });
  let preReaderHeight = null;
  let preReaderCollapsed = false;
  let tutorialActive = false;
  let tutorialTargets = null;
  let tutorialToken = 0;
  let wallpaperActive = false;
  let wallpaperEffectiveTheme = null;
  let themeLocked = false;

  const ICON = {
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    recent: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    notepad: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/>',
    preview: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    toolbar: '<rect x="3" y="3" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="17" width="18" height="4" rx="1"/>',
    actions: '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="15" x2="21" y2="15"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    wallpaper: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    music: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    tutorial: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    collapse: '<polyline points="18 15 12 9 6 15"/>',
    expand: '<polyline points="6 9 12 15 18 9"/>',
  };

  const svg = (p, size = 15, vb = 24) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

  function mount(messageBox) {
    if (!messageBox || !messageBox.parentNode) return;
    if (document.getElementById(PANEL_ID) || window.__mathglassInlineMounted) return;
    window.__mathglassInlineMounted = true;

    const wrapper = document.createElement('div');
    wrapper.id = PANEL_ID;
    wrapper.setAttribute('data-theme', theme);
    wrapper.setAttribute('aria-label', 'MathGlass Επεξεργαστής LaTeX');

    const header = document.createElement('div');
    header.className = 'mgi-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'mgi-title-wrap';
    const titleEl = document.createElement('span');
    titleEl.className = 'mgi-title';
    titleEl.textContent = 'MathGlass';
    const subtitleEl = document.createElement('span');
    subtitleEl.className = 'mgi-subtitle';
    subtitleEl.textContent = 'Επεξεργαστής LaTeX & phpBB';
    titleWrap.append(titleEl, subtitleEl);

    const controls = document.createElement('div');
    controls.className = 'mgi-controls';

    const mkBtn = (icon, label) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mgi-btn';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = svg(icon, 15, 24);
      return b;
    };

    const btnSettings = mkBtn(ICON.settings, 'Ρυθμίσεις (Alt+S)');
    const btnRecent = mkBtn(ICON.recent, 'Πρόσφατα σύμβολα (Alt+R)');
    const btnNotepad = mkBtn(ICON.notepad, 'Σημειωματάριο phpBB (Alt+N)');
    const btnPreview = mkBtn(ICON.preview, 'Απόκρυψη ζωντανής προεπισκόπησης (Alt+P)');
    const btnToolbar = mkBtn(ICON.toolbar, 'Απόκρυψη εργαλειοθήκης (Alt+K)');
    const btnActions = mkBtn(ICON.actions, 'Απόκρυψη μπάρας ενεργειών (Alt+Shift+A)');
    const btnTheme = mkBtn(ICON.sun, 'Εναλλαγή θέματος (Alt+T)');
    const btnWallpaper = mkBtn(ICON.wallpaper, 'Ταπετσαρία παρασκηνίου (Alt+Shift+W)');
    const btnMusic = mkBtn(ICON.music, 'Μουσική περιβάλλοντος (Alt+J)');
    btnMusic.classList.add('mgi-music-btn');
    const musicEq = document.createElement('span');
    musicEq.className = 'mgi-music-eq';
    musicEq.setAttribute('aria-hidden', 'true');
    musicEq.innerHTML = '<span></span><span></span><span></span>';
    btnMusic.appendChild(musicEq);
    const btnTutorial = mkBtn(ICON.tutorial, 'Οδηγός χρήσης (F1)');
    const divider = document.createElement('span');
    divider.className = 'mgi-divider';
    divider.setAttribute('aria-hidden', 'true');
    const btnCollapse = mkBtn(ICON.collapse, 'Σύμπτυξη πλαισίου MathGlass');
    btnCollapse.classList.add('mgi-collapse-btn');

    controls.append(
      btnSettings, btnRecent, btnNotepad,
      btnPreview, btnToolbar, btnActions, btnTheme, btnWallpaper, btnMusic, btnTutorial,
      divider, btnCollapse
    );

    const tutOverlay = document.createElement('div');
    tutOverlay.className = 'mgi-tut-bar-overlay';
    const tutSpotlight = document.createElement('div');
    tutSpotlight.className = 'mgi-tut-spotlight';
    tutOverlay.appendChild(tutSpotlight);

    header.append(titleWrap, controls, tutOverlay);

    const iframe = document.createElement('iframe');
    iframe.className = 'mgi-iframe';
    iframe.title = 'MathGlass Επεξεργαστής LaTeX & phpBB';
    iframe.setAttribute('allow', 'clipboard-write; fullscreen');
    iframe.allowFullscreen = true;
    iframe.tabIndex = 0;
    iframe.src = runtimeApi.getURL('popup.html?mode=inline');

    const resizer = document.createElement('div');
    resizer.className = 'mgi-resizer';
    resizer.title = 'Σύρετε για αλλαγή ύψους του MathGlass';
    const resizerPill = document.createElement('span');
    resizerPill.className = 'mgi-resizer-pill';
    resizer.appendChild(resizerPill);

    wrapper.append(header, iframe, resizer);
    messageBox.parentNode.insertBefore(wrapper, messageBox);

    const postToPanel = msg => {
      try { iframe.contentWindow?.postMessage(msg, '*'); } catch { }
    };

    const anchorLeftFor = btn => Math.round(btn.getBoundingClientRect().left - iframe.getBoundingClientRect().left);

    function syncPanelAnchors() {
      if (collapsed) return;
      postToPanel({
        type: M_ACTION,
        action: 'set-panel-anchors',
        settingsLeft: anchorLeftFor(btnSettings),
        recentLeft: anchorLeftFor(btnRecent),
        wallpaperLeft: anchorLeftFor(btnWallpaper),
        musicLeft: anchorLeftFor(btnMusic),
      });
    }

    function applyInlineFonts() {
      const sKey = Object.prototype.hasOwnProperty.call(SANS_STACKS, sansFont) ? sansFont : 'default';
      const normMono = (monoFont === 'jetbrains' || monoFont === 'consolas') ? 'default' : monoFont;
      const mKey = Object.prototype.hasOwnProperty.call(MONO_STACKS, normMono) ? normMono : 'default';
      wrapper.style.setProperty('--mgi-sans', SANS_STACKS[sKey]);
      wrapper.style.setProperty('--mgi-mono', MONO_STACKS[mKey]);
    }

    function applyWrapperHeight() {
      if (collapsed) {
        wrapper.classList.add('mgi-collapsed');
        wrapper.style.height = '';
        btnCollapse.innerHTML = svg(ICON.expand, 15, 24);
        btnCollapse.title = 'Ανάπτυξη πλαισίου MathGlass';
        btnCollapse.setAttribute('aria-label', 'Ανάπτυξη πλαισίου MathGlass');
        btnCollapse.setAttribute('aria-expanded', 'false');
      } else {
        wrapper.classList.remove('mgi-collapsed');
        const vpMax = getViewportMaxHeight();
        const maxBound = hasCustomHeight ? MAX_HEIGHT : vpMax;
        const minBound = Math.min(dynamicMinH, vpMax);
        const target = hasCustomHeight ? panelHeight : getDefaultHeight();
        const clamped = Math.max(minBound, Math.min(maxBound, Math.round(target || DEFAULT_HEIGHT)));
        wrapper.style.height = clamped + 'px';
        btnCollapse.innerHTML = svg(ICON.collapse, 15, 24);
        btnCollapse.title = 'Σύμπτυξη πλαισίου MathGlass';
        btnCollapse.setAttribute('aria-label', 'Σύμπτυξη πλαισίου MathGlass');
        btnCollapse.setAttribute('aria-expanded', 'true');
      }
    }

    function resetInlineHeight() {
      hasCustomHeight = false;
      panelHeight = getDefaultHeight();
      applyWrapperHeight();
      try {
        if (typeof storageLocal?.remove === 'function') storageLocal.remove(K_HEIGHT);
        else storageLocal?.set({ [K_HEIGHT]: null });
      } catch { }
      requestAnimationFrame(syncPanelAnchors);
    }

    function syncBarStates() {
      const effectiveTheme = (wallpaperActive && wallpaperEffectiveTheme) ? wallpaperEffectiveTheme : theme;
      const locked = Boolean(wallpaperActive || themeLocked);
      wrapper.setAttribute('data-theme', effectiveTheme);
      wrapper.setAttribute('data-theme-locked', locked ? 'true' : 'false');
      btnTheme.innerHTML = svg(effectiveTheme === 'light' ? ICON.moon : ICON.sun, 15, 24);
      btnTheme.disabled = locked;
      btnTheme.setAttribute('aria-disabled', locked ? 'true' : 'false');
      const themeLabel = locked
        ? 'Το θέμα προσαρμόζεται αυτόματα στην ενεργή ταπετσαρία'
        : 'Εναλλαγή θέματος (Alt+T)';
      btnTheme.title = themeLabel;
      btnTheme.setAttribute('aria-label', themeLabel);

      btnToolbar.classList.toggle('mgi-active', toolbarHidden);
      const tbLabel = (toolbarHidden ? 'Εμφάνιση εργαλειοθήκης' : 'Απόκρυψη εργαλειοθήκης') + ' (Alt+K)';
      btnToolbar.title = tbLabel;
      btnToolbar.setAttribute('aria-label', tbLabel);

      btnPreview.classList.toggle('mgi-active', previewHidden);
      const pvLabel = (previewHidden ? 'Εμφάνιση ζωντανής προεπισκόπησης' : 'Απόκρυψη ζωντανής προεπισκόπησης') + ' (Alt+P)';
      btnPreview.title = pvLabel;
      btnPreview.setAttribute('aria-label', pvLabel);

      btnActions.classList.toggle('mgi-active', actionsHidden);
      const actLabel = (actionsHidden ? 'Εμφάνιση μπάρας ενεργειών' : 'Απόκρυψη μπάρας ενεργειών') + ' (Alt+Shift+A)';
      btnActions.title = actLabel;
      btnActions.setAttribute('aria-label', actLabel);
    }

    function forwardToFloatingPanel(msg) {
      if (storageOnChanged) return;
      try {
        const docs = [document];
        try {
          if (window.top && window.top !== window && window.top.document && window.top.document !== document) {
            docs.push(window.top.document);
          }
        } catch { }
        for (const d of docs) {
          const fpFrame = d?.querySelector?.('#latex-editor-floating-panel iframe');
          if (fpFrame?.contentWindow && fpFrame.contentWindow !== iframe.contentWindow) {
            fpFrame.contentWindow.postMessage(msg, '*');
          }
        }
      } catch { }
    }

    function applyInlineHostForumEngine(nextEng) {
      try { window.__mathglassOverrideEngine = nextEng; } catch { }
      try { window.__mathglassSetForumEngine?.(nextEng); } catch { }
      forwardToFloatingPanel({ type: M_ACTION, action: 'set-math-engine', engine: nextEng });
    }

    function applyInlineHostFallback(nextFb) {
      try { window.__mathglassOverrideBusytexFallback = nextFb; } catch { }
      try { window.__mathglassSetForumBusytexFallback?.(nextFb); } catch { }
      forwardToFloatingPanel({ type: M_ACTION, action: 'set-busytex-fallback', fallbackEngine: nextFb });
    }

    async function applyInlineHostForumOverride(nextOv) {
      const on = nextOv !== false;
      try { window.__mathglassOverrideEnabled = on; } catch { }
      try { window.localStorage?.setItem?.('mg_forum_override_enabled', on ? '1' : '0'); } catch { }
      if (on && typeof window.__mathglassSetForumOverrideEnabled !== 'function' && typeof window.__mgEnsureForumOverride === 'function') {
        try { await window.__mgEnsureForumOverride(); } catch { }
      }
      try { window.__mathglassSetForumOverrideEnabled?.(on); } catch { }
      forwardToFloatingPanel({ type: M_ACTION, action: 'set-forum-override', enabled: on });
    }

    function syncAllToIframe() {
      postToPanel({ type: M_ACTION, action: 'set-transparency', level: 0 });
      postToPanel({ type: M_ACTION, action: 'set-blur', enabled: false });
      postToPanel({ type: M_ACTION, action: 'set-theme', theme });
      postToPanel({ type: M_ACTION, action: 'set-toolbar-hidden', hidden: toolbarHidden });
      postToPanel({ type: M_ACTION, action: 'set-preview-hidden', hidden: previewHidden });
      postToPanel({ type: M_ACTION, action: 'set-actions-hidden', hidden: actionsHidden });
      if (!storageOnChanged && hasStoredMathEngine && mathEngine) {
        postToPanel({ type: M_ACTION, action: 'set-math-engine', engine: mathEngine });
      }
      if (!storageOnChanged && hasStoredFallback && busytexFallbackEngine) {
        postToPanel({ type: M_ACTION, action: 'set-busytex-fallback', fallbackEngine: busytexFallbackEngine });
      }
      if (!storageOnChanged && hasStoredForumOverride) {
        postToPanel({ type: M_ACTION, action: 'set-forum-override', enabled: forumOverrideEnabled });
      }
      syncPanelAnchors();
    }

    function applyHeaderBtnScale(s) {
      const v = Number(s);
      headerBtnScale = Number.isFinite(v) ? Math.max(0.8, Math.min(1.6, v)) : 1;
      wrapper.style.setProperty('--mgi-btn-scale', String(headerBtnScale));
      requestAnimationFrame(syncPanelAnchors);
    }

    let lastComputedWidth = '';
    function syncHorizontalLayout() {
      const parent = wrapper.parentElement;
      if (!parent) return;
      if (window.innerWidth <= 700) {
        if (lastComputedWidth !== '') {
          lastComputedWidth = '';
          wrapper.style.width = '';
        }
        return;
      }
      const smileyBox = document.getElementById('smiley-box');
      const smileyFloat = smileyBox ? getComputedStyle(smileyBox).float : 'none';
      if (smileyBox && smileyFloat === 'right') {
        const parentW = parent.clientWidth || 0;
        const smileyW = smileyBox.getBoundingClientRect().width || 0;
        const mbW = messageBox.getBoundingClientRect().width || 0;
        if (parentW > 320 && smileyW > 40) {
          const availW = Math.max(320, Math.floor(parentW - smileyW - 14));
          const targetW = (mbW > 200 && mbW < parentW - 24)
            ? Math.min(Math.round(mbW), availW)
            : availW;
          const nextVal = targetW + 'px';
          if (nextVal !== lastComputedWidth) {
            lastComputedWidth = nextVal;
            wrapper.style.width = nextVal;
          }
          requestAnimationFrame(syncPanelAnchors);
          return;
        }
      }
      if (lastComputedWidth !== '') {
        lastComputedWidth = '';
        wrapper.style.width = '';
      }
      requestAnimationFrame(syncPanelAnchors);
    }

    let layoutRaf = 0;
    const scheduleHorizontalSync = () => {
      if (layoutRaf) return;
      layoutRaf = requestAnimationFrame(() => {
        layoutRaf = 0;
        syncHorizontalLayout();
      });
    };

    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(scheduleHorizontalSync);
      if (wrapper.parentElement) ro.observe(wrapper.parentElement);
      ro.observe(messageBox);
      const smileyBox = document.getElementById('smiley-box');
      if (smileyBox) ro.observe(smileyBox);
    }
    window.addEventListener('resize', () => {
      if (!collapsed && !hasCustomHeight) {
        panelHeight = getDefaultHeight();
        applyWrapperHeight();
      }
      scheduleHorizontalSync();
    }, { passive: true });

    let lastCaret = { start: 0, end: 0 };
    const recordCaretFromTarget = target => {
      if (!target) return;
      if (typeof target.selectionStart === 'number') {
        lastCaret = {
          start: target.selectionStart,
          end: typeof target.selectionEnd === 'number' ? target.selectionEnd : target.selectionStart,
        };
      }
    };

    const initialTa = findMessageTextarea();
    if (initialTa) {
      lastCaret = { start: initialTa.value.length, end: initialTa.value.length };
      for (const ev of ['select', 'click', 'keyup', 'input', 'focusout']) {
        initialTa.addEventListener(ev, () => recordCaretFromTarget(initialTa), true);
      }
    }

    let lastFocused = initialTa || document.activeElement;
    document.addEventListener('focusin', e => {
      if (e.target === iframe || wrapper.contains(e.target)) return;
      lastFocused = e.target;
      if (e.target?.id === 'message' || e.target?.name === 'message') {
        recordCaretFromTarget(e.target);
      }
    }, true);
    if (typeof window.__latexGetLastFocused !== 'function') {
      window.__latexGetLastFocused = () => {
        if (lastFocused && document.contains(lastFocused)) return lastFocused;
        return findMessageTextarea();
      };
    }

    document.addEventListener('pointerdown', e => {
      if (!wrapper.contains(e.target)) postToPanel({ type: M_ACTION, action: 'close-popups' });
    }, true);

    const HOST_TUTORIAL_TARGET_MAP = {
      '#settings-toggle': btnSettings,
      '#recent-toggle': btnRecent,
      '#notepad-toggle': btnNotepad,
      '#preview-toggle': btnPreview,
      '#toolbar-toggle': btnToolbar,
      '#actions-toggle': btnActions,
      '#theme-toggle': btnTheme,
      '#wallpaper-toggle': btnWallpaper,
      '#music-toggle': btnMusic,
      '#tutorial-toggle': btnTutorial,
    };

    function syncTutorialHostHighlight(targets, token = tutorialToken, shouldPost = true) {
      if (!tutorialActive || collapsed) {
        tutOverlay.classList.remove('active', 'is-full');
        tutSpotlight.style.display = 'none';
        if (shouldPost) postToPanel({ type: 'latex-panel-tutorial-host-rect', token, rect: null });
        return;
      }
      const list = Array.isArray(targets) ? targets : [];
      let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity, found = 0;
      for (const sel of list) {
        const btn = HOST_TUTORIAL_TARGET_MAP[sel];
        if (!btn) continue;
        const r = btn.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        minL = Math.min(minL, r.left);
        minT = Math.min(minT, r.top);
        maxR = Math.max(maxR, r.right);
        maxB = Math.max(maxB, r.bottom);
        found++;
      }
      tutOverlay.classList.add('active');
      if (found > 0) {
        const hRect = header.getBoundingClientRect();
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
        if (shouldPost) postToPanel({ type: 'latex-panel-tutorial-host-rect', token, rect: null });
      }
    }

    const focusEditorInPanel = () => {
      try { iframe.focus({ preventScroll: true }); } catch { try { iframe.focus(); } catch { } }
      postToPanel({ type: M_ACTION, action: 'focus-editor' });
    };

    const ensureExpanded = () => {
      if (!collapsed) return;
      collapsed = false;
      applyWrapperHeight();
      try { storageLocal?.set({ [K_COLLAPSED]: false }); } catch { }
      requestAnimationFrame(syncPanelAnchors);
    };

    controls.addEventListener('mousedown', e => {
      if (e.target.closest('button')) e.preventDefault();
    });

    btnSettings.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-settings', anchorLeft: anchorLeftFor(btnSettings) });
    });
    btnRecent.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-recent', anchorLeft: anchorLeftFor(btnRecent) });
    });
    btnNotepad.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-notepad' });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnPreview.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      previewHidden = !previewHidden;
      syncBarStates();
      try { storageLocal?.set({ [K_PV_HIDDEN]: previewHidden }); } catch { }
      postToPanel({ type: M_ACTION, action: 'set-preview-hidden', hidden: previewHidden });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnToolbar.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      toolbarHidden = !toolbarHidden;
      syncBarStates();
      try { storageLocal?.set({ [K_TB_HIDDEN]: toolbarHidden }); } catch { }
      postToPanel({ type: M_ACTION, action: 'set-toolbar-hidden', hidden: toolbarHidden });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnActions.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      actionsHidden = !actionsHidden;
      syncBarStates();
      try { storageLocal?.set({ [K_ACT_HIDDEN]: actionsHidden }); } catch { }
      postToPanel({ type: M_ACTION, action: 'set-actions-hidden', hidden: actionsHidden });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnTheme.addEventListener('click', e => {
      e.stopPropagation();
      if (wallpaperActive || themeLocked) return;
      theme = theme === 'light' ? 'dark' : 'light';
      syncBarStates();
      try { storageLocal?.set({ [K_THEME]: theme }); } catch { }
      postToPanel({ type: M_ACTION, action: 'set-theme', theme });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnWallpaper.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-wallpaper', anchorLeft: anchorLeftFor(btnWallpaper) });
    });
    btnMusic.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-music', anchorLeft: anchorLeftFor(btnMusic) });
    });
    btnTutorial.addEventListener('click', e => {
      e.stopPropagation();
      ensureExpanded();
      postToPanel({ type: M_ACTION, action: 'toggle-tutorial' });
      requestAnimationFrame(focusEditorInPanel);
    });
    btnCollapse.addEventListener('click', e => {
      e.stopPropagation();
      collapsed = !collapsed;
      if (collapsed) postToPanel({ type: M_ACTION, action: 'close-popups' });
      applyWrapperHeight();
      try { storageLocal?.set({ [K_COLLAPSED]: collapsed }); } catch { }
      if (!collapsed) requestAnimationFrame(() => { syncPanelAnchors(); focusEditorInPanel(); });
    });

    let rs = null;
    resizer.addEventListener('pointerdown', e => {
      if (e.button !== 0 || collapsed) return;
      rs = { y: e.clientY, h: wrapper.getBoundingClientRect().height || panelHeight };
      resizer.classList.add('mgi-resizing');
      iframe.style.pointerEvents = 'none';
      try { resizer.setPointerCapture(e.pointerId); } catch { }
      e.preventDefault();
    });
    resizer.addEventListener('pointermove', e => {
      if (!rs) return;
      const minBound = Math.min(dynamicMinH, getViewportMaxHeight());
      const nextH = Math.max(minBound, Math.min(MAX_HEIGHT, Math.round(rs.h + (e.clientY - rs.y))));
      hasCustomHeight = true;
      panelHeight = nextH;
      wrapper.style.height = nextH + 'px';
    });
    const endResize = e => {
      if (!rs) return;
      rs = null;
      resizer.classList.remove('mgi-resizing');
      iframe.style.pointerEvents = '';
      try { resizer.releasePointerCapture(e.pointerId); } catch { }
      try { storageLocal?.set({ [K_HEIGHT]: panelHeight }); } catch { }
      syncPanelAnchors();
    };
    resizer.addEventListener('pointerup', endResize);
    resizer.addEventListener('pointercancel', endResize);

    window.addEventListener('message', e => {
      if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
      const d = e.data;
      if (!d || typeof d !== 'object') return;

      if (d.type === M_INLINE_INSERT) {
        const ta = findMessageTextarea();
        const result = insertIntoMessageTextarea(ta, d.code, lastCaret);
        if (result.success) {
          lastCaret = { start: result.caret, end: result.caret };
        }
        postToPanel({
          type: M_INLINE_INSERT_RESULT,
          requestId: d.requestId,
          success: result.success,
        });
        return;
      }

      if (d.type === 'latex-music-sync') {
        forwardToFloatingPanel(d);
        return;
      }

      if (d.type === 'latex-panel-sync-engine' && typeof d.engine === 'string') {
        const nextEng = (d.engine === 'katex' || d.engine === 'classic' || d.engine === 'cm' || d.engine === 'busytex') ? d.engine : 'latex';
        mathEngine = nextEng;
        hasStoredMathEngine = true;
        try { storageLocal?.set({ [K_MATH_ENGINE]: nextEng }); } catch { }
        applyInlineHostForumEngine(nextEng);
        return;
      }

      if (d.type === 'latex-panel-sync-busytex-fallback' && typeof d.fallbackEngine === 'string') {
        const nextFb = (d.fallbackEngine === 'none' || d.fallbackEngine === 'latex' || d.fallbackEngine === 'katex' || d.fallbackEngine === 'cm') ? d.fallbackEngine : 'classic';
        busytexFallbackEngine = nextFb;
        hasStoredFallback = true;
        try { storageLocal?.set({ [K_BUSYTEX_FALLBACK]: nextFb }); } catch { }
        applyInlineHostFallback(nextFb);
        return;
      }

      if (d.type === 'latex-panel-sync-forum-override' && typeof d.enabled === 'boolean') {
        const nextOv = d.enabled !== false;
        forumOverrideEnabled = nextOv;
        hasStoredForumOverride = true;
        try { storageLocal?.set({ [K_FORUM_OVERRIDE]: nextOv }); } catch { }
        void applyInlineHostForumOverride(nextOv);
        return;
      }

      if (d.type === 'latex-panel-ready') {
        initialStoragePromise.then(() => {
          if (!storageOnChanged) {
            const patch = {};
            if (!hasStoredMathEngine && typeof d.mathEngine === 'string') {
              const adoptedEng = (d.mathEngine === 'katex' || d.mathEngine === 'classic' || d.mathEngine === 'cm' || d.mathEngine === 'busytex') ? d.mathEngine : 'latex';
              mathEngine = adoptedEng;
              hasStoredMathEngine = true;
              patch[K_MATH_ENGINE] = adoptedEng;
              applyInlineHostForumEngine(adoptedEng);
            }
            if (!hasStoredFallback && typeof d.busytexFallbackEngine === 'string') {
              const adoptedFb = (d.busytexFallbackEngine === 'none' || d.busytexFallbackEngine === 'latex' || d.busytexFallbackEngine === 'katex' || d.busytexFallbackEngine === 'cm') ? d.busytexFallbackEngine : 'classic';
              busytexFallbackEngine = adoptedFb;
              hasStoredFallback = true;
              patch[K_BUSYTEX_FALLBACK] = adoptedFb;
              applyInlineHostFallback(adoptedFb);
            }
            if (!hasStoredForumOverride && typeof d.forumOverrideEnabled === 'boolean') {
              forumOverrideEnabled = d.forumOverrideEnabled;
              hasStoredForumOverride = true;
              patch[K_FORUM_OVERRIDE] = d.forumOverrideEnabled;
              void applyInlineHostForumOverride(d.forumOverrideEnabled);
            }
            if (Object.keys(patch).length > 0) {
              try { storageLocal?.set(patch); } catch { }
            }
          }
          syncAllToIframe();
          scheduleHorizontalSync();
        });
        return;
      }
      if (d.type === 'latex-panel-header-btn-scale') {
        applyHeaderBtnScale(d.scale);
        return;
      }
      if (d.type === 'latex-request-anchors') {
        syncPanelAnchors();
        return;
      }
      if (d.type === 'latex-panel-tutorial-state') {
        tutorialActive = Boolean(d.active);
        tutorialTargets = Array.isArray(d.targets) ? d.targets : null;
        tutorialToken = Number(d.token) || 0;
        syncTutorialHostHighlight(tutorialTargets, tutorialToken, true);
        return;
      }
      if (d.type === 'latex-panel-reader-mode') {
        const isReader = Boolean(d.active);
        wrapper.classList.toggle('mgi-reader-mode', isReader);
        if (isReader) {
          preReaderHeight = panelHeight;
          preReaderCollapsed = collapsed;
          collapsed = false;
          panelHeight = Math.max(panelHeight, Math.min(680, Math.round((window.innerHeight || 800) * 0.72)));
          applyWrapperHeight();
        } else if (preReaderHeight !== null) {
          panelHeight = preReaderHeight;
          collapsed = preReaderCollapsed;
          preReaderHeight = null;
          applyWrapperHeight();
          requestAnimationFrame(syncPanelAnchors);
        } else {
          requestAnimationFrame(syncPanelAnchors);
        }
        return;
      }
      if (d.type === M_POPUP_STATE) {
        const prevWpActive = wallpaperActive;
        const prevWpTheme = wallpaperEffectiveTheme;
        const prevThemeLocked = themeLocked;
        wallpaperActive = Boolean(d.wallpaperActive);
        wallpaperEffectiveTheme = (wallpaperActive && (d.effectiveTheme === 'light' || d.effectiveTheme === 'dark'))
          ? d.effectiveTheme
          : null;
        themeLocked = Boolean(d.themeLocked);
        btnSettings.classList.toggle('mgi-active', Boolean(d.settingsOpen));
        btnRecent.classList.toggle('mgi-active', Boolean(d.recentOpen));
        btnNotepad.classList.toggle('mgi-active', Boolean(d.notepadOpen));
        btnWallpaper.classList.toggle('mgi-active', Boolean(d.wallpaperOpen || d.wallpaperActive));
        btnMusic.classList.toggle('mgi-active', Boolean(d.musicPlaying));
        btnMusic.classList.toggle('is-playing', Boolean(d.musicPlaying));
        btnMusic.classList.toggle('is-waiting', Boolean(d.musicWaiting && !d.musicPlaying));
        if (wallpaperActive !== prevWpActive || wallpaperEffectiveTheme !== prevWpTheme || themeLocked !== prevThemeLocked) {
          syncBarStates();
        }
        if (typeof d.notepadViewMode === 'string' || typeof d.editorViewMode === 'string') {
          const inReader = Boolean(d.notepadOpen ? d.notepadViewMode === 'reader' : d.editorViewMode === 'reader');
          const wasReader = wrapper.classList.contains('mgi-reader-mode');
          if (inReader !== wasReader) {
            wrapper.classList.toggle('mgi-reader-mode', inReader);
            if (!inReader) requestAnimationFrame(syncPanelAnchors);
          }
        }
        return;
      }
      if (d.type === M_SCROLL) {
        window.scrollBy({ left: d.deltaX || 0, top: d.deltaY || 0, behavior: 'auto' });
        return;
      }
      if (d.type === M_ACTION && d.action === 'reset-inline-height') {
        resetInlineHeight();
        return;
      }
      if (d.type === M_SIZE && typeof d.height === 'number' && d.height > 0) {
        dynamicMinH = Math.max(MIN_HEIGHT, Math.min(540, Math.round(d.height)));
        const vpMax = getViewportMaxHeight();
        const minBound = Math.min(dynamicMinH, vpMax);
        const curH = hasCustomHeight ? panelHeight : getDefaultHeight();
        if (!collapsed && curH < minBound) {
          panelHeight = minBound;
          applyWrapperHeight();
        }
      }
    });

    applyInlineFonts();
    applyWrapperHeight();
    syncBarStates();
    scheduleHorizontalSync();

    try {
      if (!storageLocal?.get) {
        initialStorageResolve?.();
      } else {
        storageLocal.get(
          [K_THEME, K_HEIGHT, K_COLLAPSED, K_TB_HIDDEN, K_PV_HIDDEN, K_ACT_HIDDEN, K_HDR_SCALE, K_HDR_AUTO, K_SANS_FONT, K_MONO_FONT, K_MATH_ENGINE, K_BUSYTEX_FALLBACK, K_FORUM_OVERRIDE],
          res => {
            res = res || {};
            theme = res[K_THEME] === 'light' ? 'light' : 'dark';
            if (typeof res[K_HEIGHT] === 'number' && Number.isFinite(res[K_HEIGHT]) && res[K_HEIGHT] > 0) {
              hasCustomHeight = true;
              panelHeight = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(res[K_HEIGHT])));
            } else {
              hasCustomHeight = false;
              panelHeight = getDefaultHeight();
            }
            collapsed = Boolean(res[K_COLLAPSED]);
            toolbarHidden = Boolean(res[K_TB_HIDDEN]);
            previewHidden = Boolean(res[K_PV_HIDDEN]);
            actionsHidden = Boolean(res[K_ACT_HIDDEN]);
            if (typeof res[K_SANS_FONT] === 'string') sansFont = res[K_SANS_FONT];
            if (typeof res[K_MONO_FONT] === 'string') monoFont = res[K_MONO_FONT];
            if (typeof res[K_MATH_ENGINE] === 'string') {
              hasStoredMathEngine = true;
              mathEngine = (res[K_MATH_ENGINE] === 'katex' || res[K_MATH_ENGINE] === 'latex' || res[K_MATH_ENGINE] === 'busytex' || res[K_MATH_ENGINE] === 'classic') ? res[K_MATH_ENGINE] : 'cm';
            }
            if (typeof res[K_BUSYTEX_FALLBACK] === 'string') {
              hasStoredFallback = true;
              busytexFallbackEngine = (res[K_BUSYTEX_FALLBACK] === 'classic' || res[K_BUSYTEX_FALLBACK] === 'latex' || res[K_BUSYTEX_FALLBACK] === 'katex' || res[K_BUSYTEX_FALLBACK] === 'cm') ? res[K_BUSYTEX_FALLBACK] : 'none';
            }
            if (typeof res[K_FORUM_OVERRIDE] === 'boolean') {
              hasStoredForumOverride = true;
              forumOverrideEnabled = res[K_FORUM_OVERRIDE];
            }
            applyInlineFonts();
            if (res[K_HDR_AUTO] === false && typeof res[K_HDR_SCALE] === 'number') {
              applyHeaderBtnScale(res[K_HDR_SCALE]);
            }
            applyWrapperHeight();
            syncBarStates();
            initialStorageResolve?.();
            syncAllToIframe();
            scheduleHorizontalSync();
          }
        );
      }

      if (storageOnChanged) {
        storageOnChanged.addListener((changes, area) => {
          if (area !== 'local') return;
          if (changes[K_THEME]) theme = changes[K_THEME].newValue === 'light' ? 'light' : 'dark';
          if (changes[K_HEIGHT]) {
            const nv = changes[K_HEIGHT].newValue;
            if (typeof nv === 'number' && Number.isFinite(nv) && nv > 0) {
              hasCustomHeight = true;
              panelHeight = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(nv)));
            } else {
              hasCustomHeight = false;
              panelHeight = getDefaultHeight();
            }
            applyWrapperHeight();
          }
          if (changes[K_COLLAPSED]) {
            collapsed = Boolean(changes[K_COLLAPSED].newValue);
            applyWrapperHeight();
          }
          if (changes[K_TB_HIDDEN]) toolbarHidden = Boolean(changes[K_TB_HIDDEN].newValue);
          if (changes[K_PV_HIDDEN]) previewHidden = Boolean(changes[K_PV_HIDDEN].newValue);
          if (changes[K_ACT_HIDDEN]) actionsHidden = Boolean(changes[K_ACT_HIDDEN].newValue);
          if (changes[K_SANS_FONT]) { sansFont = changes[K_SANS_FONT].newValue || 'default'; applyInlineFonts(); }
          if (changes[K_MONO_FONT]) { monoFont = changes[K_MONO_FONT].newValue || 'default'; applyInlineFonts(); }
          if (changes[K_HDR_SCALE] && typeof changes[K_HDR_SCALE].newValue === 'number') {
            applyHeaderBtnScale(changes[K_HDR_SCALE].newValue);
          }
          if (changes[K_MATH_ENGINE] && typeof changes[K_MATH_ENGINE].newValue === 'string') {
            hasStoredMathEngine = true;
            mathEngine = (changes[K_MATH_ENGINE].newValue === 'katex' || changes[K_MATH_ENGINE].newValue === 'latex' || changes[K_MATH_ENGINE].newValue === 'busytex' || changes[K_MATH_ENGINE].newValue === 'classic') ? changes[K_MATH_ENGINE].newValue : 'cm';
          }
          if (changes[K_BUSYTEX_FALLBACK] && typeof changes[K_BUSYTEX_FALLBACK].newValue === 'string') {
            hasStoredFallback = true;
            busytexFallbackEngine = (changes[K_BUSYTEX_FALLBACK].newValue === 'classic' || changes[K_BUSYTEX_FALLBACK].newValue === 'latex' || changes[K_BUSYTEX_FALLBACK].newValue === 'katex' || changes[K_BUSYTEX_FALLBACK].newValue === 'cm') ? changes[K_BUSYTEX_FALLBACK].newValue : 'none';
          }
          if (changes[K_FORUM_OVERRIDE] && typeof changes[K_FORUM_OVERRIDE].newValue === 'boolean') {
            hasStoredForumOverride = true;
            forumOverrideEnabled = changes[K_FORUM_OVERRIDE].newValue;
          }
          syncBarStates();
        });
      }
    } catch {
      initialStorageResolve?.();
    }
    window.addEventListener('pagehide', () => {
      postToPanel({ type: M_ACTION, action: 'music-handoff' });
    });
  }

  function tryBoot() {
    const messageBox = findMessageBox();
    if (messageBox) {
      mount(messageBox);
      return true;
    }
    return false;
  }

  if (!tryBoot()) {
    let observer = null;
    const stopWait = () => {
      if (observer) {
        try { observer.disconnect(); } catch { }
        observer = null;
      }
    };
    const attempt = () => {
      if (tryBoot()) stopWait();
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attempt, { once: true });
    }
    if (typeof MutationObserver === 'function' && document.documentElement) {
      observer = new MutationObserver(attempt);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(stopWait, 15000);
    }
  }
})();
