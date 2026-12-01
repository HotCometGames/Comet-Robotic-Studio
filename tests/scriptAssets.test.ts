import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, rm, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { addScriptAsset, applyScriptSources, validScriptName } from '../shared/scriptAssets';
import { clone, parseScene } from '../shared/scene';
import { createRoverProject, createRoboticsProject, makeModule } from '../shared/robots';
import { BUILTINS } from '../shared/robotics';
import { EMPTY_SCRIPT } from '../shared/controllerScripts';
import {
  ensureScriptFiles,
  readScriptFiles,
  scriptFile,
  scriptDirectory,
  projectDirectory,
} from '../electron/scriptFiles';
import { exportRobotAsset, importRobotAsset } from '../shared/assets';
import { useEditor } from '../src/store';
import { addModule } from '../src/robotActions';
import packageInfo from '../package.json';
import { requestAddModule, useScriptCreation } from '../src/moduleCreation';

describe('named script assets', () => {
  it('waits for the hierarchy-drop naming modal before committing any computing object or file', () => {
    useEditor.getState().load(createRoboticsProject(), null);
    const before = clone(useEditor.getState().scene);
    requestAddModule('comet.controller', null, [1, 2, 3]);
    expect(useScriptCreation.getState().pending?.definitionId).toBe('comet.controller');
    expect(useEditor.getState().scene).toEqual(before);
    useScriptCreation.setState({ pending: null });
    expect(useEditor.getState().scene).toEqual(before);
    addModule('comet.controller', null, [1, 2, 3], { name: 'WheelControl', source: EMPTY_SCRIPT });
    expect(useEditor.getState().scene.scripts![0].name).toBe('WheelControl');
    expect(useEditor.getState().scene.nodes.at(-1)!.transform.position).toEqual([1, 2, 3]);
  });
  it('creates a script and library asset atomically when a computing object is added, without an inspector', () => {
    useEditor.getState().load(createRoboticsProject(), null);
    const id = addModule('comet.controller')!;
    const scene = useEditor.getState().scene;
    const script = scene.nodes.find((n) => n.id === id)!.module!.script!;
    expect(script.source).toContain('function update(dt)');
    expect(scene.scripts).toHaveLength(1);
    expect(scene.scripts![0].id).toBe(script.assetId);
    useEditor.getState().undo();
    expect(useEditor.getState().scene.scripts).toHaveLength(0);
    expect(useEditor.getState().scene.nodes.some((n) => n.id === id)).toBe(false);
    useEditor.getState().redo();
    expect(useEditor.getState().scene.scripts![0].id).toBe(script.assetId);
  });
  it('materializes a newly added computing script immediately in a saved project', () => {
    const syncScriptFiles = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('window', { studio: { syncScriptFiles } });
    try {
      useEditor.getState().load(createRoboticsProject(), 'SavedRobot.comet');
      const id = addModule('comet.expression')!;
      expect(syncScriptFiles).toHaveBeenCalledWith(useEditor.getState().scene, 'SavedRobot.comet');
      expect(
        useEditor.getState().scene.nodes.find((n) => n.id === id)!.module!.script!.assetId,
      ).toBeTruthy();
    } finally {
      useEditor.getState().load(createRoboticsProject(), null);
      vi.unstubAllGlobals();
    }
  });
  it('uses the release.phase.adjustment application version', () => {
    expect(packageInfo.version).toBe('0.3.2');
  });
  it('creates a named reusable asset with independent instance bindings', () => {
    const scene = createRoboticsProject();
    const a = makeModule(
      BUILTINS.find((d) => d.id === 'comet.controller')!,
      'controller',
    );
    scene.nodes.push(a);
    const id = addScriptAsset(
      scene,
      'DriveControl',
      'const speed = variable(4); function update(dt) {}',
      a.id,
    );
    expect(a.module!.script!.assetId).toBe(id);
    a.module!.script!.values.speed = 6;
    const loaded = parseScene(scene);
    applyScriptSources(loaded, [
      {
        id,
        source:
          'const speed = variable(4); const elapsed = state(0); function update(dt) { elapsed += dt; }',
      },
    ]);
    expect(loaded.nodes.find((n) => n.id === a.id)!.module!.script!.values.speed).toBe(6);
    expect(loaded.scripts![0].name).toBe('DriveControl');
    expect(() => addScriptAsset(scene, 'drivecontrol', EMPTY_SCRIPT)).toThrow('already exists');
  });
  it('rejects unsafe filenames and invalid source without replacing the scene', () => {
    for (const name of ['../Escape', 'CON', 'A/B', 'name.js', ''])
      expect(validScriptName(name)).toBe(false);
    const scene = createRoverProject(),
      before = clone(scene);
    expect(() =>
      parseScene({ ...scene, scripts: [{ id: 'bad', name: '../Escape', source: EMPTY_SCRIPT }] }),
    ).toThrow();
    expect(() =>
      applyScriptSources(scene, [{ id: scene.scripts![0].id, source: 'while(true) {}' }]),
    ).toThrow();
    expect(scene).toEqual(before);
  });
  it('saves actual files, reloads external edits, and never overwrites an existing script', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-script-assets-'));
    try {
      const project = path.join(directory, 'Robot.comet'),
        scene = createRoverProject();
      await readScriptFiles(scene, project, true);
      const asset = scene.scripts![0],
        file = scriptFile(project, asset.name);
      expect(await readFile(file, 'utf8')).toBe(asset.source);
      const edited = asset.source.replace('variable(4,', 'variable(7,');
      await writeFile(file, edited);
      const updates = await readScriptFiles(scene, project, true);
      expect(updates.find((a) => a.id === asset.id)!.source).toBe(edited);
      expect(await readFile(file, 'utf8')).toBe(edited);
      expect(scene.scripts![0].source).toBe(edited);
      const before = clone(scene);
      await writeFile(file, 'function update(dt) { window.alert(1); }');
      await expect(readScriptFiles(scene, project)).rejects.toThrow();
      await expect(ensureScriptFiles(scene, project)).resolves.toBeUndefined();
      expect(await readFile(file, 'utf8')).toContain('window.alert');
      expect(scene).toEqual(before);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('uses a project-named editor root, never the broad parent directory or an .assets suffix', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-project-root-'));
    try {
      const project = path.join(directory, 'MyRobot.comet');
      expect(projectDirectory(project)).toBe(path.join(directory, 'MyRobot'));
      expect(scriptDirectory(project)).toBe(path.join(directory, 'MyRobot', 'Scripts'));
      expect(projectDirectory(path.join(directory, 'MyRobot', 'MyRobot.comet'))).toBe(
        path.join(directory, 'MyRobot'),
      );
      await ensureScriptFiles(createRoboticsProject(), project);
      expect((await stat(projectDirectory(project))).isDirectory()).toBe(true);
      await expect(stat(path.join(directory, 'MyRobot.assets'))).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('renames legacy folders and preserves external edits and other project files', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-folder-migration-'));
    try {
      const project = path.join(directory, 'Robot.comet'),
        scene = createRoverProject();
      const legacy = path.join(directory, 'Robot.assets'),
        asset = scene.scripts![0];
      await mkdir(path.join(legacy, 'Scripts'), { recursive: true });
      const edited = '// External edit retained\n' + asset.source;
      await writeFile(path.join(legacy, 'Scripts', `${asset.name}.js`), edited);
      await writeFile(path.join(legacy, 'notes.txt'), 'Keep these project notes.');
      await readScriptFiles(scene, project);
      expect(scene.scripts![0].source).toBe(edited);
      expect(await readFile(scriptFile(project, asset.name), 'utf8')).toBe(edited);
      expect(await readFile(path.join(projectDirectory(project), 'notes.txt'), 'utf8')).toContain(
        'Keep these',
      );
      await expect(stat(legacy)).rejects.toThrow();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('never overwrites existing scripts when the new project directory already exists', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-folder-conflict-'));
    try {
      const project = path.join(directory, 'Robot.comet'),
        scene = createRoverProject(),
        asset = scene.scripts![0];
      const oldScripts = path.join(directory, 'Robot.assets', 'Scripts');
      await mkdir(oldScripts, { recursive: true });
      await mkdir(scriptDirectory(project), { recursive: true });
      const oldFile = path.join(oldScripts, `${asset.name}.js`);
      await writeFile(oldFile, '// Old copy\n' + asset.source);
      await writeFile(scriptFile(project, asset.name), '// Newer copy\n' + asset.source);
      await ensureScriptFiles(scene, project);
      expect(await readFile(scriptFile(project, asset.name), 'utf8')).toContain('// Newer copy');
      expect(await readFile(oldFile, 'utf8')).toContain('// Old copy');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('keeps named source assets portable when robots are imported twice', () => {
    const source = createRoverProject(),
      asset = exportRobotAsset(source, 'rover'),
      target = createRoboticsProject();
    importRobotAsset(target, asset);
    importRobotAsset(target, asset);
    expect(target.scripts).toHaveLength(2);
    for (const n of target.nodes)
      if (n.module?.script)
        expect(target.scripts!.some((a) => a.id === n.module!.script!.assetId)).toBe(true);
    expect(() => parseScene(target)).not.toThrow();
  });
  it('upgrades old inline scripts and prefab snapshots into shared named assets', () => {
    const scene = createRoverProject();
    scene.scripts = [];
    for (const n of scene.nodes) if (n.module?.script) delete n.module.script.assetId;
    const asset = exportRobotAsset(scene, 'rover');
    scene.prefabs.push({
      id: 'old-prefab',
      name: 'Rover snapshot',
      rootId: 'rover',
      nodes: asset.scene.nodes,
      robotics: asset.scene.robotics,
    });
    const loaded = parseScene(scene);
    expect(loaded.scripts).toHaveLength(2);
    expect(
      loaded.prefabs[0].nodes.find((n) => n.id === 'left-controller')!.module!.script!.assetId,
    ).toBe(loaded.nodes.find((n) => n.id === 'left-controller')!.module!.script!.assetId);
  });
  it('gives each wheel a named assembly and unambiguous motor reference', () => {
    const scene = createRoverProject();
    expect(scene.nodes.find((n) => n.id === 'motor-0')!.name).toBe('Front left drive motor');
    expect(scene.nodes.find((n) => n.id === 'motor-0')!.parentId).toBe('wheel-assembly-0');
    const left = scene.nodes.find((n) => n.id === 'left-controller')!.module!.script!;
    expect(left.outputs.frontLeftMotor).toEqual([{ moduleId: 'motor-0', portId: 'command' }]);
    expect(left.source).toContain('rearLeftMotor.set');
  });
});
