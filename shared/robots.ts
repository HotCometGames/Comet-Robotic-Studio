import {
  clone,
  createScene,
  identity,
  makeNode,
  type SceneDocument,
  type SceneNode,
} from './scene';
import { BUILTINS, emptyRobotics, type ModuleDefinition, type Value } from './robotics';
import { wheelDriveScript, createControllerScript } from './controllerScripts';
import { normalizeScriptAssets } from './scriptAssets';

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
  if (definition.simulation.kind === 'controller') node.module.script = createControllerScript();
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
  function group(id: string, name: string) {
    const n = makeNode('group', id);
    n.name = name;
    n.parentId = root.id;
    scene.nodes.push(n);
    return n.id;
  }
  const controls = group('rover-controls', 'Control — keyboard drive scripts');
  const sensors = group('rover-sensors', 'Sensors — distance, IMU and encoders');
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
  add('chassis', 'chassis', [0, 0, 0.36]).name = 'Rover chassis';
  const left = add('controller', 'left-controller', [0, 0.18, 0.5], {
    body: 'chassis',
    label: 'Left drive',
  });
  const right = add('expression', 'right-controller', [0, -0.18, 0.5], {
    body: 'chassis',
    label: 'Right drive',
  });
  left.name = 'Left wheel drive controller';
  left.parentId = controls;
  right.name = 'Right wheel drive controller';
  right.parentId = controls;
  left.module!.script = wheelDriveScript('left');
  right.module!.script = wheelDriveScript('right');
  for (const [index, x, y] of [
    [0, 0.42, 0.47],
    [1, 0.42, -0.47],
    [2, -0.42, 0.47],
    [3, -0.42, -0.47],
  ]) {
    const corner = ['Front left', 'Front right', 'Rear left', 'Rear right'][index];
    const assembly = group(`wheel-assembly-${index}`, `${corner} wheel assembly`);
    const wheel = add('wheel', `wheel-${index}`, [x, y, 0.24]);
    wheel.name = `${corner} wheel`;
    wheel.parentId = assembly;
    wheel.transform.rotation = [-Math.PI / 2, 0, 0];
    const joint = add('continuous', `axle-${index}`, [x, y, 0.24], {
      parentBody: 'chassis',
      childBody: wheel.id,
      damping: 0.02,
    });
    joint.name = `${corner} axle joint`;
    joint.parentId = assembly;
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
    motor.name = `${corner} drive motor`;
    motor.parentId = assembly;
    const outputName = `${index < 2 ? 'front' : 'rear'}${y > 0 ? 'Left' : 'Right'}Motor`;
    (y > 0 ? left : right).module!.script!.outputs[outputName].push({
      moduleId: motor.id,
      portId: 'command',
    });
  }
  add('distance', 'range', [0.63, 0, 0.49], { body: 'chassis', range: 12, samplingHz: 30 });
  add('imu', 'imu', [0, 0, 0.48], { body: 'chassis' });
  add('joint-position', 'encoder', [0.42, 0.47, 0.28], { joint: 'axle-0' });
  add('joint-velocity', 'tachometer', [-0.42, 0.47, 0.28], { joint: 'axle-2' });
  for (const [id, name] of [
    ['range', 'Front obstacle distance sensor'],
    ['imu', 'Chassis IMU'],
    ['encoder', 'Front left axle position sensor'],
    ['tachometer', 'Rear left axle speed sensor'],
  ]) {
    const n = scene.nodes.find((n) => n.id === id)!;
    n.name = name;
    n.parentId = sensors;
  }
  for (const [i, x, y] of [
    [0, 4, 0],
    [1, 2, 2],
    [2, -2, -2],
  ]) {
    const obstacle = add(
      'cube',
      `obstacle-${i}`,
      [x, y, 0.5],
      { motion: 'static', dimensions: [0.6, 1.5, 1], mass: 10 },
      null,
    );
    obstacle.name = `Course obstacle ${i + 1}`;
  }
  normalizeScriptAssets(scene);
  return scene;
}
