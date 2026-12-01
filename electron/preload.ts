import { contextBridge, ipcRenderer } from 'electron';
import type { StudioAPI, MenuAction } from '../shared/api';
const api: StudioAPI = {
  openProject: (path) => ipcRenderer.invoke('project:open', path),
  projectHub: () => ipcRenderer.invoke('project:hub'),
  chooseProjectLocation: () => ipcRenderer.invoke('project:location'),
  createProject: (options) => ipcRenderer.invoke('project:create', options),
  deleteProject: (path) => ipcRenderer.invoke('project:delete', path),
  saveProject: (scene, path) => ipcRenderer.invoke('project:save', scene, path),
  openScript: (scene, path, id) => ipcRenderer.invoke('script:open', scene, path, id),
  syncScriptFiles: (scene, path) => ipcRenderer.invoke('script:sync', scene, path),
  openCodeProject: (scene, path) => ipcRenderer.invoke('project:code', scene, path),
  chooseCodeEditor: () => ipcRenderer.invoke('editor:choose'),
  onEditorChoice: (callback) => {
    const listener = (_: unknown, apps: import('../shared/api').EditorApp[]) => callback(apps);
    ipcRenderer.on('editor:apps', listener);
    return () => ipcRenderer.removeListener('editor:apps', listener);
  },
  selectEditor: (id) => ipcRenderer.invoke('editor:select', id),
  browseEditor: () => ipcRenderer.invoke('editor:browse'),
  readScripts: (scene, path) => ipcRenderer.invoke('script:read', scene, path),
  confirmDiscard: () => ipcRenderer.invoke('project:discard'),
  compile: (scene) => ipcRenderer.invoke('physics:compile', scene),
  step: (count) => ipcRenderer.invoke('physics:step', count),
  reset: () => ipcRenderer.invoke('physics:reset'),
  control: (commands) => ipcRenderer.invoke('physics:control', commands),
  keyboard: (codes) => ipcRenderer.invoke('physics:keyboard', codes),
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
