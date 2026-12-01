import * as THREE from 'three';
import { useEditor } from './store';
import { makeModule, createRoboticsProject } from '../shared/robots';
import { clone, canReparent, type SceneDocument, type SceneNode, type Vec3 } from '../shared/scene';
import {
  definitionFor,
  definitions,
  emptyRobotics,
  attachmentCompatible,
  propertyValid,
  type ControlCommand,
  type Endpoint,
  type Value,
  type AttachmentPoint,
} from '../shared/robotics';
import { exportRobotAsset, importRobotAsset, type RobotAsset } from '../shared/assets';
import { matrixFor, transformForParent, transformFromMatrix } from './sceneTransforms';
import { materializeScriptFiles } from './scriptActions';
import { addScriptAsset } from '../shared/scriptAssets';

export function addModule(
  definitionId: string,
  parentId?: string | null,
  position?: Vec3,
  script?: { name: string; source: string },
) {
  const s = useEditor.getState();
  const definition = definitions(s.scene).find((d) => d.id === definitionId);
  if (!definition || s.status !== 'editing') return null;
  const n = makeModule(definition);
  n.parentId =
    parentId === undefined
      ? (s.scene.nodes.find((n) => n.id === s.selectedId && n.kind === 'group')?.id ?? null)
      : parentId;
  if (position) n.transform.position = position;
  s.edit((scene) => {
    scene.robotics ??= emptyRobotics();
    scene.nodes.push(n);
    if (script) {
      addScriptAsset(scene, script.name, script.source, n.id);
      n.name = `${script.name} controller`;
    }
  });
  if (!useEditor.getState().scene.nodes.some((x) => x.id === n.id)) return null;
  s.select(n.id);
  if (definition.simulation.kind === 'controller') materializeScriptFiles();
  return n.id;
}
export function updateModule(id: string, key: string, value: Value) {
  useEditor.getState().edit((scene) => {
    const node = scene.nodes.find((n) => n.id === id);
    if (!node?.module) throw new Error('Module not found.');
    const property = definitionFor(scene, node)?.properties[key];
    if (!property || !propertyValid(property, value))
      throw new Error(`${node.name}: invalid ${property?.label ?? key}.`);
    node.module.values[key] = clone(value);
    if (key === 'mass' || key === 'friction') node.physics[key] = Number(value);
    if (key === 'motion') node.physics.motion = value as 'static' | 'dynamic';
  });
}
export function applyJoint(id: string, parent: string, child: string) {
  useEditor.getState().edit((scene) => {
    const owner = scene.nodes.find((n) => n.id === id);
    if (!owner?.module || definitionFor(scene, owner)?.simulation.kind !== 'joint')
      throw new Error('Select a joint module.');
    const r = (scene.robotics ??= emptyRobotics());
    owner.module.values.parentBody = parent;
    owner.module.values.childBody = child;
    r.joints = r.joints.filter((j) => j.moduleId !== id);
    r.joints.push({ id, moduleId: id, parentBodyId: parent, childBodyId: child });
  });
}
export function connectInput(nodeId: string, portId: string, from: Endpoint | null) {
  useEditor.getState().edit((scene) => {
    const r = (scene.robotics ??= emptyRobotics());
    r.connections = r.connections.filter(
      (c) => !(c.to.moduleId === nodeId && c.to.portId === portId),
    );
    if (from)
      r.connections.push({ id: crypto.randomUUID(), from, to: { moduleId: nodeId, portId } });
  });
}
export function removeRelationships(scene: SceneDocument, removed: Set<string>) {
  for (const n of scene.nodes)
    if (n.module?.script) {
      const s = n.module.script;
      for (const [name, endpoint] of Object.entries(s.inputs))
        if (endpoint && removed.has(endpoint.moduleId)) s.inputs[name] = null;
      for (const name of Object.keys(s.outputs))
        s.outputs[name] = s.outputs[name].filter((e) => !removed.has(e.moduleId));
    }
  const r = scene.robotics;
  if (!r) return;
  const removedJoints = new Set(
    r.joints
      .filter((j) => [j.moduleId, j.parentBodyId, j.childBodyId].some((id) => removed.has(id)))
      .map((j) => j.id),
  );
  r.joints = r.joints.filter((j) => !removedJoints.has(j.id));
  r.connections = r.connections.filter(
    (c) => !removed.has(c.from.moduleId) && !removed.has(c.to.moduleId),
  );
  r.attachments = r.attachments.filter(
    (a) => !removed.has(a.source.moduleId) && !removed.has(a.target.moduleId),
  );
  for (const node of scene.nodes)
    if (node.module) {
      for (const [key, p] of Object.entries(definitionFor(scene, node)!.properties)) {
        const value = String(node.module.values[key] ?? '');
        if (
          (p.reference === 'body' && removed.has(value)) ||
          (p.reference === 'joint' && removedJoints.has(value))
        )
          node.module.values[key] = '';
      }
    }
}
export function localAttachmentPosition(
  node: SceneNode,
  point: AttachmentPoint,
  scene: SceneDocument,
): Vec3 {
  const definition = definitionFor(scene, node)!;
  const dims = node.module?.values.dimensions,
    defaults = definition.properties.dimensions?.default;
  return point.position.map(
    (p, i) => p * (Array.isArray(dims) && Array.isArray(defaults) ? dims[i] / defaults[i] : 1),
  ) as Vec3;
}
export function attachmentMatrix(node: SceneNode, point: AttachmentPoint, scene: SceneDocument) {
  return matrixFor(node, scene).multiply(
    new THREE.Matrix4().compose(
      new THREE.Vector3(...localAttachmentPosition(node, point, scene)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...point.rotation)),
      new THREE.Vector3(1, 1, 1),
    ),
  );
}
export function snapModules(
  sourceId: string,
  sourcePoint: string,
  targetId: string,
  targetPoint: string,
  fixed = true,
) {
  useEditor.getState().edit((scene) => {
    if (
      !canReparent(scene, sourceId, targetId) &&
      scene.nodes.find((n) => n.id === sourceId)?.parentId !== targetId
    )
      throw new Error('Attachment would create a circular hierarchy.');
    const source = scene.nodes.find((n) => n.id === sourceId)!,
      target = scene.nodes.find((n) => n.id === targetId)!;
    const a = definitionFor(scene, source)?.attachments.find((p) => p.id === sourcePoint);
    const b = definitionFor(scene, target)?.attachments.find((p) => p.id === targetPoint);
    if (!a || !b || !attachmentCompatible(a, b))
      throw new Error('Attachment types are incompatible.');
    const targetAnchor = attachmentMatrix(target, b, scene),
      position = new THREE.Vector3().setFromMatrixPosition(targetAnchor);
    const q = new THREE.Quaternion()
      .setFromRotationMatrix(targetAnchor.clone().extractRotation(targetAnchor))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI))
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...a.rotation)).invert());
    const scale = new THREE.Vector3().setFromMatrixScale(matrixFor(source, scene));
    const desired = new THREE.Matrix4().compose(new THREE.Vector3(), q, scale);
    position.sub(
      new THREE.Vector3(...localAttachmentPosition(source, a, scene)).applyMatrix4(desired),
    );
    desired.setPosition(position);
    const local = matrixFor(target, scene).invert().multiply(desired);
    source.transform = transformFromMatrix(local);
    source.parentId = targetId;
    const r = (scene.robotics ??= emptyRobotics());
    r.attachments = r.attachments.filter((x) => x.source.moduleId !== sourceId);
    r.attachments.push({
      id: crypto.randomUUID(),
      source: { moduleId: sourceId, portId: sourcePoint },
      target: { moduleId: targetId, portId: targetPoint },
    });
    if (source.module && Object.hasOwn(source.module.values, 'body'))
      source.module.values.body = targetId;
    if (
      fixed &&
      definitionFor(scene, source)?.simulation.kind === 'body' &&
      definitionFor(scene, target)?.simulation.kind === 'body'
    ) {
      if (r.joints.some((j) => j.childBodyId === sourceId))
        throw new Error(
          'This body already has a physical joint. Remove it before adding a fixed attachment.',
        );
      const joint = makeModule(definitions(scene).find((d) => d.id === 'comet.fixed')!);
      joint.name = 'Fixed mount';
      joint.parentId = targetId;
      joint.transform = clone(source.transform);
      joint.module!.values.parentBody = targetId;
      joint.module!.values.childBody = sourceId;
      scene.nodes.push(joint);
      r.joints.push({
        id: joint.id,
        moduleId: joint.id,
        parentBodyId: targetId,
        childBodyId: sourceId,
      });
    }
  });
}
export function snapNearest(id: string, threshold = 0.2) {
  const scene = useEditor.getState().scene,
    source = scene.nodes.find((n) => n.id === id);
  if (!source?.module) return;
  let best: { a: string; b: string; target: string; distance: number } | null = null;
  for (const target of scene.nodes)
    if (target.module && (source.parentId === target.id || canReparent(scene, id, target.id))) {
      for (const a of definitionFor(scene, source)!.attachments)
        for (const b of definitionFor(scene, target)!.attachments)
          if (attachmentCompatible(a, b)) {
            const distance = new THREE.Vector3()
              .setFromMatrixPosition(attachmentMatrix(source, a, scene))
              .distanceTo(
                new THREE.Vector3().setFromMatrixPosition(attachmentMatrix(target, b, scene)),
              );
            if (distance < threshold && (!best || distance < best.distance))
              best = { a: a.id, b: b.id, target: target.id, distance };
          }
    }
  if (best) snapModules(id, best.a, best.target, best.b);
  else
    useEditor.setState({
      message:
        'No compatible attachment point within 0.2 m. Position closer or choose points in the inspector.',
    });
}
export async function exportAsset(definitionOnly = false) {
  const s = useEditor.getState();
  try {
    let asset: RobotAsset;
    if (definitionOnly) {
      const node = s.scene.nodes.find((n) => n.id === s.selectedId),
        def = node && definitionFor(s.scene, node);
      if (!def) throw new Error('Select a module definition to export.');
      const scene = createRoboticsProject();
      scene.nodes = [makeModule(def)];
      scene.robotics!.definitions = [clone(def)];
      asset = exportRobotAsset(scene, scene.nodes[0].id);
      asset.kind = 'module-definition';
      asset.name = def.name;
    } else {
      if (!s.selectedId) throw new Error('Select a robot assembly or module first.');
      asset = exportRobotAsset(s.scene, s.selectedId);
      // Preserve world size when extracting a scaled/nested assembly.
      asset.scene.nodes.find((n) => n.id === s.selectedId)!.transform = transformForParent(
        s.scene.nodes.find((n) => n.id === s.selectedId)!,
        s.scene,
        null,
      );
    }
    if (await window.studio.exportAsset(asset))
      useEditor.setState({ message: 'Reusable robotics asset exported.' });
  } catch (error) {
    s.setError(error);
  }
}
export async function importAsset() {
  const s = useEditor.getState();
  if (s.status !== 'editing') return;
  try {
    const asset = await window.studio.importAsset();
    if (!asset) return;
    let roots: string[] = [];
    const before = useEditor.getState().scene;
    s.edit((scene) => {
      roots = importRobotAsset(scene, asset);
    });
    if (roots.length && useEditor.getState().scene.nodes.some((n) => n.id === roots[0]))
      s.select(roots[0]);
    if (useEditor.getState().scene !== before)
      useEditor.setState({
        message:
          asset.kind === 'module-definition'
            ? 'Module definition imported. Open Robotics modules to instantiate it.'
            : 'Reusable robot asset imported with fresh instance IDs.',
      });
  } catch (error) {
    s.setError(error);
  }
}
export async function sendCommands(commands: ControlCommand[]) {
  const s = useEditor.getState();
  if (!['paused', 'running'].includes(s.status)) return;
  try {
    const frame = await window.studio.control(commands);
    const current = useEditor.getState();
    if (
      current.frame &&
      frame.time >= current.frame.time &&
      ['paused', 'running'].includes(current.status)
    )
      useEditor.setState({ frame });
  } catch (error) {
    s.setError(error);
  }
}
