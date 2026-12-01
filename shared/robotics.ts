import { validateRoboticsSchema, validateModuleSchema } from './validators';
import catalog from './catalog.json';
import type { SceneDocument, SceneNode, Vec3 } from './scene';
import {
  compileControllerScript,
  scriptPorts,
  logicalConnections,
  validProperty,
  type ControllerScript,
} from './controllerScripts';

export type Value = string | number | boolean | number[];
export type Property = {
  label: string;
  type: 'number' | 'integer' | 'text' | 'boolean' | 'enum' | 'vector' | 'array' | 'reference';
  default: Value;
  min?: number;
  max?: number;
  unit?: string;
  options?: string[];
  reference?: 'body' | 'joint' | 'asset';
  description?: string;
};
export interface Port {
  id: string;
  name: string;
  direction: 'input' | 'output';
  dataType: 'boolean' | 'integer' | 'float' | 'vector' | 'array';
  shape: number[];
  unit: string;
  default: Value;
  min?: number;
  max?: number;
  updateHz: number;
}
export interface AttachmentPoint {
  id: string;
  position: Vec3;
  rotation: Vec3;
  type: string;
  accepts?: string[];
}
export interface ModuleDefinition {
  id: string;
  name: string;
  description: string;
  category: 'structural' | 'joint' | 'actuator' | 'sensor' | 'computing';
  version: string;
  visual: { primitive: 'box' | 'sphere' | 'cylinder' | 'group'; color: string; meshAsset?: string };
  physical: {
    mass: number;
    friction: number;
    collision: 'auto' | 'none' | 'box' | 'sphere' | 'cylinder';
  };
  properties: Record<string, Property>;
  attachments: AttachmentPoint[];
  ports: Port[];
  simulation: {
    kind: 'body' | 'joint' | 'actuator' | 'sensor' | 'controller';
    implementation: string;
    limitations: string[];
  };
  scripting?: { language: 'comet-expression-v1' | 'comet-js-v1'; interface: string };
  capabilities: string[];
}
export interface ModuleInstance {
  definitionId: string;
  definitionVersion: string;
  values: Record<string, Value>;
  script?: ControllerScript;
}
export interface Endpoint {
  moduleId: string;
  portId: string;
}
export interface PhysicalJoint {
  id: string;
  moduleId: string;
  parentBodyId: string;
  childBodyId: string;
}
export interface Connection {
  id: string;
  from: Endpoint;
  to: Endpoint;
}
export interface AttachmentBinding {
  id: string;
  source: Endpoint;
  target: Endpoint;
}
export interface RoboticsDocument {
  version: 1;
  definitions: ModuleDefinition[];
  joints: PhysicalJoint[];
  connections: Connection[];
  attachments: AttachmentBinding[];
}
export interface ControlCommand {
  moduleId: string;
  portId: string;
  value: Value;
}
export const BUILTINS = catalog as unknown as ModuleDefinition[];
export const emptyRobotics = (): RoboticsDocument => ({
  version: 1,
  definitions: [],
  joints: [],
  connections: [],
  attachments: [],
});
type SchemaValidator = ((input: unknown) => boolean) & {
  errors?: { instancePath?: string; message?: string }[] | null;
};
const validateDocument = validateRoboticsSchema as SchemaValidator;
const validateDefinition = validateModuleSchema as SchemaValidator;
const schemaErrors = (errors: { instancePath?: string; message?: string }[] | null | undefined) =>
  (errors ?? [])
    .slice(0, 4)
    .map((e) => `${e.instancePath}: ${e.message}`)
    .join('; ');
export function propertyValid(p: Property, value: unknown): boolean {
  const numeric = (v: unknown) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    (p.min === undefined || v >= p.min) &&
    (p.max === undefined || v <= p.max);
  switch (p.type) {
    case 'number':
      return numeric(value);
    case 'integer':
      return numeric(value) && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
    case 'reference':
      return typeof value === 'string' && value.length <= (p.type === 'text' ? 4000 : 200);
    case 'enum':
      return typeof value === 'string' && !!p.options?.includes(value);
    case 'vector':
    case 'array':
      return (
        Array.isArray(value) &&
        (p.type !== 'vector' || value.length === 3) &&
        value.length <= 4096 &&
        value.every(numeric)
      );
  }
}
export function portValueValid(port: Port, value: unknown): boolean {
  const numeric = (x: unknown) =>
    typeof x === 'number' &&
    Number.isFinite(x) &&
    (port.min === undefined || x >= port.min) &&
    (port.max === undefined || x <= port.max);
  if (port.dataType === 'boolean') return typeof value === 'boolean';
  if (port.dataType === 'integer') return numeric(value) && Number.isInteger(value);
  if (port.dataType === 'float') return numeric(value);
  return (
    Array.isArray(value) &&
    value.length === port.shape.reduce((a, b) => a * b, 1) &&
    value.every(numeric)
  );
}
export function compatiblePorts(output: Port, input: Port) {
  return (
    output.direction === 'output' &&
    input.direction === 'input' &&
    output.dataType === input.dataType &&
    JSON.stringify(output.shape) === JSON.stringify(input.shape) &&
    (!output.unit || !input.unit || output.unit === input.unit)
  );
}
export function validateModuleDefinition(input: unknown): ModuleDefinition {
  if (!validateDefinition(input))
    throw new Error(`Invalid module definition: ${schemaErrors(validateDefinition.errors)}`);
  const d = input as ModuleDefinition;
  for (const [id, p] of Object.entries(d.properties)) {
    if (
      !id ||
      ['__proto__', 'constructor', 'prototype'].includes(id) ||
      !propertyValid(p, p.default)
    )
      throw new Error(`Invalid default property ${id}.`);
    if (p.type === 'reference' && !p.reference)
      throw new Error(`Missing reference target for ${id}.`);
  }
  for (const list of [d.ports, d.attachments])
    if (new Set(list.map((p) => p.id)).size !== list.length)
      throw new Error('Duplicate port or attachment identifier.');
  for (const p of d.ports)
    if (
      !portValueValid(p, p.default) ||
      (p.dataType === 'vector' || p.dataType === 'array' ? !p.shape.length : p.shape.length !== 0)
    )
      throw new Error(`Invalid port ${p.id}.`);
  const supported: Record<string, string[]> = {
    body: ['rigid', 'wheel'],
    joint: ['fixed', 'revolute', 'prismatic', 'continuous'],
    actuator: ['motor', 'servo'],
    sensor: ['distance', 'joint-position', 'joint-velocity', 'imu'],
    controller: ['controller', 'expression', 'script'],
  };
  if (!supported[d.simulation.kind].includes(d.simulation.implementation))
    throw new Error('Unsupported simulation implementation for this module kind.');
  const contract = BUILTINS.find(
    (b) =>
      b.simulation.kind === d.simulation.kind &&
      b.simulation.implementation === d.simulation.implementation,
  );
  if (contract) {
    for (const [key, p] of Object.entries(contract.properties))
      if (
        !d.properties[key] ||
        (d.properties[key].type !== p.type &&
          !(p.type === 'number' && d.properties[key].type === 'integer'))
      )
        throw new Error(
          `Implementation ${d.simulation.implementation} requires property ${key} (${p.type}).`,
        );
    if (d.ports.length !== contract.ports.length)
      throw new Error('Implementation port contract does not match.');
    for (const required of contract.ports) {
      const port = d.ports.find((p) => p.id === required.id && p.direction === required.direction);
      if (!port) throw new Error(`Missing implementation port ${required.id}.`);
      if (
        d.simulation.implementation !== 'controller' &&
        (port.dataType !== required.dataType ||
          JSON.stringify(port.shape) !== JSON.stringify(required.shape) ||
          port.unit !== required.unit)
      )
        throw new Error('Implementation port type, shape or SI unit does not match.');
    }
    if (
      d.simulation.implementation === 'controller' &&
      !compatiblePorts(
        { ...d.ports[0], direction: 'output', unit: '' },
        { ...d.ports[1], direction: 'input', unit: '' },
      )
    )
      throw new Error('Generic controller input/output types and shapes must match.');
  }
  if (d.visual.meshAsset)
    throw new Error(
      'Mesh assets are reserved in the schema; this release supports primitive visuals only.',
    );
  return JSON.parse(JSON.stringify(d));
}
export function definitions(scene: SceneDocument) {
  return [
    ...BUILTINS.filter((b) => !scene.robotics?.definitions.some((d) => d.id === b.id)),
    ...(scene.robotics?.definitions ?? []),
  ];
}
export function definitionFor(scene: SceneDocument, node: SceneNode): ModuleDefinition | undefined {
  return node.module
    ? definitions(scene).find((d) => d.id === node.module!.definitionId)
    : undefined;
}
export function isBody(scene: SceneDocument, node: SceneNode) {
  return node.module
    ? definitionFor(scene, node)?.simulation.kind === 'body'
    : node.kind !== 'group';
}
export function portsFor(scene: SceneDocument, node: SceneNode): Port[] {
  return scriptPorts(node) ?? definitionFor(scene, node)?.ports ?? [];
}
export function attachmentCompatible(a: AttachmentPoint, b: AttachmentPoint) {
  return (a.accepts ?? [a.type]).includes(b.type) && (b.accepts ?? [b.type]).includes(a.type);
}
export function validateRobotics(scene: SceneDocument, compiling = false) {
  const r = scene.robotics;
  if (!r) {
    if (scene.nodes.some((n) => n.module))
      throw new Error('Module instances require a robotics document.');
    return;
  }
  if (!validateDocument(r))
    throw new Error(`Invalid robotics document: ${schemaErrors(validateDocument.errors)}`);
  if (new Set(r.definitions.map((d) => d.id)).size !== r.definitions.length)
    throw new Error('Duplicate module definition ID.');
  for (const d of r.definitions) validateModuleDefinition(d);
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  for (const n of scene.nodes)
    if (n.module) {
      const d = definitionFor(scene, n);
      if (!d || n.module.definitionVersion !== d.version)
        throw new Error(`${n.name}: missing module definition/version.`);
      if (n.kind !== d.visual.primitive)
        throw new Error(`${n.name}: visual kind does not match definition.`);
      const values = n.module.values;
      if (!values || typeof values !== 'object' || Array.isArray(values))
        throw new Error('Invalid module configuration.');
      for (const [key, p] of Object.entries(d.properties))
        if (!propertyValid(p, values[key])) throw new Error(`${n.name}: invalid ${p.label}.`);
      for (const key of Object.keys(values))
        if (!Object.hasOwn(d.properties, key))
          throw new Error(`${n.name}: unknown property ${key}.`);
      if (n.module.script) {
        const script = n.module.script;
        if (d.simulation.kind !== 'controller' || script.language !== 'comet-js-v1')
          throw new Error('Only computing modules can have controller scripts.');
        const p = compileControllerScript(script.source);
        if (
          [script.values, script.inputs, script.outputs].some(
            (v) => !v || typeof v !== 'object' || Array.isArray(v),
          )
        )
          throw new Error('Invalid controller script configuration.');
        if (
          Object.keys(script.values).some((k) => !p.variables.some((v) => v.name === k)) ||
          p.variables.some((v) => !validProperty(v.property, script.values[v.name]))
        )
          throw new Error(`${n.name}: invalid script variable.`);
        if (
          Object.keys(script.inputs).some((k) => !p.inputs.some((v) => v.id === k)) ||
          Object.keys(script.outputs).some((k) => !p.outputs.some((v) => v.id === k))
        )
          throw new Error('Unknown script reference.');
        for (const port of p.inputs)
          if (!(port.id in script.inputs)) throw new Error('Missing script input reference.');
        for (const port of p.outputs)
          if (!Array.isArray(script.outputs[port.id]) || script.outputs[port.id].length > 2000)
            throw new Error('Invalid script output references.');
        const endpointValid = (e: unknown) =>
          !!e &&
          typeof e === 'object' &&
          !Array.isArray(e) &&
          typeof (e as Endpoint).moduleId === 'string' &&
          typeof (e as Endpoint).portId === 'string';
        if (
          Object.values(script.inputs).some((e) => e !== null && !endpointValid(e)) ||
          Object.values(script.outputs)
            .flat()
            .some((e) => !endpointValid(e))
        )
          throw new Error('Invalid script reference endpoint.');
      }
      for (const [key, p] of Object.entries(d.properties))
        if (p.type === 'reference' && values[key]) {
          const id = String(values[key]);
          if (p.reference === 'body' && (!nodes.has(id) || !isBody(scene, nodes.get(id)!)))
            throw new Error(`${n.name}: invalid body reference.`);
          if (p.reference === 'joint' && !r.joints.some((j) => j.id === id))
            throw new Error(`${n.name}: invalid joint reference.`);
          if (p.reference === 'asset' && !scene.prefabs.some((a) => a.id === id))
            throw new Error(`${n.name}: missing asset reference.`);
        }
      if (compiling && d.simulation.kind === 'joint' && !r.joints.some((j) => j.moduleId === n.id))
        throw new Error(`${n.name}: configure parent and child bodies, then Apply physical joint.`);
    }
  for (const list of [r.joints, r.connections, r.attachments])
    if (new Set(list.map((x) => x.id)).size !== list.length)
      throw new Error('Duplicate robotics relationship ID.');
  const incoming = new Map<string, string>();
  for (const j of r.joints) {
    const owner = nodes.get(j.moduleId),
      a = nodes.get(j.parentBodyId),
      b = nodes.get(j.childBodyId);
    if (
      !owner ||
      definitionFor(scene, owner)?.simulation.kind !== 'joint' ||
      !a ||
      !b ||
      !isBody(scene, a) ||
      !isBody(scene, b) ||
      a === b
    )
      throw new Error('Invalid physical joint endpoints.');
    if (incoming.has(b.id)) throw new Error('A body may have only one incoming physical joint.');
    if (r.joints.filter((x) => x.moduleId === j.moduleId).length !== 1)
      throw new Error('Joint module has multiple physical relationships.');
    incoming.set(b.id, a.id);
    const values = owner.module!.values;
    if (values.parentBody !== a.id || values.childBody !== b.id)
      throw new Error('Joint relationship and module configuration disagree.');
    const axis = values.axis as number[];
    if (!Array.isArray(axis) || Math.hypot(...axis) < 1e-8)
      throw new Error('Joint axis must be nonzero.');
    if (Number(values.lower) >= Number(values.upper))
      throw new Error('Joint lower limit must be below upper limit.');
  }
  for (const start of incoming.keys()) {
    const seen = new Set<string>();
    let id: string | undefined = start;
    while (id) {
      if (seen.has(id)) throw new Error('Physical joint graph contains a cycle.');
      seen.add(id);
      id = incoming.get(id);
    }
  }
  const occupied = new Set<string>();
  for (const c of logicalConnections(scene)) {
    const a = nodes.get(c.from.moduleId),
      b = nodes.get(c.to.moduleId);
    const out = a && portsFor(scene, a).find((p) => p.id === c.from.portId);
    const input = b && portsFor(scene, b).find((p) => p.id === c.to.portId);
    if (!out || !input || !compatiblePorts(out, input))
      throw new Error('Incompatible logical ports (direction, data type, shape or unit).');
    const key = `${b!.id}/${input.id}`;
    if (occupied.has(key)) throw new Error('An input port can have only one source.');
    occupied.add(key);
  }
  for (const a of r.attachments) {
    const source = nodes.get(a.source.moduleId),
      target = nodes.get(a.target.moduleId);
    const sp =
      source && definitionFor(scene, source)?.attachments.find((p) => p.id === a.source.portId);
    const tp =
      target && definitionFor(scene, target)?.attachments.find((p) => p.id === a.target.portId);
    if (
      !sp ||
      !tp ||
      !attachmentCompatible(sp, tp) ||
      source === target ||
      source!.parentId !== target!.id
    )
      throw new Error('Invalid attachment binding.');
  }
}
