import type { ElectronApplication, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const roots = new Map<ElectronApplication, string>();
let sequence = 0;
export async function bootProject(
  app: ElectronApplication,
  page: Page,
  template = 'Blank project',
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-hub-e2e-'));
  roots.set(app, directory);
  await app.evaluate(({ app }, directory) => {
    app.setPath('userData', directory);
  }, directory);
  return switchProject(app, page, template);
}
export async function switchProject(app: ElectronApplication, page: Page, template: string) {
  const directory = roots.get(app)!;
  await app.evaluate(({ dialog }, directory) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = ((...args: any[]) => {
      if (args.at(-1)?.properties?.includes('openDirectory'))
        return Promise.resolve({ canceled: false, filePaths: [directory] });
      return (original as any)(...args);
    }) as any;
  }, directory);
  if (await page.locator('.studio').count())
    await page.getByRole('button', { name: 'Project hub', exact: true }).click();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const name = `Project ${++sequence}`;
  await page.getByRole('button', { name: template, exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Choose location', exact: true }).click();
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.locator('.studio')).toHaveAttribute('data-backend-ready', 'true', {
    timeout: 30000,
  });
  return {
    directory,
    path: path.join(directory, name, `${name}.comet`),
    root: path.join(directory, name),
    name,
  };
}
export async function cleanHubProjects(app: ElectronApplication) {
  const directory = roots.get(app);
  if (directory) {
    await rm(directory, { recursive: true, force: true });
    roots.delete(app);
  }
}
