import { useEffect, useState } from 'react';
import { useEditor } from '../store';
import { importAsset, exportAsset } from '../robotActions';
import { projectAction } from '../projects';
import { compileControllerScript } from '../../shared/controllerScripts';
import { captureKeyboard } from '../keyboard';
import { resetSimulation } from '../simulation';
import { openCarTutorial } from '../carTutorial';

export function RoboticsBar() {
  const scene = useEditor((s) => s.scene),
    status = useEditor((s) => s.status),
    frame = useEditor((s) => s.frame),
    visible = useEditor((s) => s.attachmentsVisible);
  const [keyboard, setKeyboard] = useState(false);
  const keys = scene.nodes.flatMap((n) =>
    n.module?.script ? compileControllerScript(n.module.script.source).keys : [],
  );
  const signature = JSON.stringify(keys);
  useEffect(() => {
    if (keyboard && status === 'running') return captureKeyboard(new Set(keys.map((k) => k.code)));
  }, [keyboard, status, signature]);
  useEffect(() => {
    if (status !== 'running') setKeyboard(false);
  }, [status]);
  return (
    <div className="robotics-bar">
      <span className="robotics-label">ROBOTICS</span>
      <button className="car-tutorial-launch" onClick={openCarTutorial}>
        Build a car bot
      </button>
      <button onClick={() => void projectAction('hub')}>Project hub</button>
      <button disabled={status !== 'editing'} onClick={() => void importAsset()}>
        Import asset
      </button>
      <button
        disabled={!scene.nodes.some((n) => n.id === useEditor.getState().selectedId)}
        onClick={() => void exportAsset()}
      >
        Export selection
      </button>
      <label>
        <input
          type="checkbox"
          aria-label="Show attachment points"
          checked={visible}
          onChange={(e) => useEditor.setState({ attachmentsVisible: e.target.checked })}
        />
        Attachments
      </label>
      <button disabled={!frame || status === 'compiling'} onClick={() => void resetSimulation()}>
        Reset simulation
      </button>
      {!!keys.length && (
        <div className="manual-drive">
          <button
            aria-pressed={keyboard}
            disabled={status !== 'running'}
            onClick={(e) => {
              setKeyboard(!keyboard);
              e.currentTarget.blur();
            }}
          >
            {keyboard ? 'Release keyboard' : 'Enable keyboard controls'}
          </button>
          <span title="Defined by controller scripts">
            {[...new Set(keys.map((k) => `${k.code.replace('Key', '')}: ${k.label}`))].join(' · ')}
          </span>
        </div>
      )}
      {frame?.diagnostics && (
        <span className="robot-diagnostics" title={frame.diagnostics.warnings.join('\n')}>
          {frame.diagnostics.bodies} bodies · {frame.diagnostics.joints} joints ·{' '}
          {frame.diagnostics.sensors} sensors
        </span>
      )}
    </div>
  );
}
