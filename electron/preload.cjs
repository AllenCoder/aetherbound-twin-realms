const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aetherDesktop', {
  isDesktop: true,
  platform: process.platform,
  arch: process.arch,
  toggleFullscreen: () => ipcRenderer.send('toggle-fullscreen'),
  quitApp: () => ipcRenderer.send('quit-app'),
});
