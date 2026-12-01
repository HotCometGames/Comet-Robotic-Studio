import { beforeEach, describe, expect, it } from 'vitest';
import { canReparent, clone, createScene, makeNode, parseScene } from '../shared/scene';
import { isDirty, useEditor } from '../src/store';
import { matrixFor } from '../src/sceneTransforms';
const state = () => useEditor.getState();
beforeEach(() => state().load(createScene(), null));

describe('hierarchy parenting', () => {
  it('allows any object as parent, retains world coordinates, and supports undo/redo', () => {
    state().add('sphere');
    const id = state().selectedId!;
    const before = matrixFor(
      state().scene.nodes.find((n) => n.id === id)!,
      state().scene,
    );
    state().reparent(id, 'body');
    expect(state().scene.nodes.find((n) => n.id === id)?.parentId).toBe('body');
    expect(
      matrixFor(
        state().scene.nodes.find((n) => n.id === id)!,
        state().scene,
      ).elements,
    ).toEqual(before.elements);
    state().undo();
    expect(state().scene.nodes.find((n) => n.id === id)?.parentId).toBeNull();
    expect(
      matrixFor(
        state().scene.nodes.find((n) => n.id === id)!,
        state().scene,
      ).elements,
    ).toEqual(before.elements);
    state().redo();
    state().reparent(id, null);
    expect(state().scene.nodes.find((n) => n.id === id)?.parentId).toBeNull();
  });
  it('refuses self, descendant, nonexistent and no-op drops without history', () => {
    state().reparent('body', 'ground');
    const count = state().past.length;
    expect(canReparent(state().scene, 'ground', 'body')).toBe(false);
    for (const [id, parent] of [
      ['body', 'body'],
      ['ground', 'body'],
      ['body', 'missing'],
      ['body', 'ground'],
      ['missing', 'body'],
    ]) {
      state().reparent(id, parent);
    }
    expect(state().past).toHaveLength(count);
    expect(state().scene.nodes.find((n) => n.id === 'ground')?.parentId).toBeNull();
  });
});

describe('project prefab snapshots', () => {
  function saveTree() {
    state().add('sphere');
    const child = state().selectedId!;
    state().reparent(child, 'body');
    return { child, prefab: state().savePrefab('body')! };
  }
  it('captures a complete independent subtree and marks the project dirty', () => {
    const { prefab, child } = saveTree();
    const saved = clone(state().scene.prefabs[0]);
    expect(saved.id).toBe(prefab);
    expect(saved.nodes).toHaveLength(2);
    expect(saved.nodes.find((n) => n.id === child)?.parentId).toBe('body');
    state().update('body', { name: 'Changed' });
    expect(state().scene.prefabs[0]).toEqual(saved);
    state().select('body');
    state().remove();
    expect(state().scene.prefabs[0]).toEqual(saved);
    expect(isDirty()).toBe(true);
  });
  it('detaches a nested prefab root without losing its subtree', () => {
    state().add('group');
    const group = state().selectedId!;
    state().reparent('body', group);
    state().savePrefab('body');
    expect(state().scene.prefabs[0].nodes[0].parentId).toBeNull();
    expect(state().scene.nodes.find((n) => n.id === 'body')?.parentId).toBe(group);
  });
  it('instantiates with fresh IDs, valid internal parents and independent properties', () => {
    const { prefab } = saveTree();
    state().select(null);
    state().instantiatePrefab(prefab);
    const first = state().selectedId!;
    state().instantiatePrefab(prefab);
    const second = state().selectedId!;
    expect(first).not.toBe(second);
    expect(state().scene.nodes).toHaveLength(7);
    expect(new Set(state().scene.nodes.map((n) => n.id)).size).toBe(7);
    expect(state().scene.nodes.filter((n) => n.parentId === first)).toHaveLength(1);
    expect(state().scene.nodes.filter((n) => n.parentId === second)).toHaveLength(1);
    state().update(first, { color: '#ffffff' });
    expect(state().scene.prefabs[0].nodes[0].color).not.toBe('#ffffff');
    expect(parseScene(state().scene)).toEqual(state().scene);
  });
  it('persists prefabs and supports undo/redo, renaming and deletion without deleting instances', () => {
    const { prefab } = saveTree();
    state().load(JSON.parse(JSON.stringify(state().scene)), 'prefabs.comet');
    expect(state().scene.prefabs).toHaveLength(1);
    state().renamePrefab(prefab, 'Robot');
    state().instantiatePrefab(prefab);
    const count = state().scene.nodes.length;
    state().deletePrefab(prefab);
    expect(state().scene.prefabs).toHaveLength(0);
    expect(state().scene.nodes).toHaveLength(count);
    state().undo();
    expect(state().scene.prefabs[0].name).toBe('Robot');
    state().redo();
    expect(state().scene.prefabs).toHaveLength(0);
  });
  it('library saves are one transaction and blocked during simulation', () => {
    state().savePrefab('body');
    expect(state().scene.prefabs).toHaveLength(1);
    state().undo();
    expect(state().scene.prefabs).toHaveLength(0);
    state().redo();
    const before = clone(state().scene);
    useEditor.setState({ status: 'running' });
    state().savePrefab('body');
    state().instantiatePrefab(before.prefabs[0].id);
    state().deletePrefab(before.prefabs[0].id);
    state().reparent('body', 'ground');
    expect(state().scene).toEqual(before);
  });
  it('assigns unambiguous names for repeated prefab saves', () => {
    state().savePrefab('body');
    state().savePrefab('body');
    expect(state().scene.prefabs.map((p) => p.name)).toEqual(['Rigid body', 'Rigid body 2']);
  });
});
