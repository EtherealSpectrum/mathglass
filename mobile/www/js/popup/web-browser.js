import { KEYS, DEFAULTS } from '../core/constants.js';
import { $, on } from '../core/dom.js';
import { get, set, mirrorGet } from '../core/storage.js';

const DEFAULT_FORUM_URL = DEFAULTS.forumLastUrl || 'https://www.mathematica.gr/forum/';

let overlayEl = null;
let tabsEl = null;
let viewportEl = null;
let urlInputEl = null;
let secIconEl = null;
let backBtnEl = null;
let fwdBtnEl = null;
let reloadBtnEl = null;
let menuEl = null;
let newTabViewEl = null;
let externalBannerEl = null;

let webOpen = false;
let tabs = [];
let activeTabId = null;
let nextTabSeq = 1;

function isBlankUrl(url) {
  const s = String(url || '').trim().toLowerCase();
  return !s || s === 'about:blank';
}

export function normalizeWebUrl(rawUrl, fallback = 'about:blank') {
  const s = String(rawUrl || '').trim();
  if (!s) return fallback;
  if (s.toLowerCase() === 'about:blank') return 'about:blank';
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
    const parsed = new URL(withProto);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch { }
  return fallback;
}

function getTabTitleFromUrl(url) {
  if (isBlankUrl(url)) return 'Νέα καρτέλα';
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') + (u.pathname !== '/' ? u.pathname : '');
  } catch {
    return url;
  }
}

async function readSavedLastUrl() {
  const cached = mirrorGet(KEYS.forumLastUrl);
  if (typeof cached === 'string' && /^https?:\/\//i.test(cached)) return cached;
  try {
    const stored = await get([KEYS.forumLastUrl]);
    const val = stored?.[KEYS.forumLastUrl];
    if (typeof val === 'string' && /^https?:\/\//i.test(val)) return val;
  } catch { }
  return DEFAULT_FORUM_URL;
}

function persistLastUrl(url) {
  if (isBlankUrl(url) || !/^https?:\/\//i.test(url)) return;
  set(KEYS.forumLastUrl, url);
}

function openExternalTab(url) {
  const target = isBlankUrl(url) ? DEFAULT_FORUM_URL : url;
  const tabsApi = (typeof browser !== 'undefined' && browser.tabs?.create)
    ? browser.tabs
    : (typeof chrome !== 'undefined' && chrome.tabs?.create ? chrome.tabs : null);
  if (tabsApi) {
    try { tabsApi.create({ url: target }); return; } catch { }
  }
  const link = document.createElement('a');
  link.href = target;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}

function getActiveTab() {
  return tabs.find(t => t.id === activeTabId) || null;
}

function renderTabsUi() {
  if (!tabsEl) return;
  const frag = document.createDocumentFragment();
  for (const tab of tabs) {
    const btn = document.createElement('div');
    btn.className = 'mg-chrome-tab' + (tab.id === activeTabId ? ' active' : '');
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(tab.id === activeTabId));
    btn.title = tab.title || getTabTitleFromUrl(tab.url);

    const label = document.createElement('span');
    label.className = 'mg-chrome-tab-title';
    label.textContent = tab.title || getTabTitleFromUrl(tab.url);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'mg-chrome-tab-close';
    closeBtn.title = 'Κλείσιμο καρτέλας';
    closeBtn.setAttribute('aria-label', 'Κλείσιμο καρτέλας');
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', e => {
      e.stopPropagation();
      closeTab(tab.id);
    });

    btn.addEventListener('click', () => activateTab(tab.id));
    btn.append(label, closeBtn);
    frag.appendChild(btn);
  }
  tabsEl.replaceChildren(frag);
}

function syncNavControls() {
  const tab = getActiveTab();
  const curUrl = tab ? tab.url : 'about:blank';
  const blank = isBlankUrl(curUrl);
  if (backBtnEl) backBtnEl.disabled = !tab || tab.historyIndex <= 0;
  if (fwdBtnEl) fwdBtnEl.disabled = !tab || tab.historyIndex >= tab.history.length - 1;
  if (reloadBtnEl) reloadBtnEl.disabled = !tab;
  if (urlInputEl && document.activeElement !== urlInputEl) {
    urlInputEl.value = blank ? '' : curUrl;
  }
  if (secIconEl) {
    const isHttps = /^https:\/\//i.test(curUrl);
    secIconEl.classList.toggle('is-https', isHttps);
    secIconEl.title = isHttps ? 'Ασφαλής σύνδεση HTTPS' : (blank ? 'Νέα καρτέλα' : 'Σύνδεση Web');
  }
  if (newTabViewEl) {
    newTabViewEl.classList.toggle('active', blank);
  }
  if (externalBannerEl) {
    externalBannerEl.style.display = blank ? 'none' : 'flex';
  }
  for (const t of tabs) {
    t.iframe?.classList.toggle('active', t.id === activeTabId && !isBlankUrl(t.url));
  }
}

function navigateTab(tab, rawUrl, { pushHistory = true } = {}) {
  if (!tab) return;
  const nextUrl = normalizeWebUrl(rawUrl, DEFAULT_FORUM_URL);
  if (pushHistory) {
    if (tab.historyIndex < tab.history.length - 1) {
      tab.history = tab.history.slice(0, tab.historyIndex + 1);
    }
    if (tab.history[tab.history.length - 1] !== nextUrl) {
      tab.history.push(nextUrl);
      tab.historyIndex = tab.history.length - 1;
    }
  }
  tab.url = nextUrl;
  tab.title = getTabTitleFromUrl(nextUrl);

  if (tab.iframe) {
    if (isBlankUrl(nextUrl)) {
      tab.iframe.src = 'about:blank';
    } else {
      tab.iframe.src = nextUrl;
      persistLastUrl(nextUrl);
    }
  }
  renderTabsUi();
  syncNavControls();
}

function createTab(initialUrl = 'about:blank', activate = true) {
  ensureMounted();
  const id = `mg-web-tab-${nextTabSeq++}`;
  const cleanUrl = normalizeWebUrl(initialUrl, 'about:blank');

  const iframe = document.createElement('iframe');
  iframe.className = 'mg-chrome-frame';
  iframe.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
  iframe.setAttribute('allow', 'clipboard-write; fullscreen');
  iframe.src = isBlankUrl(cleanUrl) ? 'about:blank' : cleanUrl;

  const tab = {
    id,
    url: cleanUrl,
    title: getTabTitleFromUrl(cleanUrl),
    history: [cleanUrl],
    historyIndex: 0,
    iframe,
  };

  iframe.addEventListener('load', () => {
    try {
      const href = iframe.contentWindow?.location?.href;
      if (href && /^https?:\/\//i.test(href) && href !== tab.url) {
        if (tab.historyIndex < tab.history.length - 1) {
          tab.history = tab.history.slice(0, tab.historyIndex + 1);
        }
        tab.history.push(href);
        tab.historyIndex = tab.history.length - 1;
        tab.url = href;
        persistLastUrl(href);
      }
      const docTitle = iframe.contentDocument?.title;
      if (docTitle && docTitle.trim()) tab.title = docTitle.trim();
      else tab.title = getTabTitleFromUrl(tab.url);
    } catch {
      tab.title = getTabTitleFromUrl(tab.url);
    }
    renderTabsUi();
    if (tab.id === activeTabId) syncNavControls();
  });

  tabs.push(tab);
  viewportEl.appendChild(iframe);
  if (!isBlankUrl(cleanUrl)) persistLastUrl(cleanUrl);
  if (activate) activateTab(id);
  else renderTabsUi();
  return tab;
}

function activateTab(tabId) {
  const tab = tabs.find(t => t.id === tabId);
  if (!tab) return;
  activeTabId = tab.id;
  if (!isBlankUrl(tab.url)) persistLastUrl(tab.url);
  renderTabsUi();
  syncNavControls();
}

function closeTab(tabId) {
  const idx = tabs.findIndex(t => t.id === tabId);
  if (idx === -1) return;
  const [removed] = tabs.splice(idx, 1);
  if (removed?.iframe) {
    try { removed.iframe.src = 'about:blank'; } catch { }
    removed.iframe.remove();
    removed.iframe = null;
  }
  if (!tabs.length) {
    closeWebBrowser();
    return;
  }
  if (activeTabId === tabId) {
    const nextTab = tabs[Math.min(idx, tabs.length - 1)];
    activeTabId = nextTab.id;
  }
  renderTabsUi();
  syncNavControls();
}

function ensureMounted() {
  if (overlayEl && document.body.contains(overlayEl)) return;
  overlayEl = document.createElement('section');
  overlayEl.id = 'mg-web-browser';
  overlayEl.className = 'mg-chrome-browser';
  overlayEl.setAttribute('aria-label', 'Λειτουργία Web MathGlass');
  overlayEl.setAttribute('aria-hidden', 'true');

  overlayEl.innerHTML = `
    <div class="mg-chrome-topbar">
      <div class="mg-chrome-tabstrip">
        <button type="button" class="mg-chrome-back-app" id="mg-web-back-to-app" title="Επιστροφή στο MathGlass (Alt+W)">
          ← MathGlass
        </button>
        <div class="mg-chrome-tabs" id="mg-web-tabs" role="tablist" aria-label="Καρτέλες περιήγησης"></div>
        <button type="button" class="mg-chrome-newtab-btn" id="mg-web-new-tab" title="Νέα καρτέλα" aria-label="Νέα καρτέλα">+</button>
      </div>
      <div class="mg-chrome-navrow">
        <button type="button" class="mg-chrome-nav-btn" id="mg-web-nav-back" title="Πίσω" aria-label="Πίσω">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <button type="button" class="mg-chrome-nav-btn" id="mg-web-nav-fwd" title="Μπροστά" aria-label="Μπροστά">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
        <button type="button" class="mg-chrome-nav-btn" id="mg-web-nav-reload" title="Ανανέωση" aria-label="Ανανέωση">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
        </button>
        <button type="button" class="mg-chrome-nav-btn" id="mg-web-nav-home" title="Αρχική mathematica.gr" aria-label="Αρχική">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
        </button>
        <form class="mg-chrome-omnibox" id="mg-web-omnibox-form" autocomplete="off">
          <span class="mg-chrome-sec-icon" id="mg-web-sec-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          </span>
          <input type="text" class="mg-chrome-url-input" id="mg-web-url-input" placeholder="Πληκτρολογήστε διεύθυνση URL..." aria-label="Γραμμή διεύθυνσης">
        </form>
        <button type="button" class="mg-chrome-nav-btn" id="mg-web-more-btn" title="Περισσότερες επιλογές" aria-label="Μενού επιλογών" aria-expanded="false">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
        </button>
        <div class="mg-chrome-menu" id="mg-web-more-menu" role="menu">
          <button type="button" id="mg-web-menu-newtab">Νέα καρτέλα</button>
          <button type="button" id="mg-web-menu-ext">Άνοιγμα σε εξωτερική καρτέλα</button>
          <button type="button" id="mg-web-menu-closetab">Κλείσιμο τρέχουσας καρτέλας</button>
          <button type="button" id="mg-web-menu-exit">Επιστροφή στο MathGlass (Alt+W)</button>
        </div>
      </div>
    </div>
    <div class="mg-chrome-viewport" id="mg-web-viewport">
      <div class="mg-chrome-newtab" id="mg-web-newtab-view">
        <div class="mg-chrome-newtab-card">
          <h3>Νέα Καρτέλα · MathGlass Web</h3>
          <p>Πληκτρολογήστε οποιαδήποτε διεύθυνση στη γραμμή URL επάνω ή ανοίξτε απευθείας το φόρουμ mathematica.gr.</p>
          <div class="mg-chrome-newtab-actions">
            <button type="button" class="action primary" id="mg-web-nt-forum">Άνοιγμα mathematica.gr</button>
            <button type="button" class="action ghost" id="mg-web-nt-ext">Εξωτερική καρτέλα</button>
          </div>
        </div>
      </div>
      <div class="mg-chrome-frame-banner" id="mg-web-external-banner">
        <span>Δεν φορτώνει εντός πλαισίου;</span>
        <button type="button" id="mg-web-banner-ext">Άνοιγμα εξωτερικά</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlayEl);
  tabsEl = $('#mg-web-tabs');
  viewportEl = $('#mg-web-viewport');
  urlInputEl = $('#mg-web-url-input');
  secIconEl = $('#mg-web-sec-icon');
  backBtnEl = $('#mg-web-nav-back');
  fwdBtnEl = $('#mg-web-nav-fwd');
  reloadBtnEl = $('#mg-web-nav-reload');
  menuEl = $('#mg-web-more-menu');
  newTabViewEl = $('#mg-web-newtab-view');
  externalBannerEl = $('#mg-web-external-banner');

  $('#mg-web-back-to-app')?.addEventListener('click', () => closeWebBrowser());
  $('#mg-web-new-tab')?.addEventListener('click', () => createTab('about:blank', true));

  backBtnEl?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || tab.historyIndex <= 0) return;
    tab.historyIndex -= 1;
    navigateTab(tab, tab.history[tab.historyIndex], { pushHistory: false });
  });

  fwdBtnEl?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || tab.historyIndex >= tab.history.length - 1) return;
    tab.historyIndex += 1;
    navigateTab(tab, tab.history[tab.historyIndex], { pushHistory: false });
  });

  reloadBtnEl?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab) return;
    if (isBlankUrl(tab.url)) {
      syncNavControls();
      return;
    }
    try { tab.iframe.src = tab.url; } catch { }
  });

  $('#mg-web-nav-home')?.addEventListener('click', () => {
    const tab = getActiveTab() || createTab('about:blank', true);
    navigateTab(tab, DEFAULT_FORUM_URL, { pushHistory: true });
  });

  $('#mg-web-omnibox-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const tab = getActiveTab() || createTab('about:blank', true);
    const raw = (urlInputEl?.value || '').trim();
    if (!raw) return;
    navigateTab(tab, raw, { pushHistory: true });
    urlInputEl?.blur();
  });

  urlInputEl?.addEventListener('focus', () => {
    try { urlInputEl.select(); } catch { }
  });

  const closeMenu = () => {
    menuEl?.classList.remove('active');
    $('#mg-web-more-btn')?.setAttribute('aria-expanded', 'false');
  };

  $('#mg-web-more-btn')?.addEventListener('click', e => {
    e.stopPropagation();
    const open = !menuEl?.classList.contains('active');
    menuEl?.classList.toggle('active', open);
    $('#mg-web-more-btn')?.setAttribute('aria-expanded', String(open));
  });

  overlayEl.addEventListener('click', e => {
    if (!e.target?.closest?.('#mg-web-more-btn, #mg-web-more-menu')) closeMenu();
  });

  $('#mg-web-menu-newtab')?.addEventListener('click', () => { closeMenu(); createTab('about:blank', true); });
  $('#mg-web-menu-ext')?.addEventListener('click', () => { closeMenu(); openExternalTab(getActiveTab()?.url); });
  $('#mg-web-menu-closetab')?.addEventListener('click', () => { closeMenu(); if (activeTabId) closeTab(activeTabId); });
  $('#mg-web-menu-exit')?.addEventListener('click', () => { closeMenu(); closeWebBrowser(); });

  $('#mg-web-nt-forum')?.addEventListener('click', () => {
    const tab = getActiveTab() || createTab('about:blank', true);
    navigateTab(tab, DEFAULT_FORUM_URL, { pushHistory: true });
  });
  $('#mg-web-nt-ext')?.addEventListener('click', () => openExternalTab(DEFAULT_FORUM_URL));
  $('#mg-web-banner-ext')?.addEventListener('click', () => openExternalTab(getActiveTab()?.url));
}

export function isWebBrowserOpen() {
  return webOpen;
}

export async function openWebBrowser(explicitUrl = '') {
  ensureMounted();
  const hasExplicit = typeof explicitUrl === 'string' && explicitUrl.trim().length > 0;
  const targetUrl = hasExplicit ? normalizeWebUrl(explicitUrl, DEFAULT_FORUM_URL) : await readSavedLastUrl();

  webOpen = true;
  document.documentElement.setAttribute('data-web-mode', 'true');
  document.body.classList.add('web-mode-open');
  window.__enterMobileWebMode?.();
  overlayEl.classList.add('active');
  overlayEl.setAttribute('aria-hidden', 'false');

  if (!tabs.length) {
    createTab(targetUrl, true);
  } else if (hasExplicit) {
    const tab = getActiveTab() || tabs[0];
    activeTabId = tab.id;
    navigateTab(tab, targetUrl, { pushHistory: true });
  } else {
    renderTabsUi();
    syncNavControls();
  }
  return true;
}

export function closeWebBrowser() {
  if (!webOpen) return false;
  webOpen = false;
  menuEl?.classList.remove('active');
  if (overlayEl) {
    overlayEl.classList.remove('active');
    overlayEl.setAttribute('aria-hidden', 'true');
  }
  document.documentElement.setAttribute('data-web-mode', 'false');
  document.body.classList.remove('web-mode-open');
  window.__exitMobileWebMode?.();
  requestAnimationFrame(() => window.__focusActiveEditor?.());
  return true;
}

export async function toggleWebBrowser(explicitUrl = '') {
  if (webOpen) return closeWebBrowser();
  await openWebBrowser(explicitUrl);
  return true;
}

export function initWebBrowser(ac) {
  window.__isWebBrowserOpen = isWebBrowserOpen;
  window.__openWebBrowser = openWebBrowser;
  window.__closeWebBrowser = closeWebBrowser;
  window.__toggleWebBrowser = toggleWebBrowser;

  on(document, 'keydown', e => {
    if (!webOpen) return;
    if (e.key === 'Escape') {
      if (menuEl?.classList.contains('active')) {
        menuEl.classList.remove('active');
        return;
      }
      e.preventDefault();
      closeWebBrowser();
    }
  }, false, ac?.signal);

  ac?.signal?.addEventListener?.('abort', () => {
    webOpen = false;
    for (const tab of tabs) {
      if (tab.iframe) {
        try { tab.iframe.src = 'about:blank'; } catch { }
        tab.iframe.remove();
      }
    }
    tabs = [];
    activeTabId = null;
    document.documentElement.setAttribute('data-web-mode', 'false');
    document.body.classList.remove('web-mode-open');
    overlayEl?.remove();
    overlayEl = null;
  }, { once: true });
}
