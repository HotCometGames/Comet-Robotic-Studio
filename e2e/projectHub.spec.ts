import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { bootProject, cleanHubProjects } from './hubHelpers';

let app: ElectronApplication;
let originalApp: ElectronApplication | undefined;
test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0));
    await app.close().catch(() => {});
    await cleanHubProjects(app);
    if (originalApp && originalApp !== app) await cleanHubProjects(originalApp);
  }
});
test('project hub creates folders immediately and reopens existing templates safely', async () => {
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
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  await expect(page.locator('.studio')).toHaveCount(0);
  const project = await bootProject(app, page, 'Modular rover');
  originalApp = app;
  const original = await readFile(project.path, 'utf8');
  expect(JSON.parse(original).robotics.joints).toHaveLength(4);
  expect((await stat(path.join(project.root, 'Scripts'))).isDirectory()).toBe(true);
  await expect(page.getByRole('button', { name: 'Rover demo', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New robotics project', exact: true })).toHaveCount(
    0,
  );
  await page.getByRole('button', { name: 'Project hub', exact: true }).click();
  await expect(
    page.getByRole('button', { name: `Open project ${project.name}`, exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/project-hub.png' });
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill(project.name);
  await page.getByRole('button', { name: 'Choose location', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  const copyName = `${project.name}(1)`;
  const copyPath = path.join(project.directory, copyName, `${copyName}.comet`);
  await expect(page.getByText(`Studio created "${copyName}"`)).toBeVisible();
  expect(JSON.parse(await readFile(copyPath, 'utf8')).name).toBe(copyName);
  expect(await readFile(project.path, 'utf8')).toBe(original);
  expect((await stat(path.join(project.directory, copyName, 'Scripts'))).isDirectory()).toBe(true);
  await page.screenshot({ path: 'test-results/project-creation.png' });
  await page.getByRole('button', { name: 'Project hub', exact: true }).click();
  await expect(
    page.getByRole('button', { name: `Open project ${copyName}`, exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: `Open project ${project.name}`, exact: true }).click();
  await expect(page.getByRole('treeitem')).toHaveCount(30);
  await page.getByLabel('Module Mass', { exact: true }).fill('5');
  await page.getByLabel('Module Mass', { exact: true }).press('Enter');
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0 })) as any;
  });
  await page.getByRole('button', { name: 'Project hub', exact: true }).click();
  await expect(page.locator('.studio')).toBeVisible();
  await expect(page.getByLabel('Module Mass', { exact: true })).toHaveValue('5');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect(page.getByText('Project saved to disk.')).toBeVisible();
  await page.getByRole('button', { name: 'Project hub', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  const persisted = await page.evaluate(() => window.studio.projectHub());
  expect(persisted.projects.some((p) => p.path === project.path)).toBe(true);
  const copyFolder = path.join(project.directory, copyName);
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (async () => ({ response: 0 })) as any;
  });
  await page.getByRole('button', { name: `Delete project ${copyName}` }).click();
  await expect(page.getByRole('button', { name: `Open project ${copyName}` })).toBeVisible();
  expect((await stat(copyFolder)).isDirectory()).toBe(true);
  await app.evaluate(({ dialog }) => {
    (globalThis as any).__cometDeleteOptions = undefined;
    dialog.showMessageBox = (async (...args: any[]) => {
      (globalThis as any).__cometDeleteOptions = args[args.length - 1];
      return { response: 1 };
    }) as any;
  });
  await page.getByRole('button', { name: `Delete project ${copyName}` }).click();
  await expect(page.getByRole('button', { name: `Open project ${copyName}` })).toHaveCount(0);
  await expect(stat(copyFolder)).rejects.toThrow();
  expect((await stat(project.path)).isFile()).toBe(true);
  const deleteOptions = await app.evaluate(() => (globalThis as any).__cometDeleteOptions);
  expect(deleteOptions.detail).toContain(copyFolder);
  expect(deleteOptions.buttons).toEqual(['Cancel', 'Delete project']);
  await app.evaluate(({ app }) => app.exit(0));
  await app.close().catch(() => {});
  app = await electron.launch({
    executablePath: process.env.COMET_APP_EXECUTABLE,
    args: process.env.COMET_APP_EXECUTABLE
      ? []
      : [path.resolve('.'), ...(process.env.COMET_DEV ? ['--dev'] : [])],
    env,
  });
  await app.evaluate(({ app }, location) => app.setPath('userData', location), project.directory);
  const reopened = await app.firstWindow();
  await expect(reopened.getByRole('heading', { name: 'Your projects' })).toBeVisible();
  // Refresh after selecting the isolated user-data directory for this test process.
  await reopened.getByRole('button', { name: 'New project', exact: true }).click();
  await reopened.getByRole('button', { name: 'Back to projects', exact: true }).click();
  await reopened.getByRole('button', { name: `Open project ${project.name}`, exact: true }).click();
  await expect(reopened.getByLabel('Module Mass', { exact: true })).toHaveValue('5');
});
