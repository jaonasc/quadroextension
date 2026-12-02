'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('quadroDesktop', Object.freeze({
  chooseImages: () => ipcRenderer.invoke('quadro:chooseImages'),
  listPages: () => ipcRenderer.invoke('quadro:listPages'),
  deletePages: ids => ipcRenderer.invoke('quadro:deletePages', ids),
  importPaths: paths => ipcRenderer.invoke('quadro:importPaths', paths),
  pathForFile: file => webUtils.getPathForFile(file),
  readImage: id => ipcRenderer.invoke('quadro:readImage', id),
  loadSettings: () => ipcRenderer.invoke('quadro:loadSettings'),
  saveSettings: settings => ipcRenderer.invoke('quadro:saveSettings', settings),
  fetch: (url, options) => ipcRenderer.invoke('quadro:fetch', url, options),
  fetchModel: url => ipcRenderer.invoke('quadro:fetchModel', url),
  savePage: page => ipcRenderer.invoke('quadro:savePage', page),
  readTranslated: id => ipcRenderer.invoke('quadro:readTranslated', id),
  readTranslation: id => ipcRenderer.invoke('quadro:readTranslation', id),
  exportPages: ids => ipcRenderer.invoke('quadro:exportPages', ids)
}));
