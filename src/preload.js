'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['player', 'queue', 'auth', 'toast', 'settings', 'navigate', 'engine', 'overlay', 'login-blocked'];

contextBridge.exposeInMainWorld('ytm', {
  api: (method, ...args) => ipcRenderer.invoke('api', method, ...args),
  cmd: (name, ...args) => ipcRenderer.invoke('cmd', name, ...args),
  color: (url) => ipcRenderer.invoke('color', url),
  getState: () => ipcRenderer.invoke('getState'),
  setSettings: (patch) => ipcRenderer.invoke('settings', patch),
  login: () => ipcRenderer.invoke('login'),
  logout: () => ipcRenderer.invoke('logout'),
  importCookies: (text) => ipcRenderer.invoke('import-cookies', text),
  openInBrowser: () => ipcRenderer.send('open-ytm-browser'),
  win: (action) => ipcRenderer.send('win', action),
  navigateMain: (route) => ipcRenderer.send('navigate-main', route),
  copy: (text) => ipcRenderer.send('copy', text),
  external: (url) => ipcRenderer.send('external', url),
  dragOverlay: (dx, dy) => ipcRenderer.send('overlay-drag', { dx, dy }),
  on: (ev, cb) => {
    if (!EVENTS.includes(ev)) return () => {};
    const h = (e, data) => cb(data);
    ipcRenderer.on(ev, h);
    return () => ipcRenderer.removeListener(ev, h);
  },
});
