import { create } from 'zustand';
import { useEditor, isDirty } from './store';
import { stop } from './simulation';
import { useCarTutorial } from './carTutorial';
import type { OpenProjectResult } from '../shared/api';

export const useWorkspace = create<{ view: 'hub' | 'create' | 'editor' }>(() => ({ view: 'hub' }));
export async function showProjectHub(create = false) {
  const s = useEditor.getState();
  if (s.status === 'compiling') throw new Error('Wait for compilation before changing projects.');
  if (
    useWorkspace.getState().view === 'editor' &&
    isDirty() &&
    !(await window.studio.confirmDiscard())
  )
    return;
  await stop();
  useCarTutorial.setState({ visible: false });
  useWorkspace.setState({ view: create ? 'create' : 'hub' });
}
export async function enterProject(result: OpenProjectResult) {
  await stop();
  useCarTutorial.setState({ visible: false });
  useEditor.getState().load(result.scene, result.path);
  useEditor
    .getState()
    .select(result.scene.nodes.find((n) => n.id === 'body' || n.id === 'chassis')?.id ?? null);
  if (result.scriptError) useEditor.getState().setError(result.scriptError);
  useWorkspace.setState({ view: 'editor' });
}
