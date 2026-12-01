import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

export async function launchEditor(executable: string, args: string[]) {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, { shell: false, detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
export function editorArguments(executable: string, projectDirectory: string, file?: string) {
  if (/^(notepad|notepad\+\+)\.exe$/i.test(path.basename(executable))) {
    if (!file)
      throw new Error(
        'This text editor opens files, not project folders. Open a script asset, or choose a project-capable editor.',
      );
    return [file];
  }
  return [projectDirectory, ...(file ? [file] : [])];
}
/** Executables come from main-process discovery or the native browse fallback, never project data. */
export class CodeEditor {
  private choosing: Promise<string | null> | null = null;
  constructor(
    private settingsFile: string,
    private pick: () => Promise<string | null>,
    private launch = launchEditor,
  ) {}
  async choose(): Promise<string | null> {
    if (this.choosing) return this.choosing;
    this.choosing = (async () => {
      const executable = await this.pick();
      if (!executable) return null;
      if (
        !path.isAbsolute(executable) ||
        (process.platform === 'win32' && path.extname(executable).toLowerCase() !== '.exe') ||
        !(await stat(executable)).isFile()
      )
        throw new Error('Choose the code editor application executable (for example, Code.exe).');
      await mkdir(path.dirname(this.settingsFile), { recursive: true });
      const temporary = `${this.settingsFile}.tmp`;
      await writeFile(temporary, JSON.stringify({ executable }), 'utf8');
      await rename(temporary, this.settingsFile);
      return executable;
    })();
    try {
      return await this.choosing;
    } finally {
      this.choosing = null;
    }
  }
  private async preferred() {
    try {
      const { executable } = JSON.parse(await readFile(this.settingsFile, 'utf8'));
      if (
        typeof executable === 'string' &&
        path.isAbsolute(executable) &&
        (process.platform !== 'win32' || path.extname(executable).toLowerCase() === '.exe') &&
        (await stat(executable)).isFile()
      )
        return executable as string;
    } catch (error) {
      if (
        !['ENOENT'].includes((error as NodeJS.ErrnoException).code ?? '') &&
        error instanceof Error &&
        !(error instanceof SyntaxError) &&
        !(error instanceof TypeError)
      )
        throw error;
    }
    return this.choose();
  }
  async open(projectDirectory: string, file?: string) {
    const executable = await this.preferred();
    if (!executable) return false;
    const args = editorArguments(executable, projectDirectory, file);
    try {
      await this.launch(executable, args);
    } catch {
      throw new Error(
        'Could not launch the selected code editor. Use File → Choose code editor to select it again.',
      );
    }
    return true;
  }
}
