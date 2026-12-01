/** Renderer adapter math. Canonical scene types remain independent of Three.js. */
import * as THREE from 'three';
import type { PhysicsFrame, SceneDocument, SceneNode, Transform } from '../shared/scene';

export function matrixFor(node: SceneNode, scene: SceneDocument): THREE.Matrix4 {
  const t = node.transform;
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...t.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rotation)),
    new THREE.Vector3(...t.scale),
  );
  if (!node.parentId) return m;
  return matrixFor(
    scene.nodes.find((n) => n.id === node.parentId)!,
    scene,
  ).multiply(m);
}
/** Change coordinate systems, not appearance: local = inverse(new parent world) * old world.
 * Scale stays inherited after the operation; this is a one-time compensation.
 */
export function transformForParent(
  node: SceneNode,
  scene: SceneDocument,
  parentId: string | null,
): Transform {
  const local = matrixFor(node, scene);
  if (parentId !== null) {
    const parent = scene.nodes.find((n) => n.id === parentId);
    if (!parent) throw new Error('Parent must be an existing object.');
    const parentWorld = matrixFor(parent, scene);
    if (!Number.isFinite(parentWorld.determinant()) || parentWorld.determinant() <= 0)
      throw new Error('Cannot reparent beneath a singular or invalid transform.');
    local.premultiply(parentWorld.invert());
  }
  return transformFromMatrix(local);
}
export function transformFromMatrix(local: THREE.Matrix4): Transform {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  local.decompose(position, quaternion, scale);
  const reconstructed = new THREE.Matrix4().compose(position, quaternion, scale);
  // A rotated child beneath nonuniform scale can require shear, which the current
  // serializable TRS model cannot express. Reject atomically instead of distorting it.
  if (
    local.elements.some(
      (value, i) =>
        !Number.isFinite(value) ||
        Math.abs(value - reconstructed.elements[i]) > 1e-8 * Math.max(1, Math.abs(value)),
    )
  )
    throw new Error(
      'Cannot preserve this object’s shape with that parent: rotated, nonuniform scales would require shear. Use uniform parent scale or align the object and parent rotations.',
    );
  const rotation = new THREE.Euler().setFromQuaternion(quaternion, 'XYZ');
  return {
    position: position.toArray(),
    rotation: [rotation.x, rotation.y, rotation.z],
    scale: scale.toArray(),
  };
}
function previewWorld(node: SceneNode, scene: SceneDocument, frame: PhysicsFrame): THREE.Matrix4 {
  const authored = matrixFor(node, scene);
  const pose = frame.transforms.find((t) => t.id === node.id);
  if (!pose) return authored;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...pose.position),
    new THREE.Quaternion(...pose.quaternion),
    new THREE.Vector3().setFromMatrixScale(authored),
  );
}
/** Independent physics bodies report world poses, even when their editor parents move.
 * Use full matrices to avoid introducing shear errors under nonuniform parent scales.
 * Static objects without a worker pose retain their compiled authored world transform. */
export function previewLocalMatrix(
  node: SceneNode,
  scene: SceneDocument,
  frame: PhysicsFrame,
): THREE.Matrix4 {
  const m = previewWorld(node, scene, frame);
  if (node.parentId)
    m.premultiply(
      previewWorld(
        scene.nodes.find((n) => n.id === node.parentId)!,
        scene,
        frame,
      ).invert(),
    );
  return m;
}
