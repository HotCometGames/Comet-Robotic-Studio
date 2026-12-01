import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseScene } from '../shared/scene';
import { PhysicsBridge } from './physics';
import type { MenuAction } from '../shared/api';
import { parseRobotAsset } from '../shared/assets';

let window: BrowserWindow | null = null;
let bridge: PhysicsBridge;
let allowClose = false;
// Only paths granted by native dialogs are writable from the renderer.
const grantedPaths = new Set<string>();
const dev = !app.isPackaged && process.argv.includes('--dev');
const root = app.isPackaged ? path.dirname(app.getPath('exe')) : app.getAppPath();

app.whenReady().then(() => {
  bridge = new PhysicsBridge(
    root,
    app.isPackaged ? path.join(process.resourcesPath, 'backend') : path.join(root, 'backend'),
    app.isPackaged ? process.resourcesPath : undefined,
  );
  window = new BrowserWindow({
    width: 1560,
    height: 980,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#101319',
    title: 'Comet Robotic Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== window?.webContents.getURL()) event.preventDefault();
  });
  window.on('close', (event) => {
    if (!allowClose) {
      event.preventDefault();
      window?.webContents.send('close-requested');
    }
  });
  const send = (action: MenuAction) => window?.webContents.send('menu', action);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'File',
        submenu: [
          { label: 'New project', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
          { label: 'Open project…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
          { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
          { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
          { type: 'separator' },
          { label: 'Quit', click: () => window?.close() },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: () => send('undo') },
          { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send('redo') },
          { label: 'Duplicate', accelerator: 'CmdOrCtrl+D', click: () => send('duplicate') },
          { label: 'Delete', click: () => send('delete') },
        ],
      },
      {
        label: 'View',
        submenu: [{ role: 'togglefullscreen' }, { role: 'toggleDevTools' }, { role: 'resetZoom' }],
      },
    ]),
  );
  ipcMain.handle('project:open', async () => {
    const result = await dialog.showOpenDialog(window!, {
      filters: [{ name: 'Comet project', extensions: ['comet'] }],
      properties: ['openFile'],
    });
    if (result.canceled) return null;
    const file = result.filePaths[0];
    const text = await readFile(file, 'utf8');
    if (text.length > 8_000_000) throw new Error('Project is too large.');
    const scene = parseScene(JSON.parse(text));
    grantedPaths.add(file);
    return { path: file, scene };
  });
  ipcMain.handle('project:save', async (_, input, existing: string | null) => {
    const scene = parseScene(input);
    let file = existing;
    if (!file || !grantedPaths.has(file)) {
      const result = await dialog.showSaveDialog(window!, {
        defaultPath: `${scene.name.replace(/[<>:"/\\|?*]/g, '_')}.comet`,
        filters: [{ name: 'Comet project', extensions: ['comet'] }],
      });
      if (result.canceled || !result.filePath) return null;
      file = result.filePath;
      grantedPaths.add(file);
    }
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.tmp`;
    await writeFile(temporary, JSON.stringify(scene, null, 2), 'utf8');
    await rename(temporary, file);
    return file;
  });
  ipcMain.handle('project:discard', async () => {
    const result = await dialog.showMessageBox(window!, {
      type: 'warning',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
      message: 'Discard unsaved changes?',
      detail: 'Save your project first if you want to keep these changes.',
    });
    return result.response === 1;
  });
  ipcMain.on('window:close', () => {
    allowClose = true;
    window?.close();
  });
  ipcMain.handle('physics:info', async () => ({
    python: bridge.python,
    ...(await bridge.request('info')),
  }));
  ipcMain.handle('physics:compile', (_, input) =>
    bridge.request('compile', { scene: parseScene(input) }),
  );
  ipcMain.handle('physics:step', (_, count) => {
    if (!Number.isInteger(count) || count < 1 || count > 1000)
      throw new Error('Invalid step count.');
    return bridge.request('step', { count });
  });
  ipcMain.handle('physics:reset', () => bridge.request('reset'));
  ipcMain.handle('physics:control', (_, commands) => {
    if (!Array.isArray(commands) || commands.length > 1000)
      throw new Error('Invalid control command batch.');
    return bridge.request('control', { commands });
  });
  ipcMain.handle('asset:import', async () => {
    const result = await dialog.showOpenDialog(window!, {
      properties: ['openFile'],
      filters: [{ name: 'Comet robotics asset', extensions: ['cometasset'] }],
    });
    if (result.canceled) return null;
    const text = await readFile(result.filePaths[0], 'utf8');
    if (text.length > 8_000_000) throw new Error('Asset is too large.');
    return parseRobotAsset(JSON.parse(text));
  });
  ipcMain.handle('asset:export', async (_, input) => {
    const asset = parseRobotAsset(input);
    const result = await dialog.showSaveDialog(window!, {
      defaultPath: `${asset.name.replace(/[<>:"/\\|?*]/g, '_')}.cometasset`,
      filters: [{ name: 'Comet robotics asset', extensions: ['cometasset'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const temp = `${result.filePath}.tmp`;
    await writeFile(temp, JSON.stringify(asset, null, 2), 'utf8');
    await rename(temp, result.filePath);
    return result.filePath;
  });
  if (dev) void window.loadURL('http://127.0.0.1:5173');
  else void window.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => bridge?.dispose());
