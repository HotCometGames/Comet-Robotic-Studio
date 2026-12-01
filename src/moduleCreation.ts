import { create } from 'zustand';
import { useEditor } from './store';
import { addModule } from './robotActions';
import { definitions } from '../shared/robotics';
import { uniqueScriptName } from '../shared/scriptAssets';
import type { SceneDocument, Vec3 } from '../shared/scene';

export interface ScriptCreationRequest {
  scene: SceneDocument;
  definitionId?: string;
  parentId?: string | null;
  position?: Vec3;
  renameId?: string;
  name: string;
}
export const useScriptCreation = create<{ pending: ScriptCreationRequest | null }>(() => ({
  pending: null,
}));
export function requestAddModule(definitionId: string, parentId?: string | null, position?: Vec3) {
  const s = useEditor.getState();
  if (s.status !== 'editing' || useScriptCreation.getState().pending) return;
  const definition = definitions(s.scene).find((d) => d.id === definitionId);
  if (definition?.simulation.kind !== 'controller')
    return addModule(definitionId, parentId, position);
  useScriptCreation.setState({
    pending: {
      scene: s.scene,
      definitionId,
      position,
      parentId:
        parentId === undefined
          ? (s.scene.nodes.find((n) => n.id === s.selectedId && n.kind === 'group')?.id ?? null)
          : parentId,
      name: uniqueScriptName(s.scene, 'RobotControl'),
    },
  });
}
export function requestNewScript() {
  const s = useEditor.getState();
  if (s.status === 'editing')
    useScriptCreation.setState({
      pending: { scene: s.scene, name: uniqueScriptName(s.scene, 'RobotControl') },
    });
}
export function requestRenameScript(id: string) {
  const s = useEditor.getState(),
    asset = s.scene.scripts?.find((a) => a.id === id);
  if (asset && s.status === 'editing')
    useScriptCreation.setState({ pending: { scene: s.scene, renameId: id, name: asset.name } });
}
