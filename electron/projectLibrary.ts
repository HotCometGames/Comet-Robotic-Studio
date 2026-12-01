import { mkdir, readFile, writeFile, rename, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseScene, type SceneDocument } from '../shared/scene';
import { validProjectName } from '../shared/projectTemplates';
import { ensureScriptFiles, projectDirectory } from './scriptFiles';
import type { RecentProject } from '../shared/api';

const PROJECT_NAME_LIMIT = 80;

/** Strip a trailing "(n)" so repeated copies advance instead of nesting suffixes. */
export function projectNameStem(name: string) {
  const match = /^(.*?)\s*\((\d+)\)$/.exec(name);
  return match && match[1].trim() ? match[1].trim() : name;
}
export function numberedProjectName(name: string, number: number) {
  const suffix = `(${number})`;
  const stem = projectNameStem(name)
    .slice(0, PROJECT_NAME_LIMIT - suffix.length)
    .trim();
  return `${stem || 'Project'}${suffix}`;
}
/** Pick the first free folder: "Robot", then "Robot(1)", "Robot(2)", … */
export async function uniqueProjectDirectory(location: string, name: string) {
  await mkdir(location, { recursive: true });
  for (let number = 0; number < 1000; number++) {
    const candidate = number === 0 ? name : numberedProjectName(name, number);
    const directory = path.join(location, candidate);
    try {
      await mkdir(directory);
      return { name: candidate, directory };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Could not find an available project folder name in this location.');
}
export async function createProjectOnDisk(location: string, name: string, input: SceneDocument) {
  if (!path.isAbsolute(location) || !validProjectName(name))
    throw new Error('Invalid project location or name.');
  const parsed = parseScene(input);
  const { name: projectName, directory } = await uniqueProjectDirectory(location, name);
  const scene = projectName === name ? parsed : { ...parsed, name: projectName };
  const file = path.join(directory, `${projectName}.comet`);
  await ensureScriptFiles(scene, file);
  await writeFile(file, JSON.stringify(scene, null, 2), { encoding: 'utf8', flag: 'wx' });
  return { path: file, scene };
}
/** A native Save As target becomes ProjectName/ProjectName.comet, never a loose document. */
export function projectFileInFolder(selected: string) {
  return path.join(projectDirectory(selected), path.basename(selected));
}
/**
 * Delete the project-owned folder (document plus Scripts). A loose legacy
 * document only has its generated script folder and the document removed,
 * never the folder that contains unrelated files.
 */
export async function deleteProjectOnDisk(file: string) {
  const folder = projectDirectory(file);
  if (path.dirname(folder) === folder) throw new Error('Refusing to delete a drive root.');
  const insideFolder = path.resolve(path.dirname(file)) === path.resolve(folder);
  await rm(folder, { recursive: true, force: true });
  if (!insideFolder) await rm(file, { force: true });
  return { folder, removedDocument: !insideFolder };
}
export class ProjectLibrary {
  private pending = Promise.resolve();
  constructor(readonly file: string) {}
  private async read(): Promise<Omit<RecentProject, 'missing'>[]> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    if (text.length > 1_000_000) throw new Error('Project history is too large.');
    let input: unknown;
    try {
      input = JSON.parse(text);
    } catch {
      throw new Error('Project history could not be read. Your project files are unchanged.');
    }
    if (!Array.isArray(input)) throw new Error('Invalid project history.');
    return input.filter(
      (p) =>
        p &&
        typeof p.name === 'string' &&
        p.name.length <= 200 &&
        typeof p.path === 'string' &&
        path.isAbsolute(p.path) &&
        path.extname(p.path).toLowerCase() === '.comet' &&
        typeof p.lastOpened === 'number' &&
        Number.isFinite(p.lastOpened),
    );
  }
  async list(): Promise<RecentProject[]> {
    await this.pending;
    return Promise.all(
      (await this.read()).map(async (entry) => {
        let missing = true;
        try {
          missing = !(await stat(entry.path)).isFile();
        } catch {}
        return { ...entry, missing };
      }),
    );
  }
  async remembers(file: string) {
    return (await this.list()).some((entry) => entry.path === file);
  }
  private update(
    change: (entries: Omit<RecentProject, 'missing'>[]) => Omit<RecentProject, 'missing'>[],
  ) {
    const task = this.pending
      .catch(() => {})
      .then(async () => {
        const entries = change(await this.read());
        await mkdir(path.dirname(this.file), { recursive: true });
        const temporary = `${this.file}.tmp`;
        const text = JSON.stringify(entries, null, 2);
        if (text.length > 1_000_000)
          throw new Error(
            'Project history is full. Remove unused entries from the hub before adding more.',
          );
        await writeFile(temporary, text, 'utf8');
        await rename(temporary, this.file);
      });
    this.pending = task.catch(() => {});
    return task;
  }
  record(file: string, name: string) {
    return this.update((entries) => [
      { path: file, name, lastOpened: Date.now() },
      ...entries.filter((entry) =>
        process.platform === 'win32'
          ? entry.path.toLowerCase() !== file.toLowerCase()
          : entry.path !== file,
      ),
    ]);
  }
  forget(file: string) {
    return this.update((entries) => entries.filter((entry) => entry.path !== file));
  }
}
