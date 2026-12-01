import { contextBridge, ipcRenderer } from 'electron';
import type { StudioAPI, MenuAction } from '../shared/api';
const api: StudioAPI = {
  openProject: () => ipcRenderer.invoke('project:open'),
  saveProject: (scene, path) => ipcRenderer.invoke('project:save', scene, path),
  confirmDiscard: () => ipcRenderer.invoke('project:discard'),
  compile: (scene) => ipcRenderer.invoke('physics:compile', scene),
  step: (count) => ipcRenderer.invoke('physics:step', count),
  reset: () => ipcRenderer.invoke('physics:reset'),
  control: (commands) => ipcRenderer.invoke('physics:control', commands),
  importAsset: () => ipcRenderer.invoke('asset:import'),
  exportAsset: (asset) => ipcRenderer.invoke('asset:export', asset),
  backendInfo: () => ipcRenderer.invoke('physics:info'),
  onMenu: (callback) => {
    const listener = (_: unknown, action: MenuAction) => callback(action);
    ipcRenderer.on('menu', listener);
    return () => ipcRenderer.removeListener('menu', listener);
  },
  onCloseRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('close-requested', listener);
    return () => ipcRenderer.removeListener('close-requested', listener);
  },
  closeWindow: () => ipcRenderer.send('window:close'),
};
contextBridge.exposeInMainWorld('studio', api);
