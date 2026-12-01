import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileCode2 } from 'lucide-react';
import { useScriptCreation } from '../moduleCreation';
import { useEditor } from '../store';
import { addModule } from '../robotActions';
import { createScript, materializeScriptFiles } from '../scriptActions';
import { validScriptName } from '../../shared/scriptAssets';
import {
  EMPTY_SCRIPT,
  MOTOR_SCRIPT,
  SENSOR_SCRIPT,
  drivingScript,
} from '../../shared/controllerScripts';

export function ScriptCreationDialog() {
  const pending = useScriptCreation((s) => s.pending);
  if (!pending) return null;
  return (
    <CreationForm key={`${pending.name}:${pending.renameId ?? pending.definitionId ?? 'new'}`} />
  );
}
function CreationForm() {
  const pending = useScriptCreation((s) => s.pending)!;
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(pending.name),
    [template, setTemplate] = useState('empty'),
    [error, setError] = useState('');
  const close = () => useScriptCreation.setState({ pending: null });
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="script-create-dialog"
      aria-labelledby="script-create-title"
      onCancel={close}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const state = useEditor.getState();
            if (state.scene !== pending.scene || state.status !== 'editing')
              throw new Error('The project changed. Cancel and add the object again.');
            const trimmed = name.trim().replace(/\.js$/i, '');
            if (!validScriptName(trimmed))
              throw new Error(
                'Start with a letter; use letters, numbers, spaces, hyphens or underscores (up to 80 characters).',
              );
            if (
              state.scene.scripts?.some(
                (a) => a.id !== pending.renameId && a.name.toLowerCase() === trimmed.toLowerCase(),
              )
            )
              throw new Error('A file with that name already exists.');
            if (pending.renameId) {
              state.edit((scene) => {
                scene.scripts!.find((a) => a.id === pending.renameId)!.name = trimmed;
              });
              materializeScriptFiles();
            } else {
              const sources: Record<string, string> = {
                empty: EMPTY_SCRIPT,
                motor: MOTOR_SCRIPT,
                sensor: SENSOR_SCRIPT,
                drive: drivingScript().source,
              };
              const id = pending.definitionId
                ? addModule(pending.definitionId, pending.parentId, pending.position, {
                    name: trimmed,
                    source: sources[template],
                  })
                : createScript(trimmed, sources[template]);
              if (!id) throw new Error(useEditor.getState().error ?? 'Could not create script.');
            }
            close();
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <FileCode2 size={30} />
        <h2 id="script-create-title">
          {pending.renameId ? 'Rename script file' : 'Create script file'}
        </h2>
        <p>
          {pending.definitionId
            ? 'Name the script for this computing object. The object and its script file will be added together.'
            : 'The file will appear in Project assets.'}
        </p>
        <label>
          Filename
          <input
            aria-label="Script filename"
            autoFocus
            value={name}
            maxLength={83}
            onChange={(e) => setName(e.target.value)}
          />
          <span>.js</span>
        </label>
        {!pending.renameId && (
          <label>
            Starter
            <select
              aria-label="Script starter"
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            >
              <option value="empty">Empty script</option>
              <option value="motor">Keyboard motor</option>
              <option value="sensor">Sensor condition</option>
              <option value="drive">Differential drive</option>
            </select>
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="script-dialog-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit">{pending.renameId ? 'Rename' : 'Create'}</button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}
