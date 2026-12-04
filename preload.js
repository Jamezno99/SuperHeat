// Bridge between the SuperHeat interface and the desktop app.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('superheat', {
  platform: process.platform,
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return ''; } },
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  pickEmulator: () => ipcRenderer.invoke('pick-emulator'),
  scan: (dir, exts) => ipcRenderer.invoke('scan', dir, exts),
  findEmulator: (key) => ipcRenderer.invoke('find-emulator', key),
  launch: (exe, args) => ipcRenderer.invoke('launch', exe, args),
  kill: (id) => ipcRenderer.invoke('kill', id),
  onExit: (cb) => ipcRenderer.on('desk-exit', (_e, id, code) => cb(id, code)),
  fetchArt: (system, name) => ipcRenderer.invoke('fetch-art', system, name),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  saveBackup: (data, name) => ipcRenderer.invoke('save-backup', data, name),
  openBackup: () => ipcRenderer.invoke('open-backup'),
  quit: () => ipcRenderer.invoke('quit'),
  installEmulator: (key) => ipcRenderer.invoke('emu-install', key),
  removeEmulator: (key) => ipcRenderer.invoke('emu-remove', key),
  checkUpdate: () => ipcRenderer.invoke('update-check'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  appVersion: () => ipcRenderer.invoke('app-version'),
  onUpdateProgress: (cb) => ipcRenderer.on('update-progress', (_e, p) => cb(p)),
  saveFile: (data, name, label, ext) => ipcRenderer.invoke('save-file', data, name, label, ext),
  installRandomizer: () => ipcRenderer.invoke('rando-install'),
  launchRandomizer: (java, jar) => ipcRenderer.invoke('rando-launch', java, jar),
  removeRandomizer: () => ipcRenderer.invoke('rando-remove'),
  onEmuProgress: (cb) => ipcRenderer.on('emu-progress', (_e, key, p) => cb(key, p))
});
