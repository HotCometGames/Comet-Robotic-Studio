import { create } from 'zustand';
import { transformForParent } from './sceneTransforms';
import { removeRelationships } from './robotActions';
import { subsetRobotics, remapRobotics, mergeRobotics } from '../shared/assets';
import { emptyRobotics, definitions } from '../shared/robotics';
import {
  clone,
  createScene,
  descendantIds,
  makeNode,
  parseScene,
  canReparent,
  type PhysicsFrame,
  type Primitive,
  type SceneDocument,
  type SceneNode,
} from '../shared/scene';

type Mode = 'translate' | 'rotate' | 'scale';
type Status = 'editing' | 'compiling' | 'running' | 'paused';
interface EditorState {
  scene: SceneDocument;
  selectedId: string | null;
  path: string | null;
  saved: string;
  past: SceneDocument[];
  future: SceneDocument[];
  mode: Mode;
  status: Status;
  frame: PhysicsFrame | null;
  error: string | null;
  message: string;
  backend: string;
  revision: number;
  attachmentsVisible: boolean;
  edit: (fn: (scene: SceneDocument) => void) => void;
  select: (id: string | null) => void;
  add: (kind: Primitive, parent?: string | null) => void;
  update: (id: string, patch: Partial<SceneNode>) => void;
  remove: () => void;
  duplicate: () => void;
  reparent: (id: string, parentId: string | null) => void;
  savePrefab: (id: string) => string | null;
  instantiatePrefab: (prefabId: string) => void;
  renamePrefab: (id: string, name: string) => void;
  deletePrefab: (id: string) => void;
  undo: () => void;
  redo: () => void;
  load: (scene: SceneDocument, path: string | null) => void;
  setMode: (mode: Mode) => void;
  setError: (error: unknown) => void;
}
const initial = createScene();
export const useEditor = create<EditorState>((set, get) => ({
  scene: initial,
  selectedId: 'body',
  path: null,
  saved: JSON.stringify(initial),
  past: [],
  future: [],
  mode: 'translate',
  status: 'editing',
  frame: null,
  error: null,
  message: 'Ready. Add components or run the simulation.',
  backend: 'Checking Python…',
  revision: 0,
  attachmentsVisible: false,
  edit: (fn) => {
    const s = get();
    if (s.status !== 'editing') return;
    try {
      const next = clone(s.scene);
      fn(next);
      parseScene(next);
      if (JSON.stringify(next) === JSON.stringify(s.scene)) return;
      set({
        scene: next,
        past: [...s.past.slice(-99), s.scene],
        future: [],
        revision: s.revision + 1,
      });
    } catch (e) {
      get().setError(e);
    }
  },
  select: (selectedId) => set({ selectedId }),
  add: (kind, parent) => {
    const node = makeNode(kind);
    const selected = get().scene.nodes.find((n) => n.id === get().selectedId);
    node.parentId =
      parent === undefined ? (selected?.kind === 'group' ? selected.id : null) : parent;
    get().edit((s) => {
      const count = s.nodes.filter((n) => n.kind === kind).length;
      node.name += count ? ` ${count + 1}` : '';
      s.nodes.push(node);
    });
    if (get().scene.nodes.some((n) => n.id === node.id)) set({ selectedId: node.id });
  },
  update: (id, patch) =>
    get().edit((s) => {
      const node = s.nodes.find((n) => n.id === id);
      if (node) Object.assign(node, patch);
    }),
  reparent: (id, parentId) => {
    if (get().status !== 'editing' || !canReparent(get().scene, id, parentId)) return;
    const before = get().scene;
    get().edit((scene) => {
      const node = scene.nodes.find((n) => n.id === id)!;
      const transform = transformForParent(node, scene, parentId);
      node.parentId = parentId;
      node.transform = transform;
      if (scene.robotics)
        scene.robotics.attachments = scene.robotics.attachments.filter(
          (a) => a.source.moduleId !== id,
        );
    });
    if (get().scene !== before)
      set({
        selectedId: id,
        message: 'Object reparented. World size, position and rotation preserved.',
      });
  },
  savePrefab: (id) => {
    const s = get();
    const root = s.scene.nodes.find((n) => n.id === id);
    if (s.status !== 'editing' || !root) return null;
    const ids = descendantIds(s.scene, id);
    const nodes = clone(s.scene.nodes.filter((n) => ids.has(n.id)));
    nodes.find((n) => n.id === id)!.parentId = null;
    const prefabId = crypto.randomUUID();
    const names = new Set(s.scene.prefabs.map((p) => p.name));
    const base = root.name.trim() || 'Prefab';
    let name = base,
      suffix = 2;
    while (names.has(name)) name = `${base.slice(0, 190)} ${suffix++}`;
    s.edit((scene) => {
      const robotics = s.scene.nodes.some((n) => ids.has(n.id) && n.module)
        ? subsetRobotics(s.scene, ids)
        : undefined;
      if (robotics)
        nodes.find((n) => n.id === id)!.transform = transformForParent(root, s.scene, null);
      scene.prefabs.push({
        id: prefabId,
        name,
        rootId: id,
        nodes,
        ...(robotics ? { robotics } : {}),
      });
    });
    if (!get().scene.prefabs.some((p) => p.id === prefabId)) return null;
    set({ message: `Saved "${name}" as a project prefab. Save the project to keep it on disk.` });
    return prefabId;
  },
  instantiatePrefab: (prefabId) => {
    const s = get();
    const prefab = s.scene.prefabs.find((p) => p.id === prefabId);
    if (s.status !== 'editing' || !prefab) return;
    const mapping = new Map(prefab.nodes.map((n) => [n.id, crypto.randomUUID()]));
    const parent = s.scene.nodes.find((n) => n.id === s.selectedId && n.kind === 'group');
    const remapped = remapRobotics(prefab.nodes, prefab.robotics ?? emptyRobotics(), mapping);
    const nodes = remapped.nodes;
    const root = nodes.find((n) => n.id === mapping.get(prefab.rootId))!;
    root.parentId = parent?.id ?? null;
    root.name = prefab.name;
    s.edit((scene) => {
      if (prefab.robotics) mergeRobotics(scene, remapped.robotics);
      scene.nodes.push(...nodes);
    });
    const id = mapping.get(prefab.rootId)!;
    if (get().scene.nodes.some((n) => n.id === id))
      set({ selectedId: id, message: `Instantiated "${prefab.name}".` });
  },
  renamePrefab: (id, name) => {
    name = name.trim();
    if (!name || name.length > 200) return;
    get().edit((scene) => {
      const prefab = scene.prefabs.find((p) => p.id === id);
      if (prefab) prefab.name = name;
    });
  },
  deletePrefab: (id) =>
    get().edit((scene) => {
      scene.prefabs = scene.prefabs.filter((p) => p.id !== id);
    }),
  remove: () => {
    const id = get().selectedId;
    if (!id) return;
    get().edit((s) => {
      const ids = descendantIds(s, id);
      removeRelationships(s, ids);
      s.nodes = s.nodes.filter((n) => !ids.has(n.id));
    });
    if (!get().scene.nodes.some((n) => n.id === id)) set({ selectedId: null });
  },
  duplicate: () => {
    const s = get();
    if (!s.selectedId || s.status !== 'editing') return;
    const ids = descendantIds(s.scene, s.selectedId);
    const mapping = new Map([...ids].map((id) => [id, crypto.randomUUID()]));
    s.edit((next) => {
      const copies = next.nodes
        .filter((n) => ids.has(n.id))
        .map((n) => {
          const copy = clone(n);
          copy.id = mapping.get(n.id)!;
          if (n.id === s.selectedId) {
            copy.name += ' copy';
            copy.transform.position[0] += 1;
          }
          if (copy.parentId && mapping.has(copy.parentId))
            copy.parentId = mapping.get(copy.parentId)!;
          return copy;
        });
      next.nodes.push(...copies);
      if (s.scene.robotics) {
        const r = clone(s.scene.robotics);
        r.definitions = clone(definitions(s.scene));
        r.joints = r.joints.filter(
          (j) => ids.has(j.moduleId) && ids.has(j.parentBodyId) && ids.has(j.childBodyId),
        );
        r.connections = r.connections.filter(
          (c) => ids.has(c.from.moduleId) && ids.has(c.to.moduleId),
        );
        r.attachments = r.attachments.filter(
          (a) => ids.has(a.source.moduleId) && ids.has(a.target.moduleId),
        );
        // Reuse remapping for node properties and independent physical/logical edges.
        const remapped = remapRobotics(
          s.scene.nodes.filter((n) => ids.has(n.id)),
          r,
          mapping,
        );
        for (const n of copies) n.module = remapped.nodes.find((x) => x.id === n.id)?.module;
        mergeRobotics(next, remapped.robotics);
      }
    });
    set({ selectedId: mapping.get(s.selectedId)! });
  },
  undo: () => {
    const s = get();
    if (!s.past.length || s.status !== 'editing') return;
    const scene = s.past.at(-1)!;
    set({
      scene,
      past: s.past.slice(0, -1),
      future: [s.scene, ...s.future],
      selectedId: scene.nodes.some((n) => n.id === s.selectedId) ? s.selectedId : null,
      revision: s.revision + 1,
    });
  },
  redo: () => {
    const s = get();
    if (!s.future.length || s.status !== 'editing') return;
    const scene = s.future[0];
    set({
      scene,
      past: [...s.past, s.scene],
      future: s.future.slice(1),
      selectedId: scene.nodes.some((n) => n.id === s.selectedId) ? s.selectedId : null,
      revision: s.revision + 1,
    });
  },
  load: (input, path) => {
    const scene = parseScene(input);
    set({
      scene,
      path,
      saved: JSON.stringify(scene),
      past: [],
      future: [],
      selectedId: null,
      frame: null,
      status: 'editing',
      error: null,
      revision: get().revision + 1,
      message: 'Project loaded.',
    });
  },
  setMode: (mode) => set({ mode }),
  setError: (error) =>
    set({
      error: error instanceof Error ? error.message : String(error),
      message: 'Operation failed.',
    }),
}));
export const isDirty = () =>
  JSON.stringify(useEditor.getState().scene) !== useEditor.getState().saved;
