import { useState } from 'react';
import { useEditor } from '../store';
import { newRobotProject, importAsset, exportAsset, sendCommands } from '../robotActions';
import { definitionFor } from '../../shared/robotics';
import { resetSimulation } from '../simulation';
import { openCarTutorial } from '../carTutorial';

export function RoboticsBar() {
  const scene = useEditor((s) => s.scene),
    status = useEditor((s) => s.status),
    frame = useEditor((s) => s.frame),
    visible = useEditor((s) => s.attachmentsVisible);
  const [speed, setSpeed] = useState(4);
  const controllers = scene.nodes.filter(
    (n) =>
      n.module &&
      definitionFor(scene, n)?.simulation.kind === 'controller' &&
      ['left', 'right'].includes(String(n.module.values.channel)),
  );
  const drive = (left: number, right: number) =>
    void sendCommands(
      controllers.map((n) => ({
        moduleId: n.id,
        portId: 'input',
        value: n.module!.values.channel === 'left' ? left : right,
      })),
    );
  return (
    <div className="robotics-bar">
      <span className="robotics-label">ROBOTICS</span>
      <button className="car-tutorial-launch" onClick={openCarTutorial}>
        Build a car bot
      </button>
      <button onClick={() => void newRobotProject()}>New robotics project</button>
      <button onClick={() => void newRobotProject(true)}>Rover demo</button>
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
      {!!controllers.length && (
        <div className="manual-drive">
          <span>DRIVE</span>
          <input
            aria-label="Drive speed"
            type="number"
            min={0}
            max={18}
            step={0.5}
            value={speed}
            onChange={(e) => setSpeed(Math.max(0, Math.min(18, Number(e.target.value))))}
          />
          <button disabled={!frame} onClick={() => drive(speed, speed)}>
            Forward
          </button>
          <button disabled={!frame} onClick={() => drive(-speed, -speed)}>
            Reverse
          </button>
          <button disabled={!frame} onClick={() => drive(-speed, speed)}>
            Left
          </button>
          <button disabled={!frame} onClick={() => drive(speed, -speed)}>
            Right
          </button>
          <button disabled={!frame} onClick={() => drive(0, 0)}>
            Brake
          </button>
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
