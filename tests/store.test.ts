import { beforeEach, describe, expect, it } from 'vitest';
import { createScene } from '../shared/scene';
import { isDirty, useEditor } from '../src/store';
const state = () => useEditor.getState();
beforeEach(() => state().load(createScene(), null));

describe('editor transactions and history', () => {
  it('adds, edits, undoes and redoes serialized states', () => {
    state().add('sphere');
    const id = state().selectedId!;
    expect(state().scene.nodes).toHaveLength(3);
    state().update(id, { name: 'Ball' });
    state().undo();
    expect(state().scene.nodes.at(-1)?.name).toBe('Sphere');
    state().undo();
    expect(state().scene.nodes).toHaveLength(2);
    expect(isDirty()).toBe(false);
    state().redo();
    state().redo();
    expect(state().scene.nodes.at(-1)?.name).toBe('Ball');
    expect(isDirty()).toBe(true);
  });
  it('clears redo on a new branch', () => {
    state().add('box');
    state().undo();
    state().add('cylinder');
    expect(state().future).toHaveLength(0);
  });
  it('duplicates and deletes complete hierarchies atomically', () => {
    state().add('group');
    const parent = state().selectedId!;
    state().add('box');
    state().select(parent);
    state().duplicate();
    const copy = state().selectedId!;
    expect(state().scene.nodes.filter((n) => n.parentId === copy)).toHaveLength(1);
    expect(state().scene.nodes).toHaveLength(6);
    state().remove();
    expect(state().scene.nodes).toHaveLength(4);
    state().undo();
    expect(state().scene.nodes).toHaveLength(6);
  });
  it('does not record invalid edits or allow authoring during simulation', () => {
    state().update('body', {
      transform: { position: [0, 0, 2], rotation: [0, 0, 0], scale: [0, 1, 1] },
    });
    expect(state().past).toHaveLength(0);
    expect(state().error).toContain('scale');
    useEditor.setState({ status: 'running' });
    state().add('sphere');
    state().remove();
    expect(state().scene.nodes).toHaveLength(2);
    expect(state().past).toHaveLength(0);
  });
  it('resets history and file identity on load', () => {
    state().add('box');
    state().load(createScene('Loaded'), 'sample.comet');
    expect(state().past).toHaveLength(0);
    expect(state().path).toBe('sample.comet');
    expect(isDirty()).toBe(false);
  });
});
