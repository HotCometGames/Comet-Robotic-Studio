import { describe, it, expect } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  createProjectOnDisk,
  deleteProjectOnDisk,
  projectFileInFolder,
  ProjectLibrary,
} from '../electron/projectLibrary';
import { PROJECT_TEMPLATES, createProjectTemplate } from '../shared/projectTemplates';
import { parseScene } from '../shared/scene';

describe('Phase 3 project folders and history', () => {
  it('creates every starter as a valid project document', () => {
    for (const template of PROJECT_TEMPLATES) {
      const scene = createProjectTemplate(template.id, 'Test robot');
      expect(scene.name).toBe('Test robot');
      expect(parseScene(scene)).toEqual(scene);
      if (template.id === 'rover' || template.id === 'car') expect(scene.scripts).toHaveLength(2);
    }
  });
  it('creates the folder, .comet document and all script files before returning', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-new-project-'));
    try {
      const scene = createProjectTemplate('rover', 'Rover lab');
      const project = await createProjectOnDisk(directory, 'Rover lab', scene);
      expect(project.path).toBe(path.join(directory, 'Rover lab', 'Rover lab.comet'));
      expect(JSON.parse(await readFile(project.path, 'utf8'))).toEqual(scene);
      for (const asset of scene.scripts!)
        expect(
          await readFile(path.join(directory, 'Rover lab', 'Scripts', `${asset.name}.js`), 'utf8'),
        ).toBe(asset.source);
      await expect(stat(path.join(directory, 'Rover lab.comet'))).rejects.toThrow();
      const copy = await createProjectOnDisk(
        directory,
        'Rover lab',
        createProjectTemplate('blank', 'Other'),
      );
      expect(copy.path).toBe(path.join(directory, 'Rover lab(1)', 'Rover lab(1).comet'));
      expect(copy.scene.name).toBe('Rover lab(1)');
      expect(JSON.parse(await readFile(copy.path, 'utf8')).name).toBe('Rover lab(1)');
      expect((await stat(path.join(directory, 'Rover lab(1)', 'Scripts'))).isDirectory()).toBe(
        true,
      );
      const third = await createProjectOnDisk(
        directory,
        'Rover lab',
        createProjectTemplate('blank', 'Other'),
      );
      expect(third.path).toBe(path.join(directory, 'Rover lab(2)', 'Rover lab(2).comet'));
      // Reusing a numbered name continues the sequence instead of nesting "(1)(1)".
      const fourth = await createProjectOnDisk(
        directory,
        'Rover lab(2)',
        createProjectTemplate('blank', 'Other'),
      );
      expect(fourth.scene.name).toBe('Rover lab(3)');
      expect(JSON.parse(await readFile(project.path, 'utf8'))).toEqual(scene);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('keeps numbered project names within the 80-character limit', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-long-name-'));
    try {
      const name = 'R'.repeat(80);
      await createProjectOnDisk(directory, name, createProjectTemplate('blank', name));
      const copy = await createProjectOnDisk(directory, name, createProjectTemplate('blank', name));
      expect(copy.scene.name.length).toBeLessThanOrEqual(80);
      expect(copy.scene.name.endsWith('(1)')).toBe(true);
      expect(path.basename(path.dirname(copy.path))).toBe(copy.scene.name);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('creates an empty Scripts folder for a blank project immediately', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-blank-project-'));
    try {
      const project = await createProjectOnDisk(
        directory,
        'Blank',
        createProjectTemplate('blank', 'Blank'),
      );
      expect((await stat(path.join(path.dirname(project.path), 'Scripts'))).isDirectory()).toBe(
        true,
      );
      expect(projectFileInFolder(path.join(directory, 'Copy.comet'))).toBe(
        path.join(directory, 'Copy', 'Copy.comet'),
      );
      expect(projectFileInFolder(project.path)).toBe(project.path);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('deletes the project folder and scripts while keeping the surrounding location', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-delete-project-'));
    try {
      const project = await createProjectOnDisk(
        directory,
        'Delete me',
        createProjectTemplate('rover', 'Delete me'),
      );
      expect((await stat(path.join(path.dirname(project.path), 'Scripts'))).isDirectory()).toBe(
        true,
      );
      await deleteProjectOnDisk(project.path);
      await expect(stat(path.dirname(project.path))).rejects.toThrow();
      expect((await stat(directory)).isDirectory()).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('keeps unrelated files when deleting a loose project document', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-delete-loose-'));
    try {
      const file = path.join(directory, 'Loose.comet');
      const scripts = path.join(directory, 'Loose', 'Scripts');
      await mkdir(scripts, { recursive: true });
      await writeFile(file, '{}', 'utf8');
      await writeFile(path.join(directory, 'notes.txt'), 'keep me', 'utf8');
      await deleteProjectOnDisk(file);
      await expect(stat(file)).rejects.toThrow();
      await expect(stat(path.join(directory, 'Loose'))).rejects.toThrow();
      expect(await readFile(path.join(directory, 'notes.txt'), 'utf8')).toBe('keep me');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('rejects unsafe project names and unknown templates before creating files', () => {
    for (const name of ['../escape', 'A/B', 'CON', 'name.', '', ' x '])
      expect(() => createProjectTemplate('blank', name)).toThrow();
    expect(() => createProjectTemplate('unknown' as never, 'Test')).toThrow('Unknown');
  });
  it('persists, deduplicates and reopens project history without deleting projects', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-project-history-'));
    try {
      const library = new ProjectLibrary(path.join(directory, 'settings', 'projects.json'));
      const a = await createProjectOnDisk(directory, 'A', createProjectTemplate('blank', 'A'));
      const b = await createProjectOnDisk(directory, 'B', createProjectTemplate('robotics', 'B'));
      await Promise.all([library.record(a.path, 'A'), library.record(b.path, 'B')]);
      await library.record(a.path, 'A updated');
      const restarted = new ProjectLibrary(library.file),
        entries = await restarted.list();
      expect(entries.map((p) => p.name)).toEqual(['A updated', 'B']);
      expect(entries.every((p) => !p.missing)).toBe(true);
      expect(await restarted.remembers(a.path)).toBe(true);
      expect(await restarted.remembers(path.join(directory, 'arbitrary.comet'))).toBe(false);
      await restarted.forget(a.path);
      expect((await restarted.list()).map((p) => p.name)).toEqual(['B']);
      expect((await stat(a.path)).isFile()).toBe(true);
      await rm(b.path);
      expect((await restarted.list())[0].missing).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
