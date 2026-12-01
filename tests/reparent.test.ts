import { beforeEach, describe, expect, it } from 'vitest';
import { createScene, makeNode, clone, type SceneDocument } from '../shared/scene';
import { matrixFor } from '../src/sceneTransforms';
import { useEditor } from '../src/store';
const state = () => useEditor.getState();
const node = (id: string) => state().scene.nodes.find((n) => n.id === id)!;
function expectSameWorld(id: string, before: SceneDocument) {
  const expected = matrixFor(
    before.nodes.find((n) => n.id === id)!,
    before,
  ).elements;
  const actual = matrixFor(node(id), state().scene).elements;
  actual.forEach((value, i) => expect(value).toBeCloseTo(expected[i], 8));
}
beforeEach(() => state().load(createScene(), null));

describe('world-preserving reparenting', () => {
  it('compensates nonuniform parent scale and restores dimensions on unparent', () => {
    state().update('body', {
      transform: { position: [3, -4, 5], rotation: [0, 0, 0], scale: [2, 3, 4] },
    });
    state().add('sphere');
    const child = state().selectedId!;
    state().update(child, {
      transform: { position: [8, 2, 7], rotation: [0, 0, 0], scale: [1, 2, 3] },
    });
    const before = clone(state().scene);
    state().reparent(child, 'body');
    expect(node(child).transform.scale).toEqual([0.5, 2 / 3, 0.75]);
    expectSameWorld(child, before);
    state().reparent(child, null);
    expectSameWorld(child, before);
    expect(node(child).transform.scale).toEqual([1, 2, 3]);
  });
  it('still inherits subsequent parent scaling rather than permanently ignoring it', () => {
    state().update('body', {
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] },
    });
    state().add('sphere');
    const child = state().selectedId!;
    state().reparent(child, 'body');
    expect(node(child).transform.scale).toEqual([0.5, 0.5, 0.5]);
    state().update('body', { transform: { ...node('body').transform, scale: [4, 4, 4] } });
    const world = matrixFor(node(child), state().scene);
    expect(Math.hypot(...world.elements.slice(0, 3))).toBeCloseTo(2);
    const beforeDetach = clone(state().scene);
    state().reparent(child, null);
    expectSameWorld(child, beforeDetach);
    expect(node(child).transform.scale).toEqual([2, 2, 2]);
  });
  it('preserves a complete subtree between nested rotated and uniformly scaled parents', () => {
    const scene = createScene();
    const a = makeNode('group', 'a'),
      b = makeNode('group', 'b'),
      nested = makeNode('group', 'nested');
    a.transform = { position: [3, 4, 5], rotation: [0.3, 0.5, -0.2], scale: [2, 2, 2] };
    b.transform = { position: [-2, 3, 4], rotation: [-0.2, 0.8, 0.1], scale: [3, 3, 3] };
    nested.parentId = 'b';
    nested.transform = { position: [1, 2, 3], rotation: [0.4, 0.2, 0.7], scale: [0.5, 0.5, 0.5] };
    scene.nodes[1].parentId = 'a';
    const child = makeNode('sphere', 'child');
    child.parentId = 'body';
    scene.nodes.push(a, b, nested, child);
    state().load(scene, null);
    const before = clone(scene);
    state().reparent('body', 'nested');
    expect(node('body').parentId).toBe('nested');
    expectSameWorld('body', before);
    expectSameWorld('child', before);
    state().undo();
    expect(state().scene).toEqual(before);
    state().redo();
    expectSameWorld('body', before);
    expectSameWorld('child', before);
    state().reparent('body', null);
    expectSameWorld('body', before);
    expectSameWorld('child', before);
  });
  it('rejects unrepresentable shear without changing the hierarchy or recording history', () => {
    state().update('body', {
      transform: { position: [0, 0, 0], rotation: [0, 0, Math.PI / 4], scale: [2, 1, 1] },
    });
    state().add('sphere');
    const child = state().selectedId!;
    const before = clone(state().scene);
    const history = state().past.length;
    state().reparent(child, 'body');
    expect(state().scene).toEqual(before);
    expect(state().past).toHaveLength(history);
    expect(state().error).toContain('shear');
    expect(state().message).toBe('Operation failed.');
  });
});
