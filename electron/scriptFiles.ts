import { mkdir, lstat, readFile, writeFile, rename, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { SceneDocument } from '../shared/scene';
import { applyScriptSources, validScriptName } from '../shared/scriptAssets';

export function projectDirectory(project: string) {
  const parent = path.dirname(project),
    name = path.basename(project, path.extname(project));
  const sameName =
    process.platform === 'win32'
      ? path.basename(parent).toLowerCase() === name.toLowerCase()
      : path.basename(parent) === name;
  return sameName ? parent : path.join(parent, name);
}
export function scriptDirectory(project: string) {
  return path.join(projectDirectory(project), 'Scripts');
}
export function scriptFile(project: string, name: string) {
  if (!validScriptName(name)) throw new Error('Invalid script filename.');
  return path.join(scriptDirectory(project), `${name}.js`);
}
export async function ensureScriptFiles(scene: SceneDocument, project: string) {
  await migrateLegacyDirectory(scene, project);
  await safeDirectory(scriptDirectory(project), true);
  for (const asset of scene.scripts ?? []) {
    const file = scriptFile(project, asset.name);
    try {
      await writeFile(file, asset.source, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const info = await lstat(file);
    if (info.isSymbolicLink() || !info.isFile())
      throw new Error(`${asset.name}.js must be a regular file, not a link.`);
  }
}
/** Rename the old generated folder when possible. Merge only missing known files on conflicts. */
async function migrateLegacyDirectory(scene: SceneDocument, project: string) {
  const legacy = path.join(
    path.dirname(project),
    `${path.basename(project, path.extname(project))}.assets`,
  );
  const destination = projectDirectory(project);
  try {
    const info = await lstat(legacy);
    if (info.isSymbolicLink() || !info.isDirectory())
      throw new Error('The legacy project folder must be a real directory, not a link.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const legacyScripts = path.join(legacy, 'Scripts');
  const hasScripts = await safeDirectory(legacyScripts, false);
  try {
    await lstat(destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await rename(legacy, destination);
    return;
  }
  if (!hasScripts) return;
  await safeDirectory(scriptDirectory(project), true);
  for (const asset of scene.scripts ?? []) {
    if (!validScriptName(asset.name)) throw new Error('Invalid script filename.');
    const source = path.join(legacyScripts, `${asset.name}.js`);
    try {
      const info = await lstat(source);
      if (info.isSymbolicLink() || !info.isFile() || info.size > 128000)
        throw new Error(`${asset.name}.js must be a regular script file.`);
      await copyFile(source, scriptFile(project, asset.name), constants.COPYFILE_EXCL);
    } catch (error) {
      if (!['ENOENT', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
}
async function safeDirectory(directory: string, create: boolean) {
  for (const dir of [path.dirname(directory), directory]) {
    if (create) await mkdir(dir, { recursive: true });
    try {
      const info = await lstat(dir);
      if (info.isSymbolicLink() || !info.isDirectory())
        throw new Error('Script asset directories must be real directories, not links.');
    } catch (error) {
      if (!create && (error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
  return true;
}
export async function readScriptFiles(scene: SceneDocument, project: string, create = false) {
  if (create) await ensureScriptFiles(scene, project);
  else await migrateLegacyDirectory(scene, project);
  if (!scene.scripts?.length || !(await safeDirectory(scriptDirectory(project), create))) return [];
  const updates: { id: string; source: string }[] = [];
  for (const asset of scene.scripts) {
    const file = scriptFile(project, asset.name);
    try {
      const info = await lstat(file);
      if (info.isSymbolicLink() || !info.isFile() || info.size > 128000)
        throw new Error(
          `${asset.name}.js must be a regular script file (at most 32,000 characters).`,
        );
      const source = await readFile(file, 'utf8');
      if (source.length > 32000) throw new Error(`${asset.name}.js exceeds 32,000 characters.`);
      updates.push({ id: asset.id, source });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  // Validate all edits together; a failed edit never partially replaces the project.
  applyScriptSources(scene, updates);
  return updates;
}
