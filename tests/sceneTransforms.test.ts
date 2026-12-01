import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createScene, makeNode, type PhysicsFrame } from '../shared/scene';
import { previewLocalMatrix } from '../src/sceneTransforms';

it('displays independent world-space child physics under a moving object parent', () => {
  const scene = createScene();
  const child = makeNode('sphere', 'child');
  child.parentId = 'body';
  scene.nodes.push(child);
  const frame: PhysicsFrame = {
    time: 1,
    transforms: [
      { id: 'body', position: [3, 0, 1], quaternion: [0, 0, 0, 1] },
      { id: 'child', position: [3, 0, 3], quaternion: [0, 0, 0, 1] },
    ],
  };
  const world = previewLocalMatrix(scene.nodes[1], scene, frame).multiply(
    previewLocalMatrix(child, scene, frame),
  );
  expect(new Vector3().setFromMatrixPosition(world).toArray()).toEqual([3, 0, 3]);
  child.physics.motion = 'static';
  frame.transforms.pop();
  const staticWorld = previewLocalMatrix(scene.nodes[1], scene, frame).multiply(
    previewLocalMatrix(child, scene, frame),
  );
  expect(new Vector3().setFromMatrixPosition(staticWorld).toArray()).toEqual([0, 0, 4]);
});
