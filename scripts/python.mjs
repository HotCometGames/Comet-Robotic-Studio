import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
const windows = process.platform === 'win32';
const python =
  process.env.COMET_PYTHON || path.resolve('.venv', windows ? 'Scripts/python.exe' : 'bin/python');
function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (process.argv[2] === 'setup') {
  if (!existsSync(python)) {
    if (windows) run('py', ['-3.12', '-m', 'venv', '.venv']);
    else run('python3', ['-m', 'venv', '.venv']);
  }
  run(python, ['-m', 'pip', 'install', '-r', 'backend/requirements.txt']);
} else if (process.argv[2] === 'bundle') {
  if (!existsSync(python)) {
    console.error('Run npm run setup:physics first.');
    process.exit(1);
  }
  run(python, ['-m', 'pip', 'install', 'pyinstaller>=6.18,<7']);
  run(python, [
    '-m',
    'PyInstaller',
    '--noconfirm',
    '--clean',
    '--onedir',
    '--name',
    'comet-physics',
    '--distpath',
    'build-backend',
    '--workpath',
    '.cache/pyinstaller',
    '--specpath',
    '.cache',
    '--collect-all',
    'mujoco',
    '--add-data',
    `${path.resolve('backend/data')}${process.platform === 'win32' ? ';' : ':'}data`,
    'backend/server.py',
  ]);
} else {
  if (!existsSync(python) && !process.env.COMET_PYTHON) {
    console.error('Run npm run setup:physics first.');
    process.exit(1);
  }
  run(python, ['-m', 'unittest', 'discover', '-s', 'backend/tests', '-v']);
}
