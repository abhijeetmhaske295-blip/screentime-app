const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenTimeDesktop', {
  platform: process.platform,
  getAutoLaunch: () => ipcRenderer.invoke('get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-auto-launch', enabled)
});