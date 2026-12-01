import { describe, expect, it } from 'vitest';
import { clone, createScene, makeNode, parseScene } from '../shared/scene';

describe('portable scene document', () => {
  it('round-trips without renderer types', () => {
    const s = createScene('Physics test');
    expect(parseScene(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(s.nodes[1].transform.position).toEqual([0, 0, 2]);
  });
  it('rejects duplicate IDs, invalid numbers, scales and versions', () => {
    const s = createScene();
    s.nodes.push(clone(s.nodes[0]));
    expect(() => parseScene(s)).toThrow('duplicate');
    s.nodes.pop();
    s.nodes[1].transform.position[0] = NaN;
    expect(() => parseScene(s)).toThrow('transform');
    s.nodes[1].transform.position[0] = 0;
    s.nodes[1].transform.scale[0] = -1;
    expect(() => parseScene(s)).toThrow('scale');
    expect(() => parseScene({ ...createScene(), version: 99 })).toThrow('version');
  });
  it('rejects cyclic and missing parents', () => {
    const s = createScene();
    const a = makeNode('group', 'a'),
      b = makeNode('group', 'b');
    a.parentId = 'b';
    b.parentId = 'a';
    s.nodes.push(a, b);
    expect(() => parseScene(s)).toThrow('cycle');
    b.parentId = 'missing';
    expect(() => parseScene(s)).toThrow('existing');
  });
  it('accepts primitive parents but rejects missing parents and dynamic planes', () => {
    const s = createScene();
    s.nodes[1].parentId = 'ground';
    expect(parseScene(s).nodes[1].parentId).toBe('ground');
    s.nodes[1].parentId = 'missing';
    expect(() => parseScene(s)).toThrow('existing object');
    s.nodes[1].parentId = null;
    s.nodes[0].physics.motion = 'dynamic';
    expect(() => parseScene(s)).toThrow('static');
  });
  it('upgrades old projects without prefabs and validates self-contained prefab trees', () => {
    const old: any = createScene();
    delete old.prefabs;
    expect(parseScene(old).prefabs).toEqual([]);
    const s = createScene();
    s.prefabs.push({ id: 'prefab', name: 'Box', rootId: 'body', nodes: [clone(s.nodes[1])] });
    expect(parseScene(s).prefabs).toHaveLength(1);
    s.prefabs[0].nodes[0].parentId = 'ground';
    expect(() => parseScene(s)).toThrow('existing object');
    s.prefabs[0].nodes[0].parentId = null;
    s.prefabs[0].rootId = 'missing';
    expect(() => parseScene(s)).toThrow('matching root');
    s.prefabs[0].rootId = 'body';
    s.prefabs.push(clone(s.prefabs[0]));
    expect(() => parseScene(s)).toThrow('duplicate prefab');
  });
});
