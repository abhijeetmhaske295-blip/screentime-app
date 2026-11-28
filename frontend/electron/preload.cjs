const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('screenTimeDesktop', {
  platform: process.platform,
  openDashboard: () => ipcRenderer.send('open-dashboard'),
  hideWidget: () => ipcRenderer.send('hide-widget'),
  getAutoLaunch: () => ipcRenderer.invoke('get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-auto-launch', enabled)
});