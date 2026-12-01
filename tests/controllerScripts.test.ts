import { describe, it, expect } from 'vitest';
import {
  compileControllerScript,
  createControllerScript,
  drivingScript,
  logicalConnections,
} from '../shared/controllerScripts';
import { createRoverProject } from '../shared/robots';
import { parseScene } from '../shared/scene';
import { exportRobotAsset } from '../shared/assets';
import { removeRelationships } from '../src/robotActions';

describe('controller-authored scripts', () => {
  it('derives variables, references and keys from source', () => {
    const script = drivingScript();
    const p = compileControllerScript(script.source);
    expect(p.variables[0].name).toBe('speed');
    expect(p.outputs.map((p) => p.id)).toEqual(['leftMotor', 'rightMotor']);
    expect(p.keys.map((k) => k.code)).toEqual(['KeyW', 'KeyS', 'KeyA', 'KeyD']);
    expect(script.outputs.leftMotor).toEqual([]);
  });
  it('allows state, sensor conditions and lifecycle functions', () => {
    const p =
      compileControllerScript(`const elapsed = state(0); const sensor = input("float"); const motor = output("float");
      function start() { elapsed = 0; }
      function update(dt) { elapsed += dt; if (sensor.read() > 2 && elapsed > 1) motor.set(4); else motor.set(0); }`);
    expect(p.states).toHaveLength(1);
    expect(p.start).toHaveLength(1);
  });
  it('rejects host access, loops, malformed declarations and undeclared references', () => {
    for (const source of [
      'function update(dt) { window.alert(1); }',
      'function update(dt) { while (true) {} }',
      'function update(dt) { eval("1"); }',
      'const bad = key("NoSuchKey"); function update(dt) {}',
      'const motor = output("float"); function update(dt) { motor.unknown(); }',
      'const bad = variable(4, {min: 8}); function update(dt) {}',
      'function update(dt) { missing.set(1); }',
    ])
      expect(() => compileControllerScript(source)).toThrow();
  });
  it('keeps motor ownership on scripts and clears deleted references', () => {
    const scene = createRoverProject();
    expect(scene.robotics!.connections).toEqual([]);
    expect(logicalConnections(scene)).toHaveLength(4);
    removeRelationships(scene, new Set(['motor-0']));
    scene.nodes = scene.nodes.filter((n) => n.id !== 'motor-0');
    expect(logicalConnections(scene)).toHaveLength(3);
    expect(() => parseScene(scene)).not.toThrow();
  });
  it('rejects duplicate drivers and external portable script references', () => {
    const scene = createRoverProject();
    const left = scene.nodes.find((n) => n.id === 'left-controller')!;
    left.module!.values.body = '';
    expect(() => exportRobotAsset(scene, left.id)).toThrow('external script reference');
    scene.nodes
      .find((n) => n.id === 'right-controller')!
      .module!.script!.outputs.frontRightMotor.push({ moduleId: 'motor-0', portId: 'command' });
    expect(() => parseScene(scene)).toThrow('one source');
  });
  it('migrates old keyboard channels without mutating the original document', () => {
    const scene = createRoverProject();
    const n = scene.nodes.find((n) => n.id === 'left-controller')!;
    scene.scripts = scene.scripts!.filter((a) => a.id !== n.module!.script!.assetId);
    delete n.module!.script;
    n.module!.definitionVersion = '1.0.0';
    n.module!.values = {
      body: 'chassis',
      enabled: true,
      label: 'left',
      channel: 'left',
      gain: 1,
      offset: 0,
    };
    scene.robotics!.connections.push({
      id: 'old',
      from: { moduleId: n.id, portId: 'output' },
      to: { moduleId: 'motor-0', portId: 'command' },
    });
    const loaded = parseScene(scene);
    expect(
      loaded.nodes.find((n) => n.id === 'left-controller')!.module!.script!.outputs.driveMotor,
    ).toHaveLength(1);
    expect(n.module!.script).toBeUndefined();
  });
  it('migrates a legacy expression including the pi constant', () => {
    const scene = createRoverProject();
    const n = scene.nodes.find((n) => n.id === 'right-controller')!;
    scene.scripts = scene.scripts!.filter((a) => a.id !== n.module!.script!.assetId);
    delete n.module!.script;
    n.module!.definitionVersion = '1.0.0';
    n.module!.values = {
      body: 'chassis',
      enabled: true,
      label: 'expression',
      channel: 'general',
      gain: 1,
      offset: 0,
      expression: 'sin(time + pi) * input',
    };
    const loaded = parseScene(scene);
    const script = loaded.nodes.find((node) => node.id === n.id)!.module!.script!;
    expect(script.source).toContain(String(Math.PI));
    expect(script.inputs.signal).toBeNull();
  });
});
