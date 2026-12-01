// Authoring helpers only. The generated, engine-neutral JSON is consumed by both languages.
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import Ajv from 'ajv';
import standaloneCode from 'ajv/dist/standalone/index.js';
const p = (label, type, value, extra = {}) => ({ label, type, default: value, ...extra });
const num = (label, value, min, max, unit = '') => p(label, 'number', value, { min, max, unit });
const ref = (label, reference) => p(label, 'reference', '', { reference });
const port = (id, direction, dataType = 'float', unit = '', shape = [], value = 0, min, max) => ({
  id,
  name: id,
  direction,
  dataType,
  shape,
  unit,
  default: value,
  updateHz: 100,
  ...(min === undefined ? {} : { min, max }),
});
const mount = (id, position = [0, 0, 0], rotation = [0, 0, 0], type = 'mount') => ({
  id,
  position,
  rotation,
  type,
  accepts: [type],
});
function def(
  id,
  name,
  category,
  primitive,
  kind,
  implementation,
  properties = {},
  ports = [],
  limitations = [],
) {
  const descriptions = {
    rigid: 'Rigid primitive with configurable dimensions, mass, friction and collision shape.',
    wheel:
      'Cylinder wheel collider. Connect it to a chassis through a rotational joint and velocity motor.',
    fixed: 'Rigid physical connection between two bodies; introduces no degree of freedom.',
    revolute: 'Limited hinge about a child-local axis, with damping and angular limits.',
    prismatic: 'Limited linear slide about a child-local axis, with damping and travel limits.',
    continuous: 'Unlimited rotational hinge about a child-local axis.',
    motor: 'Simulated velocity-controlled rotational actuator with bounded command and torque.',
    servo: 'Simulated position servo for a hinge or slide joint, with gain and force limits.',
    distance: 'Body-mounted single-ray rangefinder. Optics point along local +X.',
    'joint-position': 'Reads a physical joint position in radians or metres.',
    'joint-velocity': 'Reads a physical joint velocity in radians/s or metres/s.',
    imu: 'Ideal site-mounted accelerometer, gyroscope and XYZW orientation sensor.',
    controller: 'Sampled affine controller: output = input × gain + offset; booleans pass through.',
    expression: 'Sampled scalar expression controller with a bounded arithmetic interpreter.',
  };
  return {
    id: `comet.${id}`,
    name,
    category,
    description: descriptions[implementation],
    version: '1.0.0',
    visual: {
      primitive,
      color: {
        structural: '#6f9bc5',
        joint: '#d7b36b',
        actuator: '#db8a56',
        sensor: '#69c8b1',
        computing: '#a991d5',
      }[category],
    },
    physical: {
      mass: kind === 'body' ? 1 : 0,
      friction: kind === 'body' ? 0.9 : 0,
      collision: kind === 'body' ? 'auto' : 'none',
    },
    properties,
    attachments: [mount('mount')],
    ports,
    simulation: {
      kind,
      implementation,
      limitations:
        kind === 'body'
          ? limitations
          : [
              ...limitations,
              'Massless simulation component; enclosure mass belongs to its structural body.',
            ],
    },
    capabilities: [...new Set([kind, implementation])],
  };
}
function body(id, name, primitive, dimensions, mass) {
  const d = def(
    id,
    name,
    id === 'wheel' ? 'actuator' : 'structural',
    primitive,
    'body',
    id === 'wheel' ? 'wheel' : 'rigid',
    {
      dimensions: p('Dimensions', 'vector', dimensions, { min: 0.005, max: 100, unit: 'm' }),
      mass: num('Mass', mass, 0.001, 10000, 'kg'),
      friction: num('Friction', 0.9, 0, 10),
      collision: p('Collision geometry', 'enum', 'auto', {
        options: ['auto', 'none', 'box', 'sphere', 'cylinder'],
      }),
      motion: p('Motion', 'enum', 'dynamic', { options: ['static', 'dynamic'] }),
    },
    [],
    id === 'wheel' ? ['Wheel collider; add a rotational joint and motor to drive it.'] : [],
  );
  d.physical.mass = mass;
  return d;
}
const bodies = [
  body('cube', 'Cube', 'box', [1, 1, 1], 1),
  body('cylinder', 'Cylinder', 'cylinder', [0.4, 0.4, 0.6], 1),
  body('sphere', 'Sphere', 'sphere', [0.4, 0.4, 0.4], 1),
  body('chassis', 'Chassis', 'box', [1.2, 0.75, 0.18], 4),
  body('beam', 'Structural beam', 'box', [1, 0.12, 0.12], 0.5),
  body('wheel', 'Wheel assembly', 'cylinder', [0.38, 0.38, 0.12], 0.4),
];
bodies
  .find((d) => d.id === 'comet.chassis')
  .attachments.push(
    mount('front-left', [0.42, 0.47, -0.12], [Math.PI / 2, 0, 0], 'axle'),
    mount('front-right', [0.42, -0.47, -0.12], [Math.PI / 2, 0, 0], 'axle'),
    mount('rear-left', [-0.42, 0.47, -0.12], [Math.PI / 2, 0, 0], 'axle'),
    mount('rear-right', [-0.42, -0.47, -0.12], [Math.PI / 2, 0, 0], 'axle'),
    mount('sensor', [0.58, 0, 0.12]),
  );
bodies.find((d) => d.id === 'comet.wheel').attachments = [
  mount('axle', [0, 0, 0], [0, 0, 0], 'axle'),
];
const joints = ['fixed', 'revolute', 'prismatic', 'continuous'].map((kind) =>
  def(
    kind,
    `${kind[0].toUpperCase() + kind.slice(1)} joint`,
    'joint',
    'sphere',
    'joint',
    kind,
    {
      parentBody: ref('Parent body', 'body'),
      childBody: ref('Child body', 'body'),
      axis: p('Joint axis (child local)', 'vector', [0, 0, 1], { min: -1, max: 1 }),
      lower: num(
        'Lower limit',
        kind === 'prismatic' ? -0.25 : -1.57,
        -100,
        100,
        kind === 'prismatic' ? 'm' : 'rad',
      ),
      upper: num(
        'Upper limit',
        kind === 'prismatic' ? 0.25 : 1.57,
        -100,
        100,
        kind === 'prismatic' ? 'm' : 'rad',
      ),
      damping: num('Damping', 0.05, 0, 100),
    },
    [],
    ['Joint origin is the child body origin. Fixed joints merge motion, not editor hierarchy.'],
  ),
);
const actuators = ['motor', 'servo'].map((kind) =>
  def(
    kind,
    kind === 'motor' ? 'Rotational motor' : 'Position-controlled servo',
    'actuator',
    'box',
    'actuator',
    kind,
    {
      joint: ref('Associated joint', 'joint'),
      gain: num('Gain', kind === 'motor' ? 0.8 : 30, 0.001, 1000),
      force: num('Force / torque limit', 8, 0.001, 1000, 'N / Nm'),
      limit: num('Command limit', kind === 'motor' ? 20 : 3.14, 0.001, 100, 'rad/s or rad'),
    },
    [
      port('command', 'input', 'float', kind === 'motor' ? 'rad/s' : 'rad', [], 0, -100, 100),
      port('actual', 'output', 'float', kind === 'motor' ? 'rad/s' : 'rad'),
    ],
  ),
);
const sensors = [
  def(
    'distance',
    'Distance sensor',
    'sensor',
    'box',
    'sensor',
    'distance',
    {
      body: ref('Mounted body', 'body'),
      range: num('Detection range', 10, 0.01, 1000, 'm'),
      samplingHz: num('Sampling frequency', 30, 1, 1000, 'Hz'),
    },
    [port('distance', 'output', 'float', 'm')],
    ['Single ray along local +X; no camera or point cloud.'],
  ),
  ...['position', 'velocity'].map((kind) =>
    def(
      `joint-${kind}`,
      `Joint ${kind} sensor`,
      'sensor',
      'sphere',
      'sensor',
      `joint-${kind}`,
      {
        joint: ref('Associated joint', 'joint'),
        samplingHz: num('Sampling frequency', 100, 1, 1000, 'Hz'),
      },
      [port(kind, 'output', 'float', kind === 'position' ? 'rad or m' : 'rad/s or m/s')],
    ),
  ),
  def(
    'imu',
    'IMU',
    'sensor',
    'box',
    'sensor',
    'imu',
    {
      body: ref('Mounted body', 'body'),
      samplingHz: num('Sampling frequency', 100, 1, 1000, 'Hz'),
    },
    [
      port('acceleration', 'output', 'vector', 'm/s²', [3], [0, 0, 0]),
      port('gyro', 'output', 'vector', 'rad/s', [3], [0, 0, 0]),
      port('orientation', 'output', 'array', 'xyzw', [4], [0, 0, 0, 1]),
    ],
    ['Ideal site-mounted accelerometer, gyro and quaternion; no noise or bias model.'],
  ),
];
const computing = ['controller', 'expression'].map((kind) =>
  def(
    kind,
    kind === 'controller' ? 'Generic computing controller' : 'Script-based controller',
    'computing',
    'box',
    'controller',
    kind,
    {
      body: ref('Mounted body (optional)', 'body'),
      enabled: p('Enabled', 'boolean', true),
      label: p('Label', 'text', 'Controller'),
      channel: p('Drive channel', 'enum', 'general', { options: ['general', 'left', 'right'] }),
      gain: num('Gain', 1, -100, 100),
      offset: num('Offset', 0, -100, 100),
      ...(kind === 'expression'
        ? {
            expression: p('Expression', 'text', 'input * gain + offset', {
              description:
                'Allowed: input, gain, offset, time, pi; arithmetic, sin/cos/abs/min/max/clamp. No Python execution.',
            }),
          }
        : {}),
    },
    [port('input', 'input', 'float', '', [], 0, -100, 100), port('output', 'output')],
    kind === 'expression'
      ? ['Restricted scalar expression language, not arbitrary Python or JavaScript.']
      : [],
  ),
);
computing[1].scripting = {
  language: 'comet-expression-v1',
  interface: 'output = expression(input, gain, offset, time)',
};
const catalog = [...bodies, ...joints, ...actuators, ...sensors, ...computing];
mkdirSync('backend/data', { recursive: true });
writeFileSync('shared/catalog.json', JSON.stringify(catalog, null, 2) + '\n');
writeFileSync('backend/data/catalog.json', JSON.stringify(catalog, null, 2) + '\n');
writeFileSync('backend/data/robotics.schema.json', readFileSync('shared/robotics.schema.json'));
// Precompile: Electron's strict CSP must never need eval/new Function in the renderer.
const schema = JSON.parse(readFileSync('shared/robotics.schema.json', 'utf8'));
const ajv = new Ajv({
  allErrors: true,
  strict: false,
  unicode: false,
  code: { source: true, esm: true },
});
ajv.addSchema(schema, 'robotics');
ajv.addSchema({ definitions: schema.definitions, $ref: '#/definitions/module' }, 'module');
const code = standaloneCode(ajv, {
  validateRoboticsSchema: 'robotics',
  validateModuleSchema: 'module',
});
if (code.includes('require('))
  throw new Error('Standalone validators unexpectedly require runtime helpers.');
writeFileSync(
  'shared/validators.ts',
  '// @ts-nocheck\n// Generated JSON Schema validators. Run npm run catalog:generate; do not edit.\n' +
    code,
);
console.log(`Generated ${catalog.length} shared module definitions.`);
