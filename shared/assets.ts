import { clone, descendantIds, parseScene, type SceneDocument, type SceneNode } from './scene';
import { definitionFor, definitions, emptyRobotics, type RoboticsDocument } from './robotics';
import { uniqueScriptName } from './scriptAssets';

export interface RobotAsset {
  format: 'comet-asset';
  version: 1;
  id: string;
  name: string;
  description: string;
  assetVersion: string;
  kind: 'module-definition' | 'configured-module' | 'assembly' | 'robot';
  dependencies: { id: string; version: string }[];
  rootIds: string[];
  scene: SceneDocument;
}
export function subsetRobotics(scene: SceneDocument, ids: Set<string>): RoboticsDocument {
  const r = scene.robotics ?? emptyRobotics();
  const joints = r.joints.filter(
    (j) => ids.has(j.moduleId) && ids.has(j.parentBodyId) && ids.has(j.childBodyId),
  );
  const jointsIds = new Set(joints.map((j) => j.id));
  for (const n of scene.nodes.filter((n) => ids.has(n.id) && n.module)) {
    const def = definitionFor(scene, n)!;
    if (n.module!.script) {
      const s = n.module!.script;
      if (
        [
          ...Object.values(s.inputs).filter((e) => e !== null),
          ...Object.values(s.outputs).flat(),
        ].some((e) => !ids.has(e!.moduleId))
      )
        throw new Error(
          `Asset has an external script reference from ${n.name}. Save the containing robot assembly instead.`,
        );
    }
    for (const [key, p] of Object.entries(def.properties)) {
      const value = String(n.module!.values[key] || '');
      if (!value) continue;
      if (
        (p.reference === 'body' && !ids.has(value)) ||
        (p.reference === 'joint' && !jointsIds.has(value))
      )
        throw new Error(
          `Asset has an external reference from ${n.name}. Save the containing robot assembly instead.`,
        );
      if (p.reference === 'asset')
        throw new Error('Nested external asset references must be flattened before export.');
    }
  }
  const used = new Set(scene.nodes.filter((n) => ids.has(n.id)).map((n) => n.module?.definitionId));
  return clone({
    version: 1,
    definitions: definitions(scene).filter((d) => used.has(d.id)),
    joints,
    connections: r.connections.filter((c) => ids.has(c.from.moduleId) && ids.has(c.to.moduleId)),
    attachments: r.attachments.filter(
      (a) => ids.has(a.source.moduleId) && ids.has(a.target.moduleId),
    ),
  });
}
export function exportRobotAsset(scene: SceneDocument, rootId: string): RobotAsset {
  const root = scene.nodes.find((n) => n.id === rootId);
  if (!root) throw new Error('Select an object or robot assembly to export.');
  const ids = descendantIds(scene, rootId),
    nodes = clone(scene.nodes.filter((n) => ids.has(n.id)));
  nodes.find((n) => n.id === rootId)!.parentId = null;
  const robotics = subsetRobotics(scene, ids);
  const data: SceneDocument = { ...clone(scene), nodes, prefabs: [], robotics };
  const usedScripts = new Set(nodes.map((n) => n.module?.script?.assetId));
  data.scripts = data.scripts?.filter((a) => usedScripts.has(a.id));
  parseScene(data);
  return {
    format: 'comet-asset',
    version: 1,
    id: crypto.randomUUID(),
    name: root.name || 'Asset',
    description: 'Reusable local robotics asset',
    assetVersion: '1.0.0',
    kind: robotics.joints.length ? 'robot' : nodes.length > 1 ? 'assembly' : 'configured-module',
    dependencies: robotics.definitions.map((d) => ({ id: d.id, version: d.version })),
    rootIds: [rootId],
    scene: data,
  };
}
export function parseRobotAsset(input: unknown): RobotAsset {
  const a = input as RobotAsset;
  if (
    !a ||
    a.format !== 'comet-asset' ||
    a.version !== 1 ||
    typeof a.id !== 'string' ||
    !a.id ||
    a.id.length > 200 ||
    typeof a.name !== 'string' ||
    !a.name.trim() ||
    a.name.length > 200 ||
    typeof a.description !== 'string' ||
    a.description.length > 4000 ||
    !/^\d+\.\d+\.\d+$/.test(a.assetVersion) ||
    !['module-definition', 'configured-module', 'assembly', 'robot'].includes(a.kind) ||
    !Array.isArray(a.dependencies) ||
    a.dependencies.length > 200 ||
    !Array.isArray(a.rootIds) ||
    !a.rootIds.length
  )
    throw new Error('Invalid Comet robotics asset.');
  const scene = parseScene(a.scene);
  const dependencies = a.dependencies.map((dep) => {
    if (
      dep &&
      ['comet.controller', 'comet.expression'].includes(dep.id) &&
      dep.version === '1.0.0' &&
      scene.robotics?.definitions.some((d) => d.id === dep.id && d.version === '2.0.0')
    )
      return { ...dep, version: '2.0.0' };
    return dep;
  });
  if (
    a.rootIds.length !== new Set(a.rootIds).size ||
    a.rootIds.some((id) => !scene.nodes.some((n) => n.id === id && n.parentId === null)) ||
    scene.nodes.filter((n) => n.parentId === null).length !== a.rootIds.length
  )
    throw new Error('Asset roots do not match the payload.');
  for (const dep of dependencies)
    if (
      !dep ||
      typeof dep.id !== 'string' ||
      typeof dep.version !== 'string' ||
      !scene.robotics?.definitions.some((d) => d.id === dep.id && d.version === dep.version)
    )
      throw new Error('Missing asset dependency.');
  for (const d of scene.robotics?.definitions ?? [])
    if (!dependencies.some((dep) => dep.id === d.id && dep.version === d.version))
      throw new Error('Unlisted asset dependency.');
  return clone({ ...a, scene, dependencies });
}
/** IDs for nodes, joints and all relationship endpoints are remapped as one transaction. */
export function remapRobotics(
  nodes: SceneNode[],
  robotics: RoboticsDocument,
  mapping: Map<string, string>,
) {
  const r = clone(robotics),
    copies = clone(nodes);
  const jointMap = new Map(
    r.joints.map((j) => [j.id, mapping.get(j.moduleId) ?? crypto.randomUUID()]),
  );
  const defMap = new Map(r.definitions.map((d) => [d.id, d]));
  for (const n of copies) {
    const old = n.id;
    n.id = mapping.get(old)!;
    n.parentId = n.parentId && mapping.has(n.parentId) ? mapping.get(n.parentId)! : null;
    if (n.module?.script) {
      const s = n.module.script;
      for (const endpoint of [
        ...Object.values(s.inputs).filter((e) => e !== null),
        ...Object.values(s.outputs).flat(),
      ]) {
        if (!mapping.has(endpoint!.moduleId))
          throw new Error('Cannot remap an external script reference.');
        endpoint!.moduleId = mapping.get(endpoint!.moduleId)!;
      }
    }
    if (n.module)
      for (const [key, p] of Object.entries(defMap.get(n.module.definitionId)?.properties ?? {})) {
        const value = String(n.module.values[key] ?? '');
        if (p.reference === 'body' && mapping.has(value))
          n.module.values[key] = mapping.get(value)!;
        if (p.reference === 'joint' && jointMap.has(value))
          n.module.values[key] = jointMap.get(value)!;
      }
  }
  r.joints = r.joints.map((j) => ({
    id: jointMap.get(j.id)!,
    moduleId: mapping.get(j.moduleId)!,
    parentBodyId: mapping.get(j.parentBodyId)!,
    childBodyId: mapping.get(j.childBodyId)!,
  }));
  r.connections = r.connections.map((c) => ({
    id: crypto.randomUUID(),
    from: { ...c.from, moduleId: mapping.get(c.from.moduleId)! },
    to: { ...c.to, moduleId: mapping.get(c.to.moduleId)! },
  }));
  r.attachments = r.attachments.map((a) => ({
    id: crypto.randomUUID(),
    source: { ...a.source, moduleId: mapping.get(a.source.moduleId)! },
    target: { ...a.target, moduleId: mapping.get(a.target.moduleId)! },
  }));
  return { nodes: copies, robotics: r };
}
export function mergeRobotics(scene: SceneDocument, incoming: RoboticsDocument) {
  const r = (scene.robotics ??= emptyRobotics());
  for (const d of incoming.definitions) {
    const existing = definitions(scene).find((x) => x.id === d.id);
    const canonical = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(canonical)
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.entries(value)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([k, v]) => [k, canonical(v)]),
            )
          : value;
    if (existing && JSON.stringify(canonical(existing)) !== JSON.stringify(canonical(d)))
      throw new Error(
        `Module definition conflict: ${d.id}. Assign a new definition ID before importing.`,
      );
    if (!existing) r.definitions.push(clone(d));
  }
  r.joints.push(...incoming.joints);
  r.connections.push(...incoming.connections);
  r.attachments.push(...incoming.attachments);
}
export function importRobotAsset(scene: SceneDocument, input: unknown) {
  const asset = parseRobotAsset(input);
  const working = clone(scene);
  working.scripts ??= [];
  for (const source of asset.scene.scripts ?? []) {
    const existing = working.scripts.find((a) => a.id === source.id);
    if (existing && existing.source === source.source) continue;
    const copy = {
      ...source,
      id: existing ? crypto.randomUUID() : source.id,
      name: uniqueScriptName(working, source.name),
    };
    working.scripts.push(copy);
    if (copy.id !== source.id)
      for (const n of asset.scene.nodes)
        if (n.module?.script?.assetId === source.id) n.module.script.assetId = copy.id;
  }
  const mapping = new Map(asset.scene.nodes.map((n) => [n.id, crypto.randomUUID()]));
  const remapped = remapRobotics(
    asset.scene.nodes,
    asset.scene.robotics ?? emptyRobotics(),
    mapping,
  );
  if (asset.kind !== 'module-definition') {
    mergeRobotics(working, remapped.robotics);
    working.nodes.push(...remapped.nodes);
  } else {
    mergeRobotics(working, { ...remapped.robotics, joints: [], connections: [], attachments: [] });
  }
  parseScene(working);
  Object.assign(scene, working);
  return asset.rootIds.map((id) => mapping.get(id)!);
}
