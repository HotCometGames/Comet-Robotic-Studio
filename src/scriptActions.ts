import { useEditor } from './store';
import { applyScriptSources, addScriptAsset } from '../shared/scriptAssets';
import { createControllerScript, EMPTY_SCRIPT } from '../shared/controllerScripts';
import { projectAction } from './projects';
import { clone, parseScene } from '../shared/scene';

let refreshing: Promise<void> | null = null;
export function materializeScriptFiles() {
  const state = useEditor.getState();
  if (state.path)
    void window.studio
      .syncScriptFiles(state.scene, state.path)
      .catch((error) => useEditor.getState().setError(error));
}
export async function reloadScripts() {
  if (refreshing) return refreshing;
  const state = useEditor.getState();
  if (state.status !== 'editing' || !state.path || !state.scene.scripts?.length) return;
  const before = state.scene,
    project = state.path;
  refreshing = (async () => {
    const updates = await window.studio.readScripts(before, project);
    if (useEditor.getState().path !== project || useEditor.getState().scene !== before) return;
    const next = clone(before);
    applyScriptSources(next, updates);
    const validated = parseScene(next);
    state.edit((scene) => Object.assign(scene, validated));
  })();
  try {
    await refreshing;
  } finally {
    refreshing = null;
  }
}
export function createScript(name: string, source = EMPTY_SCRIPT, nodeId?: string) {
  let id = '';
  useEditor.getState().edit((scene) => {
    id = addScriptAsset(scene, name, source, nodeId);
  });
  if (!useEditor.getState().scene.scripts?.some((a) => a.id === id)) return null;
  materializeScriptFiles();
  return id;
}
export function attachScript(nodeId: string, assetId: string) {
  useEditor.getState().edit((scene) => {
    const asset = scene.scripts?.find((s) => s.id === assetId);
    const node = scene.nodes.find((n) => n.id === nodeId);
    if (!node?.module || !asset) return;
    node.module.script = { ...createControllerScript(asset.source), assetId };
  });
}
export async function openScript(id: string) {
  try {
    if (!useEditor.getState().path) await projectAction('save');
    const s = useEditor.getState();
    if (!s.path) return;
    const file = await window.studio.openScript(s.scene, s.path, id);
    if (!file) return;
    useEditor.setState({
      message: `Opened project and ${file} in your code editor. Save there, then return here to reload.`,
    });
  } catch (error) {
    useEditor.getState().setError(error);
  }
}
export async function openCodeProject() {
  try {
    if (!useEditor.getState().path) await projectAction('save');
    const s = useEditor.getState();
    if (!s.path) return;
    const directory = await window.studio.openCodeProject(s.scene, s.path);
    if (!directory) return;
    useEditor.setState({ message: `Opened project folder in your code editor: ${directory}` });
  } catch (error) {
    useEditor.getState().setError(error);
  }
}
