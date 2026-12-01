import type { SceneDocument } from './scene';
import { createControllerScript, drivingScript } from './controllerScripts';
import catalog from './catalog.json';
import type { ModuleDefinition } from './robotics';

/** Upgrade the old built-in gain/expression/channel controllers to explicit scripts. */
export function migrateControllers(scene: SceneDocument) {
  if (!scene.robotics) return;
  const migrated = new Map<string, { input?: string; output: string }>();
  for (const node of scene.nodes) {
    const m = node.module;
    if (
      !m ||
      m.script ||
      !['comet.controller', 'comet.expression'].includes(m.definitionId) ||
      m.definitionVersion !== '1.0.0'
    )
      continue;
    const old = m.values,
      channel = old.channel;
    if (
      ['left', 'right'].includes(String(channel)) &&
      !scene.robotics.connections.some((c) => c.to.moduleId === node.id)
    ) {
      m.script = drivingScript(channel as 'left' | 'right');
      migrated.set(node.id, { output: 'driveMotor' });
    } else {
      const oldDefinition = scene.robotics.definitions.find((d) => d.id === m.definitionId);
      const type = oldDefinition?.ports.find((p) => p.direction === 'input')?.dataType ?? 'float';
      const shape = oldDefinition?.ports.find((p) => p.direction === 'input')?.shape ?? [];
      const portOptions = JSON.stringify({
        shape,
        default:
          type === 'boolean'
            ? false
            : shape.length
              ? Array(shape.reduce((a, b) => a * b, 1)).fill(0)
              : 0,
      });
      const operation =
        typeof old.expression === 'string'
          ? old.expression.replace(/\binput\b/g, 'signal.read()').replace(/\bpi\b/g, String(Math.PI))
          : 'affine(signal.read(), gain, offset)';
      m.script = createControllerScript(
        `const gain = variable(${Number(old.gain ?? 1)});\nconst offset = variable(${Number(old.offset ?? 0)});\nconst signal = input(${JSON.stringify(type)}, ${portOptions});\nconst result = output(${JSON.stringify(type)}, ${portOptions});\nfunction update(dt) { result.set(${operation}); }\n`,
      );
      migrated.set(node.id, { input: 'signal', output: 'result' });
    }
    m.definitionVersion = '2.0.0';
    m.values = {
      body: old.body ?? '',
      enabled: old.enabled ?? true,
      label: old.label ?? node.name,
      updateHz: 100,
    };
  }
  if (!migrated.size) return;
  for (const c of scene.robotics.connections) {
    const from = migrated.get(c.from.moduleId),
      to = migrated.get(c.to.moduleId);
    const source = scene.nodes.find((n) => n.id === c.from.moduleId),
      target = scene.nodes.find((n) => n.id === c.to.moduleId);
    if (from)
      source!.module!.script!.outputs[from.output].push({
        ...c.to,
        portId: to?.input ?? c.to.portId,
      });
    else if (to?.input) target!.module!.script!.inputs[to.input] = { ...c.from };
  }
  scene.robotics.connections = scene.robotics.connections.filter(
    (c) => !migrated.has(c.from.moduleId) && !migrated.has(c.to.moduleId),
  );
  scene.robotics.definitions = scene.robotics.definitions.map((d) =>
    ['comet.controller', 'comet.expression'].includes(d.id) && d.version === '1.0.0'
      ? structuredClone(catalog.find((next) => next.id === d.id) as unknown as ModuleDefinition)
      : d,
  );
}
