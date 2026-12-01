import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { discoverEditors, registeredEditorPaths } from '../electron/editorDiscovery';

describe('installed editor discovery', () => {
  it('extracts executable paths from supported registered applications only', () => {
    const result =
      registeredEditorPaths(`HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Code.exe
    (Default)    REG_SZ    "C:\\Apps\\Code.exe"
    Path    REG_SZ    C:\\Apps
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\unrelated.exe
    (Default)    REG_SZ    C:\\Apps\\unrelated.exe`);
    expect(result).toEqual([{ name: 'Visual Studio Code', executable: 'C:\\Apps\\Code.exe' }]);
  });
  it('detects installed apps without browsing and deduplicates paths', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'comet-apps-'));
    try {
      const local = path.join(dir, 'Local');
      const executable = path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe');
      await mkdir(path.dirname(executable), { recursive: true });
      await writeFile(executable, '');
      const apps = await discoverEditors({
        env: { LOCALAPPDATA: local },
        registered: async () => [
          { name: 'Visual Studio Code', executable },
          { name: 'Visual Studio Code', executable },
          { name: 'Missing app', executable: path.join(dir, 'missing.exe') },
        ],
      });
      expect(apps).toHaveLength(1);
      expect(apps[0].name).toBe('Visual Studio Code');
      expect(apps[0].executable).toBe(executable);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
