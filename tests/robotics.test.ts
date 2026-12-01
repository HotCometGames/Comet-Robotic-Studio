import { describe, expect, it, beforeEach } from 'vitest';
import { clone, parseScene, makeNode } from '../shared/scene';
import {
  BUILTINS,
  validateModuleDefinition,
  compatiblePorts,
  portValueValid,
  validateRobotics,
  type Port,
} from '../shared/robotics';
import { makeModule, createRoverProject, createRoboticsProject } from '../shared/robots';
import { exportRobotAsset, importRobotAsset, parseRobotAsset } from '../shared/assets';
import { useEditor } from '../src/store';
import {
  addModule,
  applyJoint,
  connectInput,
  snapModules,
  attachmentMatrix,
  updateModule,
} from '../src/robotActions';
import { Vector3 } from 'three';
import {
  compileControllerScript,
  drivingScript,
  logicalConnections,
} from '../shared/controllerScripts';

describe('module definitions and instances', () => {
  it('validates every functional default definition', () => {
    expect(BUILTINS).toHaveLength(18);
    for (const definition of BUILTINS)
      expect(validateModuleDefinition(definition)).toEqual(definition);
  });
  it('rejects malformed definitions, unsupported implementations and bad defaults', () => {
    const d = clone(BUILTINS[0]);
    d.properties.mass.default = -1;
    expect(() => validateModuleDefinition(d)).toThrow('default');
    d.properties.mass.default = 1;
    d.ports = [{ id: 'broken' } as Port];
    expect(() => validateModuleDefinition(d)).toThrow('definition');
    d.ports = [];
    d.simulation.implementation = 'not-implemented';
    expect(() => validateModuleDefinition(d)).toThrow('definition');
  });
  it('keeps independently configurable instances separate from definitions', () => {
    const a = makeModule(BUILTINS[0]),
      b = makeModule(BUILTINS[0]);
    (a.module!.values.dimensions as number[])[0] = 8;
    expect(a.id).not.toBe(b.id);
    expect(b.module!.values.dimensions).toEqual([1, 1, 1]);
    expect(BUILTINS[0].properties.dimensions.default).toEqual([1, 1, 1]);
  });
  it('round trips the rover and rejects invalid module properties', () => {
    const rover = createRoverProject();
    expect(parseScene(JSON.parse(JSON.stringify(rover)))).toEqual(rover);
    rover.nodes.find((n) => n.id === 'chassis')!.module!.values.mass = -2;
    expect(() => parseScene(rover)).toThrow('Mass');
  });
});
describe('typed logical ports and graph validation', () => {
  const output = compileControllerScript(drivingScript('left').source).outputs[0];
  const input = BUILTINS.find((d) => d.id === 'comet.motor')!.ports[0];
  it('validates direction, dimensionality, data type and explicit units', () => {
    expect(compatiblePorts(output, input)).toBe(true);
    expect(compatiblePorts(input, output)).toBe(false);
    expect(compatiblePorts({ ...output, dataType: 'integer' }, input)).toBe(false);
    expect(compatiblePorts({ ...output, shape: [3] }, input)).toBe(false);
    expect(compatiblePorts({ ...output, unit: 'm' }, input)).toBe(false);
  });
  it('supports boolean, integer, float, vector and numeric-array values', () => {
    for (const [dataType, shape, value] of [
      ['boolean', [], true],
      ['integer', [], 2],
      ['float', [], 0.5],
      ['vector', [3], [1, 2, 3]],
      ['array', [2, 2], [1, 2, 3, 4]],
    ] as const) {
      const port = { ...input, dataType, shape: [...shape], default: value } as Port;
      expect(portValueValid(port, value)).toBe(true);
      expect(portValueValid(port, 'wrong')).toBe(false);
    }
    expect(portValueValid({ ...input, min: 0, max: 1 }, 2)).toBe(false);
    expect(portValueValid(input, Infinity)).toBe(false);
  });
  it('rejects reversed or multiple-source connections', () => {
    const scene = createRoverProject();
    scene.robotics!.connections.push(clone(logicalConnections(scene)[0]));
    scene.robotics!.connections.at(-1)!.id = 'second';
    expect(() => parseScene(scene)).toThrow('one source');
    const c = scene.robotics!.connections[0];
    [c.from, c.to] = [c.to, c.from];
    expect(() => parseScene(scene)).toThrow('Incompatible logical');
  });
  it('distinguishes editor parenting from joints and rejects physical cycles', () => {
    const scene = createRoverProject();
    scene.nodes.find((n) => n.id === 'wheel-0')!.parentId = 'chassis';
    expect(() => parseScene(scene)).not.toThrow();
    const owner = scene.nodes.find((n) => n.id === 'axle-1')!;
    owner.module!.values.parentBody = 'wheel-0';
    owner.module!.values.childBody = 'chassis';
    scene.robotics!.joints[1].parentBodyId = 'wheel-0';
    scene.robotics!.joints[1].childBodyId = 'chassis';
    expect(() => parseScene(scene)).toThrow('cycle');
  });
});
describe('portable robotics assets', () => {
  it('exports and imports a complete robot with fresh, internally remapped identifiers', () => {
    const source = createRoverProject(),
      asset = exportRobotAsset(source, 'rover');
    expect(asset.kind).toBe('robot');
    const target = createRoboticsProject();
    const first = importRobotAsset(target, JSON.parse(JSON.stringify(asset)));
    const second = importRobotAsset(target, asset);
    expect(first[0]).not.toBe(second[0]);
    expect(new Set(target.nodes.map((n) => n.id)).size).toBe(target.nodes.length);
    expect(target.robotics!.joints).toHaveLength(8);
    expect(logicalConnections(target)).toHaveLength(8);
    expect(target.nodes.filter((n) => n.id === 'ground')).toHaveLength(1);
    expect(() => parseScene(target)).not.toThrow();
    expect(
      target.robotics!.joints.every((j) => target.nodes.some((n) => n.id === j.moduleId)),
    ).toBe(true);
  });
  it('rejects external dependencies and conflicting definitions without overwriting data', () => {
    const scene = createRoverProject();
    expect(() => exportRobotAsset(scene, 'motor-0')).toThrow('external reference');
    const asset = exportRobotAsset(scene, 'rover');
    asset.scene.robotics!.definitions[0].description = 'Conflicting definition';
    const target = createRoboticsProject(),
      before = clone(target);
    expect(() => importRobotAsset(target, asset)).toThrow('conflict');
    expect(target).toEqual(before);
    const good = exportRobotAsset(scene, 'rover');
    good.dependencies = [];
    expect(() => parseRobotAsset(good)).toThrow('Unlisted');
  });
  it('imports an individual module definition without inserting instances', () => {
    const definition = clone(BUILTINS.find((d) => d.id === 'comet.controller')!);
    definition.id = 'custom.vector-controller';
    definition.name = 'Vector controller';
    definition.ports.forEach((p) => {
      p.dataType = 'vector';
      p.shape = [3];
      p.default = [0, 0, 0];
    });
    validateModuleDefinition(definition);
    const source = createRoboticsProject();
    source.robotics!.definitions.push(definition);
    source.nodes = [makeModule(definition)];
    const asset = exportRobotAsset(source, source.nodes[0].id);
    asset.kind = 'module-definition';
    const target = createRoboticsProject();
    importRobotAsset(target, asset);
    expect(target.nodes).toHaveLength(1);
    expect(target.robotics!.definitions[0].id).toBe(definition.id);
    expect(() => parseScene(target)).not.toThrow();
  });
  it('duplicates and prefabs robot graphs with remapped physical and logical references', () => {
    const source = createRoverProject();
    useEditor.getState().load(source, null);
    useEditor.getState().select('rover');
    useEditor.getState().duplicate();
    expect(useEditor.getState().error).toBeNull();
    expect(useEditor.getState().scene.robotics!.joints).toHaveLength(8);
    const id = useEditor.getState().savePrefab('rover')!;
    expect(id).toBeTruthy();
    useEditor.getState().select(null);
    useEditor.getState().instantiatePrefab(id);
    expect(useEditor.getState().scene.robotics!.joints).toHaveLength(12);
    expect(logicalConnections(useEditor.getState().scene)).toHaveLength(12);
    expect(() => parseScene(useEditor.getState().scene)).not.toThrow();
  });
});
describe('editor module actions and attachment transforms', () => {
  beforeEach(() => useEditor.getState().load(createRoboticsProject(), null));
  it('generates validated properties and transactional joint relationships', () => {
    const a = addModule('comet.chassis')!,
      b = addModule('comet.wheel')!,
      j = addModule('comet.continuous')!;
    applyJoint(j, a, b);
    expect(useEditor.getState().scene.robotics!.joints[0].childBodyId).toBe(b);
    updateModule(b, 'mass', -1);
    expect(useEditor.getState().error).toContain('Mass');
    expect(useEditor.getState().scene.nodes.find((n) => n.id === b)!.module!.values.mass).toBe(0.4);
    useEditor.getState().undo();
    expect(useEditor.getState().scene.robotics!.joints).toHaveLength(0);
  });
  it('aligns compatible attachment points using local/world transforms and adds a fixed joint', () => {
    const chassis = addModule('comet.chassis')!,
      wheel = addModule('comet.wheel')!;
    snapModules(wheel, 'axle', chassis, 'front-left', true);
    const s = useEditor.getState().scene,
      a = s.nodes.find((n) => n.id === chassis)!,
      b = s.nodes.find((n) => n.id === wheel)!;
    expect(useEditor.getState().error).toBeNull();
    const ap = BUILTINS.find((d) => d.id === 'comet.chassis')!.attachments.find(
      (p) => p.id === 'front-left',
    )!;
    const bp = BUILTINS.find((d) => d.id === 'comet.wheel')!.attachments[0];
    const x = new Vector3().setFromMatrixPosition(attachmentMatrix(a, ap, s));
    const y = new Vector3().setFromMatrixPosition(attachmentMatrix(b, bp, s));
    expect(x.distanceTo(y)).toBeLessThan(1e-8);
    expect(s.robotics!.attachments).toHaveLength(1);
    expect(s.robotics!.joints).toHaveLength(1);
    expect(() => parseScene(s)).not.toThrow();
    useEditor.getState().undo();
    expect(useEditor.getState().scene.robotics!.attachments).toHaveLength(0);
  });
  it('rejects incompatible points and cleans relationships and references on deletion', () => {
    useEditor.getState().load(createRoverProject(), null);
    snapModules('range', 'mount', 'wheel-0', 'axle', false);
    expect(useEditor.getState().error).toContain('incompatible');
    useEditor.getState().select('wheel-0');
    useEditor.getState().remove();
    const s = useEditor.getState().scene;
    expect(s.robotics!.joints).toHaveLength(3);
    expect(s.nodes.find((n) => n.id === 'motor-0')!.module!.values.joint).toBe('');
    expect(() => parseScene(s)).not.toThrow();
  });
});
