import type { SceneDocument, SceneNode } from './scene';
import {
  compileControllerScript,
  createControllerScript,
  validProperty,
  type ControllerScript,
} from './controllerScripts';

export interface ScriptAsset {
  id: string;
  name: string;
  source: string;
}
export function validScriptName(name: string) {
  return (
    /^[A-Za-z][A-Za-z0-9 _-]{0,79}$/.test(name) &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(name)
  );
}
export function uniqueScriptName(scene: SceneDocument, proposed: string) {
  let base =
    proposed
      .replace(/[^A-Za-z0-9 _-]/g, '')
      .trim()
      .slice(0, 65) || 'Controller';
  if (!/^[A-Za-z]/.test(base) || !validScriptName(base)) base = `Script ${base}`;
  let name = base,
    suffix = 2;
  while (scene.scripts?.some((s) => s.name.toLowerCase() === name.toLowerCase()))
    name = `${base} ${suffix++}`;
  return name;
}
export function configuredScript(source: string, old?: ControllerScript): ControllerScript {
  const next = createControllerScript(source),
    p = compileControllerScript(source);
  next.assetId = old?.assetId;
  for (const v of p.variables)
    if (old && validProperty(v.property, old.values[v.name]))
      next.values[v.name] = old.values[v.name];
  for (const port of p.inputs) if (old?.inputs[port.id]) next.inputs[port.id] = old.inputs[port.id];
  for (const port of p.outputs)
    if (old?.outputs[port.id]) next.outputs[port.id] = old.outputs[port.id];
  return next;
}
export function addScriptAsset(
  scene: SceneDocument,
  name: string,
  source: string,
  nodeId?: string,
) {
  name = name.trim().replace(/\.js$/i, '');
  if (!validScriptName(name))
    throw new Error(
      'Use a script name starting with a letter, with up to 80 letters, numbers, spaces, hyphens or underscores.',
    );
  if (scene.scripts?.some((s) => s.name.toLowerCase() === name.toLowerCase()))
    throw new Error('A script with that name already exists.');
  compileControllerScript(source);
  const asset = { id: crypto.randomUUID(), name, source };
  (scene.scripts ??= []).push(asset);
  if (nodeId) {
    const node = scene.nodes.find((n) => n.id === nodeId);
    if (!node?.module) throw new Error('Select a computing module.');
    node.module.script = { ...configuredScript(source), assetId: asset.id };
  }
  return asset.id;
}
/** Embedded source is a portable runtime snapshot; the named asset owns source. */
export function normalizeScriptAssets(scene: SceneDocument) {
  scene.scripts ??= [];
  if (!Array.isArray(scene.scripts) || scene.scripts.length > 500)
    throw new Error('Invalid script asset library.');
  const ids = new Set<string>(),
    names = new Set<string>();
  for (const asset of scene.scripts) {
    if (
      !asset ||
      typeof asset.id !== 'string' ||
      !asset.id ||
      asset.id.length > 240 ||
      ids.has(asset.id) ||
      typeof asset.name !== 'string' ||
      !validScriptName(asset.name) ||
      names.has(asset.name.toLowerCase())
    )
      throw new Error('Invalid or duplicate script asset.');
    compileControllerScript(asset.source);
    ids.add(asset.id);
    names.add(asset.name.toLowerCase());
  }
  const visit = (nodes: SceneNode[]) => {
    for (const node of nodes)
      if (node.module?.script) {
        const script = node.module.script;
        if (
          script.assetId !== undefined &&
          (typeof script.assetId !== 'string' || !script.assetId || script.assetId.length > 240)
        )
          throw new Error('Invalid script asset reference.');
        let asset = scene.scripts!.find((a) => a.id === script.assetId);
        if (!script.assetId) {
          const legacy = scene.scripts!.find(
            (a) => a.id === `script:${node.id}` && a.source === script.source,
          );
          if (legacy) asset = legacy;
        }
        if (!asset) {
          // Older inline scripts and portable prefab snapshots acquire named assets.
          asset = {
            id: script.assetId ?? `script:${node.id}`,
            name: uniqueScriptName(scene, `${node.name} Script`),
            source: script.source,
          };
          if (!script.assetId) {
            const base = asset.id;
            let suffix = 2;
            while (ids.has(asset.id)) asset.id = `${base}:${suffix++}`;
          }
          if (ids.has(asset.id)) throw new Error('Conflicting script asset ID.');
          compileControllerScript(asset.source);
          scene.scripts!.push(asset);
          ids.add(asset.id);
        }
        script.assetId = asset.id;
        if (script.source !== asset.source)
          node.module.script = configuredScript(asset.source, script);
      }
  };
  visit(scene.nodes);
  for (const prefab of scene.prefabs ?? []) visit(prefab.nodes);
  if (scene.scripts.length > 500)
    throw new Error('The project supports at most 500 script assets.');
}
export function applyScriptSources(
  scene: SceneDocument,
  sources: { id: string; source: string }[],
) {
  for (const update of sources) compileControllerScript(update.source);
  for (const update of sources) {
    const asset = scene.scripts?.find((a) => a.id === update.id);
    if (!asset || asset.source === update.source) continue;
    asset.source = update.source;
  }
  normalizeScriptAssets(scene);
}
