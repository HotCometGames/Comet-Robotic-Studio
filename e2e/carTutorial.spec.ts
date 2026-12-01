import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { bootProject, cleanHubProjects } from './hubHelpers';

let app: ElectronApplication;
test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0));
    await app.close().catch(() => {});
    await cleanHubProjects(app);
  }
});
test('car onboarding protects work and teaches a real build, edit, drive, turn and save', async () => {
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
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await bootProject(app, page);
  await expect(page.locator('.studio')).toHaveAttribute('data-backend-ready', 'true', {
    timeout: 30000,
  });
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-car-lesson-'));
  const file = path.join(directory, 'my-first-car', 'my-first-car.comet');
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as any;
      dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as any;
    }, file);
    await page.getByRole('button', { name: 'Add Sphere', exact: true }).click();
    await page.getByRole('button', { name: 'Build a car bot', exact: true }).click();
    const intro = page.getByRole('dialog', { name: 'Build your first car bot.' });
    await expect(intro).toBeVisible();
    await expect(page.getByRole('treeitem')).toHaveCount(3);
    await page.getByRole('button', { name: 'Start car bot lesson', exact: true }).click();
    await expect(intro).toBeVisible();
    await expect(page.getByRole('treeitem')).toHaveCount(3);
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as any;
    });
    await page.getByRole('button', { name: 'Start car bot lesson', exact: true }).click();
    const lesson = page.getByRole('complementary', { name: 'Car bot lesson', exact: true });
    await expect(lesson).toBeVisible();
    await expect(page.getByRole('treeitem')).toHaveCount(2);
    const next = lesson.getByRole('button', { name: 'Next', exact: true });
    await next.click();
    await expect(next).toBeDisabled();
    await lesson.getByRole('button', { name: 'Add car chassis', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(3);
    await next.click();
    await lesson.getByRole('button', { name: 'Add four wheels', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(11);
    await next.click();
    await lesson.getByRole('button', { name: 'Create axle joints', exact: true }).click();
    await next.click();
    await lesson.getByRole('button', { name: 'Add wheel motors', exact: true }).click();
    await next.click();
    await lesson.getByRole('button', { name: 'Connect drive controllers', exact: true }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(22);
    await next.click();
    await expect(lesson.getByRole('heading', { name: 'Make a real edit' })).toBeVisible();
    await expect(next).toBeDisabled();
    await page.getByLabel('Module Mass', { exact: true }).fill('4');
    await page.getByLabel('Module Mass', { exact: true }).press('Enter');
    await next.click();
    await lesson.getByRole('button', { name: 'Compile & run car', exact: true }).click();
    await expect(next).toBeEnabled();
    await next.click();
    await expect(next).toBeDisabled();
    await page.getByRole('button', { name: 'Minimize car lesson' }).click();
    await page.getByRole('button', { name: 'Enable keyboard controls', exact: true }).click();
    await page.keyboard.down('w');
    await expect
      .poll(
        async () =>
          Number((await page.getByTestId('simulation-time').innerText()).replace('s', '')),
        { timeout: 10000 },
      )
      .toBeGreaterThan(0.8);
    await page.getByRole('button', { name: 'Resume car bot lesson' }).click();
    await expect(next).toBeEnabled({ timeout: 10000 });
    await page.keyboard.up('w');
    await next.click();
    await page.keyboard.down('a');
    await expect(next).toBeEnabled({ timeout: 10000 });
    await page.keyboard.up('a');
    await next.click();
    await lesson.getByRole('button', { name: 'Stop & save car prefab', exact: true }).click();
    await expect(page.getByText('EDIT MODE')).toBeVisible();
    await next.click();
    await expect(
      lesson.getByRole('heading', { name: 'Save your project', exact: true }),
    ).toBeVisible();
    await lesson.getByRole('button', { name: 'Save car project', exact: true }).click();
    await lesson.getByRole('button', { name: 'Finish lesson', exact: true }).click();
    await expect(lesson.getByRole('heading', { name: 'Your car bot is ready.' })).toBeVisible();
    const project = JSON.parse(await readFile(file, 'utf8'));
    expect(project.nodes).toHaveLength(22);
    expect(project.robotics.joints).toHaveLength(4);
    expect(
      project.nodes.flatMap((n: any) => Object.values(n.module?.script?.outputs ?? {}).flat()),
    ).toHaveLength(4);
    expect(project.prefabs).toHaveLength(1);
    expect(project.prefabs[0].robotics.joints).toHaveLength(4);
    await page.screenshot({ path: 'test-results/car-onboarding.png' });
    await lesson.getByRole('button', { name: 'Keep building', exact: true }).click();
    await expect(lesson).toHaveCount(0);
    await expect(page.getByRole('treeitem')).toHaveCount(22);
    expect(errors).toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
