import { createScene } from '../shared/scene';
import type { MenuAction } from '../shared/api';
import { isDirty, useEditor } from './store';
import { stop } from './simulation';

let busy = false;
export async function projectAction(action: MenuAction) {
  if (busy) return;
  const s = useEditor.getState();
  if (['undo', 'redo', 'delete', 'duplicate'].includes(action)) {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    if (action === 'undo') s.undo();
    if (action === 'redo') s.redo();
    if (action === 'delete') s.remove();
    if (action === 'duplicate') s.duplicate();
    return;
  }
  busy = true;
  try {
    if (action === 'save' || action === 'saveAs') {
      const scene = s.scene;
      const path = await window.studio.saveProject(scene, action === 'saveAs' ? null : s.path);
      if (path)
        useEditor.setState({
          path,
          saved: JSON.stringify(scene),
          message: 'Project saved to disk.',
        });
    } else {
      if (isDirty() && !(await window.studio.confirmDiscard())) return;
      if (s.status === 'compiling')
        throw new Error('Wait for compilation before changing projects.');
      if (action === 'new') {
        await stop();
        useEditor.getState().load(createScene(), null);
      }
      if (action === 'open') {
        const result = await window.studio.openProject();
        if (result) {
          await stop();
          useEditor.getState().load(result.scene, result.path);
        }
      }
    }
  } catch (e) {
    s.setError(e);
  } finally {
    busy = false;
  }
}
