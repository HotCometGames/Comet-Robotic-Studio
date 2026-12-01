import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { PerspectiveCamera, Vector3 } from 'three';
import { bootProject, switchProject, cleanHubProjects } from './hubHelpers';
let app: ElectronApplication;
test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0));
    await app.close().catch(() => {});
    await cleanHubProjects(app);
  }
});

test('hierarchy drag parenting and project prefab persistence', async () => {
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
  await expect(page.getByLabel('Object name')).toHaveValue('Rigid body', { timeout: 30000 });
  await page.getByRole('button', { name: 'Add Sphere', exact: true }).click();
  const sphere = page
    .getByRole('treeitem')
    .filter({ has: page.getByText('Sphere', { exact: true }) });
  const body = page.locator('[data-node-id="body"]');
  const sphereId = (await sphere.getAttribute('data-node-id'))!;
  await body.click();
  for (const [axis, scale] of [
    ['X', '2'],
    ['Y', '3'],
    ['Z', '4'],
  ]) {
    const input = page.getByLabel(`scale ${axis}`, { exact: true });
    await input.fill(scale);
    await input.press('Enter');
  }
  await sphere.dragTo(body);
  await expect(page.getByLabel('Parent object')).toHaveValue('body');
  await expect(page.getByLabel('scale X', { exact: true })).toHaveValue('0.5');
  await expect(page.getByLabel('scale Y', { exact: true })).toHaveValue('0.3333');
  await expect(page.getByLabel('scale Z', { exact: true })).toHaveValue('0.25');
  await expect(body).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByLabel('Parent object')).toHaveValue('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByLabel('Parent object')).toHaveValue('body');
  // Self/descendant drops must not introduce cycles.
  await body.dragTo(page.locator(`[data-node-id="${sphereId}"]`));
  await body.click();
  await expect(page.getByLabel('Parent object')).toHaveValue('');
  await page
    .locator(`[data-node-id="${sphereId}"] .tree-name`)
    .dragTo(page.getByTestId('scene-root').locator('span'));
  await page.locator(`[data-node-id="${sphereId}"]`).click();
  await expect(page.getByLabel('Parent object')).toHaveValue('');
  for (const axis of ['X', 'Y', 'Z'])
    await expect(page.getByLabel(`scale ${axis}`, { exact: true })).toHaveValue('1');
  await page.locator(`[data-node-id="${sphereId}"]`).dragTo(body);
  await body.dragTo(page.getByRole('region', { name: 'Asset browser', exact: true }), {
    targetPosition: { x: 300, y: 20 },
  });
  const prefab = page.getByRole('button', { name: 'Instantiate prefab Rigid body', exact: true });
  await expect(prefab).toBeVisible();
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  await expect(page.getByText('2 objects · snapshot')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(prefab).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(prefab).toBeVisible();
  await prefab.click();
  await expect(page.getByRole('treeitem')).toHaveCount(5);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-prefab-e2e-'));
  const file = path.join(directory, 'prefabs', 'prefabs.comet');
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as any;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as any;
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as any;
    }, file);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: /^Save as/ }).click();
    await expect(page.getByText('Project saved to disk.')).toBeVisible();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.prefabs).toHaveLength(1);
    expect(saved.prefabs[0].nodes).toHaveLength(2);
    expect(saved.nodes).toHaveLength(5);
    await switchProject(app, page, 'Blank project');
    await expect(prefab).toHaveCount(0);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: /^Open project…/ }).click();
    await page.getByRole('button', { name: /Project assets/ }).click();
    await expect(prefab).toBeVisible();
    await expect(page.getByRole('treeitem')).toHaveCount(5);
    await prefab.click();
    await expect(page.getByRole('treeitem')).toHaveCount(7);
    const persisted = await page.evaluate(async (scene) => {
      await window.studio.compile(scene);
      return window.studio.step(5);
    }, saved);
    expect(persisted.transforms).toHaveLength(4);
    expect(errors).toEqual([]);
    await page.screenshot({ path: 'test-results/prefabs.png' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('desktop editing, persistence and real MuJoCo IPC', async () => {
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
  if (process.env.COMET_APP_EXECUTABLE) {
    const backend = await page.evaluate(() => window.studio.backendInfo());
    expect(backend.python).toMatch(/physics[\\/]comet-physics(?:\.exe)?$/);
  }
  await expect(page.getByLabel('Object name')).toHaveValue('Rigid body');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByText('3D viewport unavailable')).toHaveCount(0);
  // The inspector commits a numeric edit as one undo transaction.
  const z = page.getByLabel('position Z', { exact: true });
  await z.fill('3');
  await z.press('Enter');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(z).toHaveValue('2');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(z).toHaveValue('3');
  await page.getByRole('button', { name: 'Add Sphere', exact: true }).click();
  await expect(page.getByLabel('Object name')).toHaveValue('Sphere');
  await page.getByRole('button', { name: 'Add assembly', exact: true }).click();
  await page.getByRole('button', { name: 'Add Cylinder', exact: true }).click();
  await expect(page.getByLabel('Parent object')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await page.getByRole('button', { name: 'Scale', exact: true }).click();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  // Resize the explorer panel.
  const separator = page.getByRole('separator').first();
  const bounds = (await separator.boundingBox())!;
  await page.mouse.move(bounds.x + 2, bounds.y + 40);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 42, bounds.y + 40);
  await page.mouse.up();
  expect((await separator.boundingBox())!.x).toBeGreaterThan(bounds.x + 20);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'comet-e2e-'));
  const file = path.join(directory, 'integration', 'integration.comet');
  try {
    // Exercise real save/open IPC and disk IO; replace only native OS dialogs.
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: file })) as any;
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as any;
      dialog.showMessageBox = (async () => ({ response: 1, checkboxChecked: false })) as any;
    }, file);
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: /^Save as/ }).click();
    await expect(page.getByText('Project saved to disk.')).toBeVisible();
    const saved = JSON.parse(await readFile(file, 'utf8'));
    expect(saved.nodes).toHaveLength(5);
    await page.getByRole('button', { name: 'Delete object', exact: true }).click();
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: /^Open project…/ }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(5);
    // Full renderer -> preload -> Electron -> Python/MuJoCo -> renderer roundtrip.
    const frame = await page.evaluate(async (scene) => {
      await window.studio.compile(scene);
      return window.studio.step(500);
    }, saved);
    const body = frame.transforms.find((t) => t.id === 'body')!;
    expect(frame.time).toBeCloseTo(1);
    expect(body.position[2]).toBeLessThan(3);
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await expect(page.getByRole('button', { name: 'Pause simulation' })).toBeVisible();
    await expect
      .poll(async () =>
        Number((await page.getByTestId('simulation-time').innerText()).replace('s', '')),
      )
      .toBeGreaterThan(0.05);
    await expect(page.getByText('PHYSICS PREVIEW')).toBeVisible();
    await page.getByRole('button', { name: 'Pause simulation' }).click();
    await page.getByRole('button', { name: 'Stop simulation' }).click();
    await expect(page.getByText('EDIT MODE')).toBeVisible();
    await page.getByRole('treeitem').filter({ hasText: 'Rigid body' }).click();
    await expect(page.getByLabel('position Z', { exact: true })).toHaveValue('3');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let n = 0;
          const tick = () => {
            if (++n > 10) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    await page.screenshot({ path: 'test-results/studio.png' });
    // Drag a real 3D gizmo handle, not a mocked store action.
    await page.getByRole('button', { name: 'Focus selection', exact: true }).click();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let frames = 0;
          const tick = () => {
            if (++frames > 10) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    const viewport = (await page.locator('canvas').boundingBox())!;
    const camera = new PerspectiveCamera(45, viewport.width / viewport.height, 0.05, 500);
    camera.up.set(0, 0, 1);
    camera.position.set(6, -8, 9);
    camera.lookAt(0, 0, 3);
    camera.updateMatrixWorld();
    const projected = new Vector3(0.95, 0, 3).project(camera);
    const handle = {
      x: viewport.x + ((projected.x + 1) * viewport.width) / 2,
      y: viewport.y + ((1 - projected.y) * viewport.height) / 2,
    };
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 60, handle.y + 20, { steps: 8 });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await page.getByLabel('position X', { exact: true }).inputValue()))
      .toBeGreaterThan(0.1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByLabel('position X', { exact: true })).toHaveValue('0');
    await page.getByRole('button', { name: 'Scale', exact: true }).click();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await page.mouse.move(handle.x, handle.y);
    await page.mouse.down();
    await page.mouse.move(handle.x + 40, handle.y + 13, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByLabel('Object name')).toHaveValue('Rigid body');
    await expect
      .poll(async () => Number(await page.getByLabel('scale X', { exact: true }).inputValue()))
      .toBeGreaterThan(1);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByLabel('scale X', { exact: true })).toHaveValue('1');
    await page.getByRole('button', { name: 'Rotate', exact: true }).click();
    const rotation = page.getByLabel('rotation Z', { exact: true });
    await rotation.fill('45');
    await rotation.press('Enter');
    await expect(rotation).toHaveValue('45');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(rotation).toHaveValue('0');
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: /New project/ }).click();
    await expect(page.getByRole('heading', { name: 'Choose your starting point' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
