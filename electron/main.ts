import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseScene } from '../shared/scene';
import { PhysicsBridge } from './physics';
import type { MenuAction } from '../shared/api';
import { parseRobotAsset } from '../shared/assets';
import { ensureScriptFiles, readScriptFiles, scriptFile, projectDirectory } from './scriptFiles';
import { CodeEditor } from './codeEditor';
import { discoverEditors } from './editorDiscovery';
import {
  createProjectOnDisk,
  deleteProjectOnDisk,
  projectFileInFolder,
  ProjectLibrary,
} from './projectLibrary';
import { createProjectTemplate, type ProjectTemplate } from '../shared/projectTemplates';

let window: BrowserWindow | null = null;
let bridge: PhysicsBridge;
let allowClose = false;
let preferredEditor: CodeEditor | undefined;
let pendingEditor: { apps: Map<string, string>; resolve: (value: string | null) => void } | null =
  null;
async function pickEditorApp() {
  const detected = await discoverEditors();
  const apps = await Promise.all(
    detected.map(async (editor) => ({
      id: editor.id,
      name: editor.name,
      icon: await app
        .getFileIcon(editor.executable, { size: 'normal' })
        .then((icon) => icon.toDataURL())
        .catch(() => null),
    })),
  );
  return new Promise<string | null>((resolve) => {
    pendingEditor = {
      apps: new Map(detected.map((editor) => [editor.id, editor.executable])),
      resolve,
    };
    window?.webContents.send('editor:apps', apps);
  });
}
function codeEditor() {
  return (preferredEditor ??= new CodeEditor(
    path.join(app.getPath('userData'), 'code-editor.json'),
    pickEditorApp,
  ));
}
// Only paths granted by native dialogs are writable from the renderer.
const grantedPaths = new Set<string>();
const grantedProjectLocations = new Set<string>();
let recentLibrary: ProjectLibrary | undefined;
function projectLibrary() {
  const file = path.join(app.getPath('userData'), 'projects.json');
  if (recentLibrary?.file !== file) recentLibrary = new ProjectLibrary(file);
  return recentLibrary;
}
const defaultProjectLocation = () => path.join(app.getPath('documents'), 'Comet Projects');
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
          { label: 'Project hub', click: () => send('hub') },
          { label: 'Open project…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
          { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
          { label: 'Save as…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
          { label: 'Open project in code editor', click: () => send('openCode') },
          { label: 'Choose code editor…', click: () => send('chooseEditor') },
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
  ipcMain.handle('project:hub', async () => ({
    projects: await projectLibrary().list(),
    defaultLocation: defaultProjectLocation(),
  }));
  ipcMain.handle('project:location', async () => {
    const result = await dialog.showOpenDialog(window!, {
      title: 'Choose where to create your project',
      defaultPath: defaultProjectLocation(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    grantedProjectLocations.add(result.filePaths[0]);
    return result.filePaths[0];
  });
  ipcMain.handle('project:create', async (_, options) => {
    if (
      !options ||
      typeof options.location !== 'string' ||
      (options.location !== defaultProjectLocation() &&
        !grantedProjectLocations.has(options.location))
    )
      throw new Error('Choose a project location with the folder picker.');
    const scene = createProjectTemplate(options.template as ProjectTemplate, options.name);
    const created = await createProjectOnDisk(options.location, options.name, scene);
    grantedPaths.add(created.path);
    await projectLibrary().record(created.path, created.scene.name);
    return created;
  });
  ipcMain.handle('project:delete', async (_, file: unknown) => {
    if (typeof file !== 'string') throw new Error('Invalid project.');
    const library = projectLibrary();
    const entry = (await library.list()).find((project) => project.path === file);
    if (!entry) throw new Error('This project is not in your hub list.');
    const folder = projectDirectory(file);
    const loose = path.dirname(path.resolve(file)) !== path.resolve(folder);
    const result = await dialog.showMessageBox(window!, {
      type: 'warning',
      title: 'Delete project',
      message: `Delete "${entry.name}"?`,
      detail: loose
        ? `This permanently deletes the project file and its script folder:\n\n${file}\n${folder}\n\nThis cannot be undone.`
        : `This permanently deletes the project folder and everything inside it:\n\n${folder}\n\nThis cannot be undone.`,
      buttons: ['Cancel', 'Delete project'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (result.response !== 1) return false;
    await deleteProjectOnDisk(file);
    await library.forget(file);
    return true;
  });
  ipcMain.handle('project:open', async (_, recentPath?: unknown) => {
    let file: string;
    if (recentPath !== undefined) {
      if (typeof recentPath !== 'string' || !(await projectLibrary().remembers(recentPath)))
        throw new Error('Choose a project from the hub or use Open project.');
      file = recentPath;
    } else {
      const result = await dialog.showOpenDialog(window!, {
        filters: [{ name: 'Comet project', extensions: ['comet'] }],
        properties: ['openFile'],
      });
      if (result.canceled) return null;
      file = result.filePaths[0];
    }
    const text = await readFile(file, 'utf8');
    if (text.length > 8_000_000) throw new Error('Project is too large.');
    let scene = parseScene(JSON.parse(text));
    let scriptError: string | undefined;
    try {
      const loaded = parseScene(scene);
      await readScriptFiles(loaded, file);
      scene = parseScene(loaded);
    } catch (error) {
      scriptError = `External scripts could not reload; using the saved source snapshots. ${(error as Error).message}`;
    }
    grantedPaths.add(file);
    await projectLibrary().record(file, scene.name);
    return { path: file, scene, scriptError };
  });
  ipcMain.handle('project:save', async (_, input, existing: string | null) => {
    let scene = parseScene(input);
    let file = existing;
    let creating = false;
    if (!file || !grantedPaths.has(file)) {
      const result = await dialog.showSaveDialog(window!, {
        defaultPath: `${scene.name.replace(/[<>:"/\\|?*]/g, '_')}.comet`,
        filters: [{ name: 'Comet project', extensions: ['comet'] }],
      });
      if (result.canceled || !result.filePath) return null;
      file = projectFileInFolder(result.filePath);
      creating = true;
    }
    await mkdir(path.dirname(file), { recursive: true });
    const expectedSources = JSON.stringify(scene.scripts);
    await readScriptFiles(scene, file, true);
    if (JSON.stringify(scene.scripts) !== expectedSources)
      throw new Error(
        'Script files changed while saving, or the destination contains different scripts. Reload script files and save again, or choose a new project filename.',
      );
    scene = parseScene(scene);
    if (creating) {
      try {
        await writeFile(file, JSON.stringify(scene, null, 2), { encoding: 'utf8', flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST')
          throw new Error(
            'This project already exists. Open it from the hub, or choose another project name.',
          );
        throw error;
      }
    } else {
      const temporary = `${file}.tmp`;
      await writeFile(temporary, JSON.stringify(scene, null, 2), 'utf8');
      await rename(temporary, file);
    }
    grantedPaths.add(file);
    await projectLibrary().record(file, scene.name);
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
  ipcMain.handle('script:read', async (_, input, project: string) => {
    if (!grantedPaths.has(project))
      throw new Error('Save or open this project before loading script files.');
    return readScriptFiles(parseScene(input), project, true);
  });
  ipcMain.handle('script:sync', async (_, input, project: string) => {
    if (!grantedPaths.has(project))
      throw new Error('Save the project before writing its script files.');
    await ensureScriptFiles(parseScene(input), project);
  });
  ipcMain.handle('project:code', async (_, input, project: string) => {
    if (!grantedPaths.has(project))
      throw new Error('Save the project before opening it in your code editor.');
    await ensureScriptFiles(parseScene(input), project);
    const directory = projectDirectory(project);
    return (await codeEditor().open(directory)) ? directory : null;
  });
  ipcMain.handle('editor:choose', async () => !!(await codeEditor().choose()));
  ipcMain.handle('editor:select', (_, id: unknown) => {
    if (!pendingEditor) return;
    if (id !== null && (typeof id !== 'string' || !pendingEditor.apps.has(id)))
      throw new Error('Choose one of the listed applications.');
    const choice = pendingEditor;
    pendingEditor = null;
    choice.resolve(id === null ? null : choice.apps.get(id as string)!);
  });
  ipcMain.handle('editor:browse', async () => {
    if (!pendingEditor) return false;
    const choice = pendingEditor;
    const result = await dialog.showOpenDialog(window!, {
      title: 'Choose another code editor',
      properties: ['openFile'],
      filters:
        process.platform === 'win32' ? [{ name: 'Application', extensions: ['exe'] }] : undefined,
    });
    if (result.canceled || !result.filePaths[0] || pendingEditor !== choice) return false;
    pendingEditor = null;
    choice.resolve(result.filePaths[0]);
    return true;
  });
  ipcMain.handle('script:open', async (_, input, project: string, assetId: string) => {
    if (!grantedPaths.has(project)) throw new Error('Save the project before opening scripts.');
    const scene = parseScene(input);
    const asset = scene.scripts?.find((s) => s.id === assetId);
    if (!asset) throw new Error('Script asset was not found.');
    await ensureScriptFiles(scene, project);
    const file = scriptFile(project, asset.name);
    return (await codeEditor().open(projectDirectory(project), file)) ? file : null;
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
  ipcMain.handle('physics:keyboard', (_, codes) => {
    if (
      !Array.isArray(codes) ||
      codes.length > 64 ||
      codes.some((c) => typeof c !== 'string' || c.length > 40)
    )
      throw new Error('Invalid keyboard state.');
    return bridge.request('keyboard', { codes });
  });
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
