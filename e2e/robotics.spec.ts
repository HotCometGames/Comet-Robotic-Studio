import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
let app: ElectronApplication;
async function launch() {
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
  await expect(page.getByText(/MuJoCo 3/).last()).toBeVisible({ timeout: 30000 });
  return page;
}
test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0));
    await app.close().catch(() => {});
  }
});
const selected = (page: Page) => page.locator('[role="treeitem"][aria-selected="true"]');

test('assemble modules through the editor, configure a joint and connect typed ports', async () => {
  const page = await launch();
  await page.getByRole('button', { name: 'New robotics project', exact: true }).click();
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
  await page
    .getByRole('button', { name: 'Add module Generic computing controller', exact: true })
    .click();
  const controller = (await selected(page).getAttribute('data-node-id'))!;
  await page.locator(`[data-node-id="${motor}"]`).click();
  await page
    .getByLabel('Connection command', { exact: true })
    .selectOption(JSON.stringify({ moduleId: controller, portId: 'output' }));
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('PHYSICS PREVIEW')).toBeVisible();
  await expect(page.getByText(/1 joints/).last()).toBeVisible();
  await page.getByRole('button', { name: 'Pause simulation' }).click();
  await page.locator(`[data-node-id="${controller}"]`).click();
  await page.getByLabel('Command input', { exact: true }).fill('2');
  await page.getByLabel('Command input', { exact: true }).press('Enter');
  await expect(page.getByLabel('Live output', { exact: true })).toHaveText('2.0000');
  await page.getByRole('button', { name: 'Stop simulation' }).click();
  await expect(page.getByText('EDIT MODE')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('rover demo drives, exposes sensors, resets, and exports/imports into another project', async () => {
  const page = await launch();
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
    await page.getByRole('button', { name: 'Rover demo', exact: true }).click();
    await expect(page.getByLabel('Object name')).toHaveValue('Chassis');
    await expect(page.getByRole('treeitem')).toHaveCount(24);
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.getByText(/4 joints/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Forward', exact: true }).click();
    await page.locator('[data-node-id="range"]').click();
    await expect(page.getByLabel('Live distance', { exact: true })).toBeVisible();
    await expect
      .poll(
        async () => Number(await page.getByLabel('Live distance', { exact: true }).innerText()),
        { timeout: 10000 },
      )
      .toBeLessThan(3);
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
    expect(asset.scene.robotics.connections).toHaveLength(4);
    await page.getByRole('button', { name: 'New robotics project', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(1);
    await page.getByRole('button', { name: 'Import asset', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(21);
    await expect(page.locator('[data-node-id="chassis"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.getByText(/4 joints/).last()).toBeVisible();
    await page.getByRole('button', { name: 'Forward', exact: true }).click();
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
