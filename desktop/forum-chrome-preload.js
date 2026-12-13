const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mathglassForumChrome', {
  ready: () => ipcRenderer.send('mathglass:forum-chrome-ready'),
  newTab: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'new-tab' }),
  activateTab: tabId => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'activate-tab', tabId }),
  closeTab: tabId => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'close-tab', tabId }),
  back: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'back' }),
  forward: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'forward' }),
  reload: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'reload' }),
  home: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'home' }),
  navigate: url => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'navigate', url }),
  openExternal: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'open-external' }),
  popupMenu: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'popup-menu' }),
  closeBrowser: () => ipcRenderer.send('mathglass:forum-chrome-action', { type: 'close-browser' }),
  onState: cb => {
    const fn = (_e, payload) => cb?.(payload);
    ipcRenderer.on('mathglass:forum-chrome-state', fn);
    return () => ipcRenderer.removeListener('mathglass:forum-chrome-state', fn);
  },
});
