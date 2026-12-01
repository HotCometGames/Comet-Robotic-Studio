import type { MenuAction } from '../shared/api';
import { isDirty, useEditor } from './store';
import { reloadScripts, openCodeProject } from './scriptActions';
import { showProjectHub, enterProject } from './workspace';

let busy = false;
export async function projectAction(action: MenuAction) {
  if (busy) return;
  if (action === 'new' || action === 'hub') {
    try {
      await showProjectHub(action === 'new');
    } catch (error) {
      useEditor.getState().setError(error);
    }
    return;
  }
  if (action === 'openCode') {
    await openCodeProject();
    return;
  }
  const s = useEditor.getState();
  if (action === 'chooseEditor') {
    try {
      if (await window.studio.chooseCodeEditor())
        useEditor.setState({ message: 'Default code editor saved.' });
    } catch (error) {
      s.setError(error);
    }
    return;
  }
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
      await reloadScripts();
      const scene = useEditor.getState().scene;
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
      if (action === 'open') {
        const result = await window.studio.openProject();
        if (result) {
          await enterProject(result);
        }
      }
    }
  } catch (e) {
    s.setError(e);
  } finally {
    busy = false;
  }
}
