/** Guided recipe built entirely from the public module library; no special car physics. */
import { createRoboticsProject, makeModule } from './robots';
import { BUILTINS } from './robotics';
import { makeNode, type SceneDocument, type SceneNode, type Vec3 } from './scene';

export interface CarLessonIds {
  root: string;
  chassis: string;
  wheels: string[];
  axles: string[];
  motors: string[];
  left: string;
  right: string;
  wheelGroups: string[];
  controls: string;
}
export function createCarWorkshop(prefix: string = crypto.randomUUID()): {
  scene: SceneDocument;
  ids: CarLessonIds;
} {
  const ids: CarLessonIds = {
    root: `${prefix}:car`,
    chassis: `${prefix}:chassis`,
    wheels: Array.from({ length: 4 }, (_, i) => `${prefix}:wheel-${i}`),
    axles: Array.from({ length: 4 }, (_, i) => `${prefix}:axle-${i}`),
    motors: Array.from({ length: 4 }, (_, i) => `${prefix}:motor-${i}`),
    left: `${prefix}:left`,
    right: `${prefix}:right`,
    wheelGroups: Array.from({ length: 4 }, (_, i) => `${prefix}:wheel-assembly-${i}`),
    controls: `${prefix}:controls`,
  };
  const scene = createRoboticsProject('My first car bot');
  const root = makeNode('group', ids.root);
  root.name = 'My car bot';
  scene.nodes.push(root);
  return { scene, ids };
}
const locations: Vec3[] = [
  [0.42, 0.47, 0.24],
  [0.42, -0.47, 0.24],
  [-0.42, 0.47, 0.24],
  [-0.42, -0.47, 0.24],
];
const corners = ['Front left', 'Front right', 'Rear left', 'Rear right'];
function ensure(
  scene: SceneDocument,
  ids: CarLessonIds,
  id: string,
  kind: string,
  name: string,
  position: Vec3,
): SceneNode {
  const existing = scene.nodes.find((n) => n.id === id);
  if (existing) {
    if (existing.module?.definitionId !== `comet.${kind}`)
      throw new Error('A lesson object was replaced. Restart the lesson to use a fresh workspace.');
    return existing;
  }
  const node = makeModule(
    BUILTINS.find((d) => d.id === `comet.${kind}`)!,
    id,
  );
  node.parentId = ids.root;
  node.name = name;
  node.transform.position = [...position];
  scene.nodes.push(node);
  return node;
}
/** Each stage is one editor transaction. Repeating a stage never creates duplicates. */
export function applyCarBuildStep(scene: SceneDocument, ids: CarLessonIds, step: number): string {
  if (!scene.robotics || !scene.nodes.some((n) => n.id === ids.root))
    throw new Error('The car workshop is no longer open.');
  if (step > 1 && !carBuildStepComplete(scene, ids, step - 1))
    throw new Error('Finish the previous building step first.');
  if (step === 1) {
    const fresh = !scene.nodes.some((n) => n.id === ids.chassis);
    const chassis = ensure(scene, ids, ids.chassis, 'chassis', 'Car chassis', [0, 0, 0.36]);
    if (fresh) {
      chassis.module!.values.mass = 3;
      chassis.physics.mass = 3;
    }
    return ids.chassis;
  }
  if (step === 2) {
    ids.wheels.forEach((id, i) => {
      if (!scene.nodes.some((n) => n.id === ids.wheelGroups[i])) {
        const group = makeNode('group', ids.wheelGroups[i]);
        group.name = `${corners[i]} wheel assembly`;
        group.parentId = ids.root;
        scene.nodes.push(group);
      }
      const fresh = !scene.nodes.some((n) => n.id === id);
      const wheel = ensure(scene, ids, id, 'wheel', `${corners[i]} wheel`, locations[i]);
      wheel.parentId = ids.wheelGroups[i];
      if (fresh) wheel.transform.rotation = [-Math.PI / 2, 0, 0];
    });
    return ids.wheels[0];
  }
  if (step === 3) {
    ids.axles.forEach((id, i) => {
      const joint = ensure(scene, ids, id, 'continuous', `${corners[i]} axle`, locations[i]);
      joint.parentId = ids.wheelGroups[i];
      Object.assign(joint.module!.values, {
        parentBody: ids.chassis,
        childBody: ids.wheels[i],
        axis: [0, 0, 1],
        damping: 0.02,
      });
      const existing = scene.robotics!.joints.find((j) => j.moduleId === id);
      if (existing)
        Object.assign(existing, { parentBodyId: ids.chassis, childBodyId: ids.wheels[i] });
      else
        scene.robotics!.joints.push({
          id,
          moduleId: id,
          parentBodyId: ids.chassis,
          childBodyId: ids.wheels[i],
        });
    });
    return ids.axles[0];
  }
  if (step === 4) {
    ids.motors.forEach((id, i) => {
      const motor = ensure(scene, ids, id, 'motor', `${corners[i]} motor`, [
        locations[i][0],
        locations[i][1],
        0.32,
      ]);
      motor.parentId = ids.wheelGroups[i];
      Object.assign(motor.module!.values, { joint: ids.axles[i], gain: 1.2, force: 5, limit: 12 });
    });
    return ids.motors[0];
  }
  if (step === 5) {
    if (!scene.nodes.some((n) => n.id === ids.controls)) {
      const group = makeNode('group', ids.controls);
      group.name = 'Control — keyboard drive scripts';
      group.parentId = ids.root;
      scene.nodes.push(group);
    }
    for (const [id, channel, y] of [
      [ids.left, 'left', 0.16],
      [ids.right, 'right', -0.16],
    ] as const) {
      const fresh = !scene.nodes.some((n) => n.id === id);
      const controller = ensure(
        scene,
        ids,
        id,
        'controller',
        `${channel === 'left' ? 'Left' : 'Right'} drive controller`,
        [0, y, 0.5],
      );
      Object.assign(controller.module!.values, {
        body: ids.chassis,
        label: `${channel} drive`,
      });
      controller.parentId = ids.controls;
      if (fresh || !controller.module!.script)
        controller.module!.script = wheelDriveScript(channel);
    }
    ids.motors.forEach((motorId, i) => {
      const script = scene.nodes.find((n) => n.id === (i % 2 === 0 ? ids.left : ids.right))!.module!
        .script!;
      const reference = `${i < 2 ? 'front' : 'rear'}${i % 2 === 0 ? 'Left' : 'Right'}Motor`;
      script.outputs[reference] = [{ moduleId: motorId, portId: 'command' }];
    });
    normalizeScriptAssets(scene);
    return ids.motors[0];
  }
  throw new Error('Unknown car building step.');
}
export function carBuildStepComplete(
  scene: SceneDocument,
  ids: CarLessonIds,
  step: number,
): boolean {
  const matches = (id: string, definition: string) =>
    scene.nodes.find((n) => n.id === id && n.module?.definitionId === `comet.${definition}`);
  if (step === 0)
    return (
      scene.nodes.some((n) => n.id === ids.root) && scene.nodes.some((n) => n.kind === 'plane')
    );
  if (step === 1) return !!matches(ids.chassis, 'chassis');
  if (step === 2) return ids.wheels.every((id) => !!matches(id, 'wheel'));
  if (step === 3)
    return ids.axles.every(
      (id, i) =>
        !!matches(id, 'continuous') &&
        !!scene.robotics?.joints.some(
          (j) =>
            j.moduleId === id && j.parentBodyId === ids.chassis && j.childBodyId === ids.wheels[i],
        ),
    );
  if (step === 4)
    return ids.motors.every((id, i) => matches(id, 'motor')?.module!.values.joint === ids.axles[i]);
  if (step === 5)
    return (
      !!matches(ids.left, 'controller') &&
      !!matches(ids.right, 'controller') &&
      ids.motors.every((id, i) =>
        logicalConnections(scene).some(
          (c) =>
            c.from.moduleId === (i % 2 === 0 ? ids.left : ids.right) &&
            c.from.portId === `${i < 2 ? 'front' : 'rear'}${i % 2 === 0 ? 'Left' : 'Right'}Motor` &&
            c.to.moduleId === id &&
            c.to.portId === 'command',
        ),
      )
    );
  return false;
}
import { wheelDriveScript, logicalConnections } from './controllerScripts';
import { normalizeScriptAssets } from './scriptAssets';
