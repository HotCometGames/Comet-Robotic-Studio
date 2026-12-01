import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { bootProject, switchProject, cleanHubProjects } from './hubHelpers';
let app: ElectronApplication;
let started: Awaited<ReturnType<typeof bootProject>>;
async function launch(template = 'Empty robotics project') {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: process.env.COMET_APP_EXECUTABLE,
    args: process.env.COMET_APP_EXECUTABLE
      ? []
      : [path.resolve('.'), ...(process.env.COMET_DEV ? ['--dev'] : [])],
    env,
  });
  const page = await app.firstWindow();
  started = await bootProject(app, page, template);
  await expect(page.locator('.studio')).toHaveAttribute('data-backend-ready', 'true', {
    timeout: 30000,
  });
  await expect(page.locator('.phase-badge')).toHaveCount(0);
  await expect(page.getByText('LOCAL WORKSPACE', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Drag to parent. Drop below to save.', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText('Drop on the scene name to unparent.', { exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.getByText('Ready. Add components or run the simulation.', { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('.statusbar')).not.toContainText('MuJoCo');
  return page;
}
test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0));
    await app.close().catch(() => {});
    await cleanHubProjects(app);
  }
});
const selected = (page: Page) => page.locator('[role="treeitem"][aria-selected="true"]');

test('assemble modules through the editor, configure a joint and connect typed ports', async () => {
  const page = await launch();
  await page.getByRole('button', { name: 'Add assembly', exact: true }).click();
  const root = (await selected(page).getAttribute('data-node-id'))!;
  await page.getByRole('button', { name: /Robotics modules/ }).click();
  const chassisCard = page.getByRole('button', { name: 'Add module Chassis', exact: true });
  await chassisCard.dragTo(page.locator(`[data-node-id="${root}"]`));
  await expect(page.getByLabel('Object name')).toHaveValue('Chassis');
  const chassis = (await selected(page).getAttribute('data-node-id'))!;
  await page.getByLabel('Module Mass', { exact: true }).fill('5');
  await page.getByLabel('Module Mass', { exact: true }).press('Enter');
  await expect(page.getByLabel('Module Mass', { exact: true })).toHaveValue('5');
  await page.locator(`[data-node-id="${root}"]`).click();
  await page.getByRole('button', { name: 'Add module Wheel assembly', exact: true }).click();
  const wheel = (await selected(page).getAttribute('data-node-id'))!;
  await page.locator(`[data-node-id="${root}"]`).click();
  await page.getByRole('button', { name: 'Add module Continuous joint', exact: true }).click();
  const joint = (await selected(page).getAttribute('data-node-id'))!;
  await page.getByLabel('Physical parent body').selectOption(chassis);
  await page.getByLabel('Physical child body').selectOption(wheel);
  await page.getByRole('button', { name: 'Apply physical joint' }).click();
  await page.locator(`[data-node-id="${root}"]`).click();
  await page.getByRole('button', { name: 'Add module Rotational motor', exact: true }).click();
  const motor = (await selected(page).getAttribute('data-node-id'))!;
  await page.getByLabel('Module Associated joint', { exact: true }).selectOption(joint);
  await page.locator(`[data-node-id="${root}"]`).click();
  const computing = page.getByRole('button', {
    name: 'Add module Generic computing controller',
    exact: true,
  });
  const beforeCount = await page.getByRole('treeitem').count();
  await computing.dragTo(page.locator(`[data-node-id="${root}"]`));
  const creation = page.getByRole('dialog', { name: 'Create script file', exact: true });
  await expect(creation).toBeVisible();
  await creation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('treeitem')).toHaveCount(beforeCount);
  await computing.dragTo(page.locator(`[data-node-id="${root}"]`));
  await creation.getByLabel('Script filename').fill('WheelKeyboardControl');
  await creation.getByLabel('Script starter').selectOption('motor');
  await page.screenshot({ path: 'test-results/script-creation-popup.png' });
  await creation.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(creation).toHaveCount(0);
  const controller = (await selected(page).getAttribute('data-node-id'))!;
  await expect(page.getByLabel('Attached script asset').locator('option:checked')).toHaveText(
    'WheelKeyboardControl.js',
  );
  await page
    .getByLabel('Script output motor', { exact: true })
    .selectOption(JSON.stringify({ moduleId: motor, portId: 'command' }));
  await page.locator(`[data-node-id="${motor}"]`).click();
  await expect(page.getByLabel('Input source command', { exact: true })).toContainText('motor');
  await expect(page.getByLabel('Connection command', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('PHYSICS PREVIEW')).toBeVisible();
  await expect(page.getByText(/1 joints/).last()).toBeVisible();
  await page.locator(`[data-node-id="${controller}"]`).click();
  await page.getByRole('button', { name: 'Enable keyboard controls', exact: true }).click();
  await page.keyboard.down('w');
  await expect(page.getByLabel('Live motor', { exact: true })).toHaveText('4.0000');
  await page.keyboard.up('w');
  await expect(page.getByLabel('Live motor', { exact: true })).toHaveText('0.0000');
  await page.keyboard.down('w');
  await expect(page.getByLabel('Live motor', { exact: true })).toHaveText('4.0000');
  await page.getByLabel('Show attachment points', { exact: true }).focus();
  await expect(page.getByLabel('Live motor', { exact: true })).toHaveText('0.0000');
  await page.keyboard.up('w');
  await page.getByRole('button', { name: 'Pause simulation', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Enable keyboard controls', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Stop simulation' }).click();
  await expect(page.getByText('EDIT MODE')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('rover demo drives, exposes sensors, resets, and exports/imports into another project', async () => {
  const page = await launch('Modular rover');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-rover-'));
  const file = path.join(directory, 'rover.cometasset');
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as any;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as any;
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as any;
    }, file);
    await expect(page.getByLabel('Object name')).toHaveValue('Rover chassis');
    await expect(page.getByRole('treeitem')).toHaveCount(30);
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.getByText(/4 joints/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Enable keyboard controls', exact: true }).click();
    await page.keyboard.down('w');
    await page.locator('[data-node-id="range"]').click();
    await expect(page.getByLabel('Live distance', { exact: true })).toBeVisible();
    await expect
      .poll(
        async () => Number(await page.getByLabel('Live distance', { exact: true }).innerText()),
        { timeout: 10000 },
      )
      .toBeLessThan(3);
    await page.keyboard.up('w');
    await page.locator('[data-node-id="imu"]').click();
    await expect(page.getByLabel('Live acceleration', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Pause simulation' }).click();
    await page.getByRole('button', { name: 'Reset simulation', exact: true }).click();
    await expect(page.getByTestId('simulation-time')).toHaveText('0.000s');
    await page.getByRole('button', { name: 'Stop simulation' }).click();
    await page.locator('[data-node-id="rover"]').click();
    await page.getByRole('button', { name: 'Export selection', exact: true }).click();
    await expect(page.getByText('Reusable robotics asset exported.')).toBeVisible();
    const asset = JSON.parse(await readFile(file, 'utf8'));
    expect(asset.scene.robotics.joints).toHaveLength(4);
    expect(
      asset.scene.nodes.flatMap((n: any) => Object.values(n.module?.script?.outputs ?? {}).flat()),
    ).toHaveLength(4);
    await switchProject(app, page, 'Empty robotics project');
    await expect(page.getByRole('treeitem')).toHaveCount(1);
    await page.getByRole('button', { name: 'Import asset', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(27);
    await expect(page.locator('[data-node-id="chassis"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.getByText(/4 joints/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Enable keyboard controls', exact: true }).click();
    await page.keyboard.down('w');
    await expect
      .poll(async () =>
        Number((await page.getByTestId('simulation-time').innerText()).replace('s', '')),
      )
      .toBeGreaterThan(0.05);
    await page.screenshot({ path: 'test-results/rover.png' });
    expect(errors).toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('script icons open the project and file in the remembered code editor', async () => {
  const page = await launch('Modular rover');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-vscode-'));
  const project = started.path;
  try {
    await app.evaluate(
      ({ dialog, app }, { project, directory }) => {
        app.setPath('userData', directory);
        dialog.showSaveDialog = (async () => ({ canceled: false, filePath: project })) as any;
        (globalThis as any).__editorLaunches = [];
        (globalThis as any).__editorPicks = 0;
        dialog.showOpenDialog = (async () => {
          (globalThis as any).__editorPicks++;
          return { canceled: false, filePaths: [process.execPath] };
        }) as any;
        const cp = process.getBuiltinModule('child_process'),
          EventEmitter = process.getBuiltinModule('events').EventEmitter;
        const execFile = cp.execFile;
        cp.execFile = (exe: string, ...args: any[]) => {
          if (exe !== 'reg.exe') return execFile(exe, ...args);
          const callback = args.at(-1);
          process.nextTick(() =>
            callback(
              null,
              `HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Code.exe\n    (Default)    REG_SZ    ${process.execPath}\n`,
            ),
          );
          return { kill: () => {} };
        };
        const original = cp.spawn;
        cp.spawn = (exe: string, args: string[], options: any) => {
          if (exe !== process.execPath) return original(exe, args, options);
          (globalThis as any).__editorLaunches.push({ exe, args });
          const child = new EventEmitter();
          child.unref = () => {};
          process.nextTick(() => child.emit('spawn'));
          return child;
        };
      },
      { project, directory },
    );
    await page.locator('[data-node-id="left-controller"]').click();
    await expect(page.getByLabel('Controller script source')).toHaveCount(0);
    await expect(page.getByLabel('Script output frontLeftMotor', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open in code editor', exact: true }).click();
    const chooser = page.getByRole('dialog', { name: 'Open with', exact: true });
    await expect(chooser).toBeVisible();
    const vsCode = chooser.getByRole('button', { name: 'Visual Studio Code', exact: true }).first();
    await expect(vsCode.locator('img')).toBeVisible();
    await vsCode.click();
    await page.screenshot({ path: 'test-results/editor-open-with.png' });
    await chooser.getByRole('button', { name: 'Use this app', exact: true }).click();
    await expect(chooser).toHaveCount(0);
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__editorLaunches.length))
      .toBe(1);
    const saved = JSON.parse(await readFile(project, 'utf8'));
    const asset = saved.scripts.find((a: any) => a.source.includes('frontLeftMotor'));
    const projectRoot = path.dirname(project);
    const file = path.join(projectRoot, 'Scripts', `${asset.name}.js`);
    const original = await readFile(file, 'utf8');
    expect(original).toContain('frontLeftMotor.set');
    const changed = `const steeringTrim = variable(2);\n${original}`;
    await writeFile(file, changed);
    await page.getByRole('button', { name: 'Reload script files', exact: true }).click();
    await expect(page.getByLabel('Script steeringTrim', { exact: true })).toHaveValue('2');
    await writeFile(file, 'function update(dt) { while(true) {} }');
    await page.getByRole('button', { name: 'Reload script files', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByLabel('Script steeringTrim', { exact: true })).toHaveValue('2');
    await page.getByRole('button', { name: 'Open in code editor', exact: true }).click();
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__editorLaunches.length))
      .toBe(2);
    await writeFile(file, changed);
    await page.getByRole('button', { name: /Project assets/ }).click();
    await expect(
      page.getByRole('button', { name: `Open script ${asset.name}.js`, exact: true }),
    ).toBeVisible();
    const icon = page.getByRole('button', { name: `Open script ${asset.name}.js`, exact: true });
    await expect(icon.locator('input')).toHaveCount(0);
    await expect(icon.locator('svg')).toHaveCount(1);
    await expect(icon.locator('strong')).toHaveCSS('white-space', 'normal');
    await page.screenshot({ path: 'test-results/script-file-assets.png' });
    await icon.click();
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__editorLaunches.at(-1).args))
      .toEqual([projectRoot, file]);
    expect(await app.evaluate(() => (globalThis as any).__editorPicks)).toBe(0);
    await page.getByRole('button', { name: 'Open project in code editor', exact: true }).click();
    await expect
      .poll(() => app.evaluate(() => (globalThis as any).__editorLaunches.at(-1).args))
      .toEqual([projectRoot]);
    await page.getByRole('button', { name: /Robotics modules/ }).click();
    await page
      .getByRole('button', { name: 'Add module Generic computing controller', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'Create script file' })
      .getByLabel('Script filename')
      .fill('ExtraControl');
    await page
      .getByRole('dialog', { name: 'Create script file' })
      .getByRole('button', { name: 'Create', exact: true })
      .click();
    const createdFilename = (await page
      .getByLabel('Attached script asset')
      .locator('option:checked')
      .textContent())!.trim();
    await page.locator('[data-node-id="chassis"]').click();
    await expect
      .poll(async () => {
        try {
          return await readFile(path.join(projectRoot, 'Scripts', createdFilename), 'utf8');
        } catch {
          return '';
        }
      })
      .toContain('function update(dt)');
    await expect(page.locator('.version')).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
