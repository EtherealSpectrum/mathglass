const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('mathglassDesktop', {
  isDesktop: true,
  platform: process.platform,
  winAction: action => ipcRenderer.send('mathglass:win-action', action),
  getBounds: () => ipcRenderer.invoke('mathglass:get-bounds'),
  setBounds: bounds => ipcRenderer.send('mathglass:resize-bounds', bounds),
  setWindowSize: opts => ipcRenderer.send('mathglass:set-window-size', opts),
  getState: () => ipcRenderer.invoke('mathglass:get-state'),
  startDrag: () => ipcRenderer.send('mathglass:drag-start'),
  dragMove: () => ipcRenderer.send('mathglass:drag-move'),
  endDrag: () => ipcRenderer.send('mathglass:drag-end'),
  snapZone: zone => ipcRenderer.send('mathglass:snap-zone', zone),
  openExternal: url => ipcRenderer.send('mathglass:open-external', url),
  openForum: url => ipcRenderer.send('mathglass:open-forum', url),
  toggleForum: url => ipcRenderer.send('mathglass:toggle-forum', url),
  getSharedPrefs: keys => ipcRenderer.invoke('mathglass:get-shared-prefs', keys),
  syncSharedPrefs: patch => ipcRenderer.send('mathglass:sync-shared-prefs', patch),
  onSharedPrefsChanged: cb => {
    const fn = (_e, patch) => cb?.(patch);
    ipcRenderer.on('mathglass:shared-prefs-changed', fn);
    return () => ipcRenderer.removeListener('mathglass:shared-prefs-changed', fn);
  },
  setBlur: payload => ipcRenderer.send('mathglass:set-blur', payload),
  setSamplerConfig: cfg => ipcRenderer.send('mathglass:set-sampler-config', cfg),
  fetchImageDataUrl: url => ipcRenderer.invoke('mathglass:fetch-image-data-url', url),
  pickLocalImage: () => ipcRenderer.invoke('mathglass:pick-local-image'),
  getPathForFile: file => {
    try { return typeof webUtils?.getPathForFile === 'function' ? (webUtils.getPathForFile(file) || '') : ''; } catch { return ''; }
  },
  onWindowState: cb => {
    const fn = (_e, st) => cb?.(st);
    ipcRenderer.on('mathglass:window-state', fn);
    return () => ipcRenderer.removeListener('mathglass:window-state', fn);
  },
  onBgLuminance: cb => {
    const fn = (_e, payload) => cb?.(payload);
    ipcRenderer.on('mathglass:bg-luminance', fn);
    return () => ipcRenderer.removeListener('mathglass:bg-luminance', fn);
  },
  onShortcut: cb => {
    const fn = (_e, payload) => cb?.(payload);
    ipcRenderer.on('mathglass:shortcut', fn);
    return () => ipcRenderer.removeListener('mathglass:shortcut', fn);
  },
  getUpdateCapabilities: () => ipcRenderer.invoke('mathglass:get-update-capabilities'),
  downloadAndInstallUpdate: payload => ipcRenderer.invoke('mathglass:download-and-install-update', payload),
  onUpdateEvent: cb => {
    const fn = (_e, payload) => cb?.(payload);
    ipcRenderer.on('mathglass:update-event', fn);
    return () => ipcRenderer.removeListener('mathglass:update-event', fn);
  },
});
