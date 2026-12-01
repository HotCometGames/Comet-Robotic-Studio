import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppWindow } from 'lucide-react';
import type { EditorApp } from '../../shared/api';
import { useEditor } from '../store';

export function EditorChooser() {
  const [apps, setApps] = useState<EditorApp[] | null>(null);
  useEffect(() => window.studio?.onEditorChoice(setApps), []);
  if (!apps) return null;
  return <AppChoices apps={apps} close={() => setApps(null)} />;
}
function AppChoices({ apps, close }: { apps: EditorApp[]; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const finish = async (id: string | null) => {
    setBusy(true);
    try {
      await window.studio.selectEditor(id);
      close();
    } catch (error) {
      useEditor.getState().setError(error);
      setBusy(false);
    }
  };
  return createPortal(
    <dialog
      ref={ref}
      className="editor-chooser"
      aria-labelledby="editor-choice-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) void finish(null);
      }}
    >
      <h2 id="editor-choice-title">Open with</h2>
      <p>Choose an app for your scripts and projects.</p>
      <div className="editor-app-list">
        {apps.map((app) => (
          <button
            key={app.id}
            type="button"
            className="editor-app"
            aria-label={app.name}
            aria-pressed={selected === app.id}
            disabled={busy}
            onClick={() => setSelected(app.id)}
            onDoubleClick={() => void finish(app.id)}
          >
            {app.icon ? <img src={app.icon} alt="" /> : <AppWindow size={32} />}
            <span>{app.name}</span>
          </button>
        ))}
        {!apps.length && <p>No supported editors were detected. Choose another app below.</p>}
      </div>
      <button
        className="text-button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            if (await window.studio.browseEditor()) close();
            else setBusy(false);
          } catch (error) {
            useEditor.getState().setError(error);
            setBusy(false);
          }
        }}
      >
        Choose another app…
      </button>
      <p className="editor-choice-note">Your choice will be remembered.</p>
      <div className="script-dialog-actions">
        <button disabled={busy} onClick={() => void finish(null)}>
          Cancel
        </button>
        <button disabled={busy || !selected} onClick={() => void finish(selected)}>
          Use this app
        </button>
      </div>
    </dialog>,
    document.body,
  );
}
