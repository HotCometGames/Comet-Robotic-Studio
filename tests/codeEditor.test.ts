import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CodeEditor, editorArguments } from '../electron/codeEditor';

describe('remembered code editor', () => {
  it('opens files correctly in text editors that do not support project folders', () => {
    expect(editorArguments(path.resolve('notepad.exe'), 'project', 'script.js')).toEqual([
      'script.js',
    ]);
    expect(() => editorArguments(path.resolve('notepad.exe'), 'project')).toThrow(
      'not project folders',
    );
  });
  it('asks once, persists the app choice, and opens the project plus selected file', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'comet-editor-'));
    try {
      const settings = path.join(dir, 'editor.json'),
        pick = vi.fn().mockResolvedValue(process.execPath),
        launch = vi.fn().mockResolvedValue(undefined);
      const editor = new CodeEditor(settings, pick, launch),
        file = path.join(dir, 'RobotControl.js');
      await editor.open(dir, file);
      await editor.open(dir);
      expect(pick).toHaveBeenCalledTimes(1);
      expect(launch).toHaveBeenNthCalledWith(1, process.execPath, [dir, file]);
      expect(launch).toHaveBeenNthCalledWith(2, process.execPath, [dir]);
      const nextSessionPick = vi.fn();
      await new CodeEditor(settings, nextSessionPick, launch).open(dir, file);
      expect(nextSessionPick).not.toHaveBeenCalled();
      expect(JSON.parse(await readFile(settings, 'utf8')).executable).toBe(process.execPath);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('does not launch or remember anything when choosing an application is cancelled', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'comet-editor-cancel-'));
    try {
      const settings = path.join(dir, 'editor.json'),
        pick = vi.fn().mockResolvedValue(null),
        launch = vi.fn();
      expect(await new CodeEditor(settings, pick, launch).open(dir)).toBe(false);
      expect(launch).not.toHaveBeenCalled();
      await expect(readFile(settings)).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
