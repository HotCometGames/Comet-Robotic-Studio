import { stat, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';

export interface DetectedEditor {
  id: string;
  name: string;
  executable: string;
}
const known: Record<string, string> = {
  'code.exe': 'Visual Studio Code',
  'code - insiders.exe': 'VS Code Insiders',
  'cursor.exe': 'Cursor',
  'vscodium.exe': 'VSCodium',
  'devenv.exe': 'Visual Studio',
  'notepad++.exe': 'Notepad++',
  'sublime_text.exe': 'Sublime Text',
  'notepad.exe': 'Notepad',
  'zed.exe': 'Zed',
  'rider64.exe': 'JetBrains Rider',
};
export function registeredEditorPaths(output: string) {
  const found: { name: string; executable: string }[] = [];
  let name: string | undefined;
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line.trim())) name = known[line.trim().split('\\').at(-1)!.toLowerCase()];
    else if (name) {
      const value = line
        .match(/\sREG_(?:EXPAND_)?SZ\s+(.+)$/i)?.[1]
        ?.trim()
        .replace(/^"|"$/g, '');
      if (value && /\.exe$/i.test(value))
        found.push({
          name,
          executable: value.replace(/%([^%]+)%/g, (_, key) => process.env[key] ?? `%${key}%`),
        });
    }
  }
  return found;
}
async function appPaths() {
  if (process.platform !== 'win32') return [];
  const results = await Promise.all(
    ['HKCU', 'HKLM'].flatMap((hive) =>
      ['64', '32'].map(
        (view) =>
          new Promise<string>((resolve) => {
            execFile(
              'reg.exe',
              [
                'query',
                `${hive}\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths`,
                '/s',
                `/reg:${view}`,
              ],
              { windowsHide: true, timeout: 5000, maxBuffer: 4_000_000 },
              (error, stdout) => resolve(error ? '' : stdout),
            );
          }),
      ),
    ),
  );
  return results.flatMap(registeredEditorPaths);
}
export async function discoverEditors(
  options: {
    env?: NodeJS.ProcessEnv;
    registered?: () => Promise<{ name: string; executable: string }[]>;
  } = {},
) {
  const env = options.env ?? process.env;
  const candidates = await (options.registered ?? appPaths)();
  const add = (name: string, root: string | undefined, ...parts: string[]) => {
    if (root) candidates.push({ name, executable: path.join(root, ...parts) });
  };
  for (const root of [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
    env.ProgramFiles,
    env['ProgramFiles(x86)'],
  ]) {
    add('Visual Studio Code', root, 'Microsoft VS Code', 'Code.exe');
    add('VS Code Insiders', root, 'Microsoft VS Code Insiders', 'Code - Insiders.exe');
    add('Cursor', root, 'cursor', 'Cursor.exe');
    add('VSCodium', root, 'VSCodium', 'VSCodium.exe');
    add('Notepad++', root, 'Notepad++', 'notepad++.exe');
    add('Sublime Text', root, 'Sublime Text', 'sublime_text.exe');
    add('Zed', root, 'Zed', 'zed.exe');
  }
  add('Notepad', env.WINDIR ?? env.SystemRoot, 'System32', 'notepad.exe');
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)']])
    if (root) {
      const vs = path.join(root, 'Microsoft Visual Studio');
      try {
        for (const year of await readdir(vs))
          if (/^\d{4}$/.test(year)) {
            for (const edition of ['Community', 'Professional', 'Enterprise'])
              add(
                `Visual Studio ${year} ${edition}`,
                vs,
                year,
                edition,
                'Common7',
                'IDE',
                'devenv.exe',
              );
          }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  if (process.platform === 'darwin') {
    add(
      'Visual Studio Code',
      '/Applications',
      'Visual Studio Code.app',
      'Contents',
      'MacOS',
      'Electron',
    );
    add('Cursor', '/Applications', 'Cursor.app', 'Contents', 'MacOS', 'Cursor');
  } else if (process.platform !== 'win32') {
    for (const [name, exe] of [
      ['Visual Studio Code', 'code'],
      ['Cursor', 'cursor'],
      ['Gedit', 'gedit'],
      ['Kate', 'kate'],
    ])
      add(name, '/usr/bin', exe);
  }
  const seen = new Set<string>(),
    names = new Set<string>(),
    found: DetectedEditor[] = [];
  for (const candidate of candidates) {
    if (!path.isAbsolute(candidate.executable)) continue;
    const key =
      process.platform === 'win32' ? candidate.executable.toLowerCase() : candidate.executable;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if ((await stat(candidate.executable)).isFile() && !names.has(candidate.name)) {
        names.add(candidate.name);
        found.push({ ...candidate, id: `editor-${found.length}` });
      }
    } catch (error) {
      if (
        !['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR'].includes(
          (error as NodeJS.ErrnoException).code ?? '',
        )
      )
        throw error;
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}
