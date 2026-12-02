const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('chordlabDesktop', {
  getInfo: () => ipcRenderer.invoke('updater:info'),
  check: () => ipcRenderer.invoke('updater:check'),
  install: () => ipcRenderer.invoke('updater:install'),
  setToken: (t) => ipcRenderer.invoke('updater:setToken', t),
  onStatus: (cb) => { const h = (_e, s) => cb(s); ipcRenderer.on('updater:status', h); return () => ipcRenderer.removeListener('updater:status', h); },
});
