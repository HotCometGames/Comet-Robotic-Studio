import {
  validateRobotics,
  type ModuleInstance,
  type RoboticsDocument,
  type Value,
} from './robotics';
import { migrateControllers } from './controllerMigration';
import { normalizeScriptAssets, type ScriptAsset } from './scriptAssets';
/** Canonical document: plain JSON only. No renderer or physics-engine types. Z is up. */
export type Vec3 = [number, number, number];
export type Primitive = 'box' | 'sphere' | 'cylinder' | 'plane' | 'group';
export type Transform = { position: Vec3; rotation: Vec3; scale: Vec3 };
export interface SceneNode {
  id: string;
  parentId: string | null;
  name: string;
  kind: Primitive;
  visible: boolean;
  transform: Transform;
  color: string;
  physics: { motion: 'static' | 'dynamic'; mass: number; friction: number };
  module?: ModuleInstance;
}
export interface SceneDocument {
  version: 1;
  name: string;
  nodes: SceneNode[];
  settings: { gravity: Vec3; timestep: number };
  prefabs: Prefab[];
  robotics?: RoboticsDocument;
  scripts?: ScriptAsset[];
}
/** Self-contained, immutable-by-convention subtree snapshot stored with the project. */
export interface Prefab {
  id: string;
  name: string;
  rootId: string;
  nodes: SceneNode[];
  robotics?: RoboticsDocument;
}
export interface PhysicsFrame {
  time: number;
  transforms: { id: string; position: Vec3; quaternion: [number, number, number, number] }[];
  readings?: Record<string, Record<string, Value>>;
  scriptState?: Record<string, Record<string, Value>>;
  joints?: Record<string, { position: number; velocity: number }>;
  diagnostics?: {
    bodies: number;
    joints: number;
    actuators: number;
    sensors: number;
    warnings: string[];
  };
}
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const identity = (): Transform => ({
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
});
export function makeNode(kind: Primitive, id: string = crypto.randomUUID()): SceneNode {
  return {
    id,
    parentId: null,
    name: kind === 'group' ? 'Assembly' : kind[0].toUpperCase() + kind.slice(1),
    kind,
    visible: true,
    transform: {
      ...identity(),
      position: kind === 'plane' || kind === 'group' ? [0, 0, 0] : [0, 0, 2],
      scale: kind === 'plane' ? [12, 12, 1] : [1, 1, 1],
    },
    color: kind === 'plane' ? '#414e62' : '#f0a45b',
    physics: {
      motion: kind === 'plane' || kind === 'group' ? 'static' : 'dynamic',
      mass: 1,
      friction: 0.8,
    },
  };
}
export function createScene(name = 'Untitled project'): SceneDocument {
  const ground = makeNode('plane', 'ground');
  const body = makeNode('box', 'body');
  body.name = 'Rigid body';
  return {
    version: 1,
    name,
    nodes: [ground, body],
    settings: { gravity: [0, 0, -9.81], timestep: 0.002 },
    prefabs: [],
    scripts: [],
  };
}
const kinds = new Set(['box', 'sphere', 'cylinder', 'plane', 'group']);
function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function vec(v: unknown): v is Vec3 {
  return Array.isArray(v) && v.length === 3 && v.every(finite);
}
/** Validate at all persistence / IPC boundaries; reject cycles and unbounded data. */
export function parseScene(input: unknown): SceneDocument {
  if (!input || typeof input !== 'object') throw new Error('Project must be a JSON object.');
  const s = clone(input) as SceneDocument;
  if (s.version !== 1) throw new Error('Unsupported project version (expected 1).');
  if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > 200)
    throw new Error('Invalid project name.');
  if (!Array.isArray(s.nodes) || s.nodes.length > 2000)
    throw new Error('Invalid scene node list (maximum 2000).');
  if (
    !s.settings ||
    !vec(s.settings.gravity) ||
    !finite(s.settings.timestep) ||
    s.settings.timestep < 0.0001 ||
    s.settings.timestep > 0.02
  )
    throw new Error('Invalid simulation settings.');
  migrateControllers(s);
  validateNodes(s.nodes);
  const prefabs = s.prefabs === undefined ? [] : s.prefabs;
  if (!Array.isArray(prefabs) || prefabs.length > 200)
    throw new Error('Invalid prefab library (maximum 200).');
  const prefabIds = new Set<string>();
  let totalNodes = 0;
  for (const prefab of prefabs) {
    if (
      !prefab ||
      typeof prefab.id !== 'string' ||
      !prefab.id ||
      prefab.id.length > 200 ||
      prefabIds.has(prefab.id)
    )
      throw new Error('Invalid or duplicate prefab ID.');
    prefabIds.add(prefab.id);
    if (typeof prefab.name !== 'string' || !prefab.name.trim() || prefab.name.length > 200)
      throw new Error('Invalid prefab name.');
    if (!Array.isArray(prefab.nodes) || !prefab.nodes.length || prefab.nodes.length > 2000)
      throw new Error('Invalid prefab node list.');
    totalNodes += prefab.nodes.length;
    if (totalNodes > 10000) throw new Error('Prefab library exceeds 10000 total objects.');
    migrateControllers({ ...s, nodes: prefab.nodes, robotics: prefab.robotics });
    validateNodes(prefab.nodes);
    validateRobotics({ ...s, nodes: prefab.nodes, robotics: prefab.robotics });
    const roots = prefab.nodes.filter((n) => n.parentId === null);
    if (roots.length !== 1 || roots[0].id !== prefab.rootId)
      throw new Error('Prefab must contain exactly one matching root.');
  }
  // Older Phase 1 projects have no prefab library.
  const result = { ...s, prefabs };
  normalizeScriptAssets(result);
  for (const prefab of prefabs)
    validateRobotics({ ...result, nodes: prefab.nodes, robotics: prefab.robotics });
  validateRobotics(result);
  return clone(result);
}
function validateNodes(nodes: SceneNode[]) {
  const ids = new Set<string>();
  for (const n of nodes) {
    if (!n || typeof n.id !== 'string' || !n.id || n.id.length > 200 || ids.has(n.id))
      throw new Error('Invalid or duplicate object ID.');
    ids.add(n.id);
    if (
      !kinds.has(n.kind) ||
      typeof n.name !== 'string' ||
      n.name.length > 200 ||
      typeof n.visible !== 'boolean'
    )
      throw new Error('Invalid object metadata.');
    if (n.parentId !== null && typeof n.parentId !== 'string')
      throw new Error('Invalid parent ID.');
    if (
      !n.transform ||
      !vec(n.transform.position) ||
      !vec(n.transform.rotation) ||
      !vec(n.transform.scale) ||
      n.transform.scale.some((x) => x < 0.001 || x > 10000)
    )
      throw new Error('Invalid transform or scale.');
    if (!/^#[0-9a-f]{6}$/i.test(n.color)) throw new Error('Invalid material color.');
    if (
      !n.physics ||
      !['static', 'dynamic'].includes(n.physics.motion) ||
      !finite(n.physics.mass) ||
      n.physics.mass <= 0 ||
      !finite(n.physics.friction) ||
      n.physics.friction < 0
    )
      throw new Error('Invalid physics properties.');
    if ((n.kind === 'plane' || n.kind === 'group') && n.physics.motion !== 'static')
      throw new Error('Planes and assemblies must be static.');
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const seen = new Set([n.id]);
    let parent = n.parentId;
    while (parent !== null) {
      const p = byId.get(parent);
      if (!p) throw new Error('Parent must be an existing object.');
      if (seen.has(parent)) throw new Error('Scene hierarchy contains a cycle.');
      seen.add(parent);
      parent = p.parentId;
    }
  }
}
export function canReparent(scene: SceneDocument, id: string, parentId: string | null): boolean {
  const node = scene.nodes.find((n) => n.id === id);
  return (
    !!node &&
    node.parentId !== parentId &&
    (parentId === null ||
      (scene.nodes.some((n) => n.id === parentId) && !descendantIds(scene, id).has(parentId)))
  );
}
export function descendantIds(scene: SceneDocument, id: string): Set<string> {
  const ids = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of scene.nodes)
      if (n.parentId && ids.has(n.parentId) && !ids.has(n.id)) {
        ids.add(n.id);
        changed = true;
      }
  }
  return ids;
}
