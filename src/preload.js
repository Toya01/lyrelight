const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('verci', {
  onTrack: (cb) => ipcRenderer.on('track', (_e, d) => cb(d)),
  onSettings: (cb) => ipcRenderer.on('settings', (_e, d) => cb(d)),
  toggleFullscreen: () => ipcRenderer.send('toggle-fs'),
  setSetting: (k, v) => ipcRenderer.send('set-setting', k, v),
  redeem: (code) => ipcRenderer.invoke('redeem', code),
  openLicense: () => ipcRenderer.send('open-license'),
  closeLicense: () => ipcRenderer.send('close-license'),
  readClipboard: () => ipcRenderer.invoke('clipboard-read'),
  getKey: () => ipcRenderer.invoke('get-key'),
  refresh: () => ipcRenderer.send('refresh'),
  onFullscreen: (cb) => ipcRenderer.on('fs', (_e, v) => cb(v)),
  ready: () => ipcRenderer.send('ready'),
});
