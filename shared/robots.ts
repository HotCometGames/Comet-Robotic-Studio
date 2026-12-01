import {
  clone,
  createScene,
  identity,
  makeNode,
  type SceneDocument,
  type SceneNode,
} from './scene';
import { BUILTINS, emptyRobotics, type ModuleDefinition, type Value } from './robotics';

export function makeModule(
  definition: ModuleDefinition,
  id: string = crypto.randomUUID(),
): SceneNode {
  const node = makeNode(definition.visual.primitive, id);
  node.name = definition.name;
  node.transform = { ...identity(), position: [0, 0, 0.5] };
  node.color = definition.visual.color;
  node.physics = {
    mass: Math.max(0.001, definition.physical.mass),
    friction: definition.physical.friction,
    motion: 'dynamic',
  };
  node.module = {
    definitionId: definition.id,
    definitionVersion: definition.version,
    values: Object.fromEntries(
      Object.entries(definition.properties).map(([id, p]) => [id, clone(p.default)]),
    ),
  };
  if (node.module.values.mass) node.physics.mass = Number(node.module.values.mass);
  return node;
}
export function createRoboticsProject(name = 'Robotics project'): SceneDocument {
  const scene = createScene(name);
  scene.nodes = scene.nodes.filter((n) => n.id === 'ground');
  scene.robotics = emptyRobotics();
  return scene;
}
/** Ordinary module instances and relationships: no special rover physics code. */
export function createRoverProject(): SceneDocument {
  const scene = createRoboticsProject('Modular rover laboratory');
  const root = makeNode('group', 'rover');
  root.name = 'Rover';
  scene.nodes.push(root);
  function add(
    kind: string,
    id: string,
    position: [number, number, number],
    values: Record<string, Value> = {},
    parentId: string | null = root.id,
  ) {
    const n = makeModule(
      BUILTINS.find((d) => d.id === `comet.${kind}`)!,
      id,
    );
    n.parentId = parentId;
    n.transform.position = position;
    Object.assign(n.module!.values, values);
    scene.nodes.push(n);
    return n;
  }
  add('chassis', 'chassis', [0, 0, 0.36]);
  const left = add('controller', 'left-controller', [0, 0.18, 0.5], {
    body: 'chassis',
    label: 'Left drive',
    channel: 'left',
  });
  const right = add('expression', 'right-controller', [0, -0.18, 0.5], {
    body: 'chassis',
    label: 'Right drive',
    channel: 'right',
    expression: 'input * gain + offset',
  });
  for (const [index, x, y] of [
    [0, 0.42, 0.47],
    [1, 0.42, -0.47],
    [2, -0.42, 0.47],
    [3, -0.42, -0.47],
  ]) {
    const wheel = add('wheel', `wheel-${index}`, [x, y, 0.24]);
    wheel.transform.rotation = [-Math.PI / 2, 0, 0];
    const joint = add('continuous', `axle-${index}`, [x, y, 0.24], {
      parentBody: 'chassis',
      childBody: wheel.id,
      damping: 0.02,
    });
    scene.robotics!.joints.push({
      id: joint.id,
      moduleId: joint.id,
      parentBodyId: 'chassis',
      childBodyId: wheel.id,
    });
    const motor = add('motor', `motor-${index}`, [x, y, 0.32], {
      joint: joint.id,
      gain: 1.2,
      force: 5,
      limit: 18,
    });
    scene.robotics!.connections.push({
      id: `drive-${index}`,
      from: { moduleId: y > 0 ? left.id : right.id, portId: 'output' },
      to: { moduleId: motor.id, portId: 'command' },
    });
  }
  add('distance', 'range', [0.63, 0, 0.49], { body: 'chassis', range: 12, samplingHz: 30 });
  add('imu', 'imu', [0, 0, 0.48], { body: 'chassis' });
  add('joint-position', 'encoder', [0.42, 0.47, 0.28], { joint: 'axle-0' });
  add('joint-velocity', 'tachometer', [-0.42, 0.47, 0.28], { joint: 'axle-2' });
  for (const [i, x, y] of [
    [0, 4, 0],
    [1, 2, 2],
    [2, -2, -2],
  ]) {
    add(
      'cube',
      `obstacle-${i}`,
      [x, y, 0.5],
      { motion: 'static', dimensions: [0.6, 1.5, 1], mass: 10 },
      null,
    );
  }
  return scene;
}
