import { useEffect, useState } from 'react';
import { Box, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { useEditor } from '../store';
import { descendantIds, type Vec3 } from '../../shared/scene';
import { ModuleInspector } from './ModuleInspector';

function NumberField({
  value,
  onCommit,
  label,
  min,
  step = 0.1,
}: {
  value: number;
  onCommit: (n: number) => void;
  label: string;
  min?: number;
  step?: number;
}) {
  const [text, setText] = useState(String(Number(value.toFixed(4))));
  useEffect(() => setText(String(Number(value.toFixed(4)))), [value]);
  function commit() {
    const n = Number(text);
    if (text.trim() && Number.isFinite(n) && (min === undefined || n >= min)) onCommit(n);
    else setText(String(Number(value.toFixed(4))));
  }
  return (
    <input
      aria-label={label}
      type="number"
      value={text}
      step={step}
      min={min}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setText(String(value));
          e.currentTarget.blur();
        }
      }}
    />
  );
}
export function Inspector() {
  const scene = useEditor((s) => s.scene);
  const id = useEditor((s) => s.selectedId);
  const status = useEditor((s) => s.status);
  const update = useEditor((s) => s.update);
  const node = scene.nodes.find((n) => n.id === id);
  if (!node)
    return (
      <aside className="inspector panel">
        <div className="panel-heading">
          <SlidersHorizontal size={14} /> Inspector
        </div>
        <div className="empty-state">
          <Box size={32} />
          <h3>Nothing selected</h3>
          <p>
            Select an object in the scene
            <br />
            to edit its properties.
          </p>
        </div>
        <div className="inspector-section">
          <h4>PROJECT</h4>
          <label className="property-row">
            Name
            <input
              aria-label="Project name"
              value={scene.name}
              maxLength={200}
              disabled={status !== 'editing'}
              onChange={(e) => {
                if (e.target.value.trim())
                  useEditor.getState().edit((s) => {
                    s.name = e.target.value;
                  });
              }}
            />
          </label>
          <p className="subtle">
            Gravity {scene.settings.gravity.join(', ')} m/s²
            <br />
            Timestep {scene.settings.timestep} s
          </p>
        </div>
      </aside>
    );
  const excluded = descendantIds(scene, node.id);
  function vectorEdit(key: 'position' | 'rotation' | 'scale', axis: number, value: number) {
    const next = [...node!.transform[key]] as Vec3;
    next[axis] = key === 'rotation' ? (value * Math.PI) / 180 : value;
    update(node!.id, { transform: { ...node!.transform, [key]: next } });
  }
  return (
    <aside className="inspector panel">
      <div className="panel-heading">
        <SlidersHorizontal size={14} /> Inspector <span className="heading-tag">{node.kind}</span>
      </div>
      <fieldset disabled={status !== 'editing'}>
        <div className="object-summary">
          <div className="object-badge">
            <Box size={22} />
          </div>
          <div>
            <input
              aria-label="Object name"
              className="object-name"
              value={node.name}
              maxLength={200}
              onChange={(e) => update(node.id, { name: e.target.value })}
            />
            <span className="subtle">Scene object · {node.kind}</span>
          </div>
        </div>
        <div className="inspector-section">
          <h4>
            <ChevronDown size={13} /> TRANSFORM <span>LOCAL</span>
          </h4>
          {(['position', 'rotation', 'scale'] as const).map((key) => (
            <div className="vector-property" key={key}>
              <label>
                {key[0].toUpperCase() + key.slice(1)}{' '}
                <small>{key === 'rotation' ? '°' : key === 'position' ? 'm' : ''}</small>
              </label>
              <div className="vector-fields">
                {['X', 'Y', 'Z'].map((axis, i) => (
                  <div className={`axis-field axis-${axis.toLowerCase()}`} key={axis}>
                    <span>{axis}</span>
                    <NumberField
                      label={`${key} ${axis}`}
                      value={
                        key === 'rotation'
                          ? (node.transform[key][i] * 180) / Math.PI
                          : node.transform[key][i]
                      }
                      min={key === 'scale' ? 0.001 : undefined}
                      onCommit={(value) => vectorEdit(key, i, value)}
                    />
                  </div>
                ))}
              </div>
            </div>
          ))}
          <button
            className="text-button"
            onClick={() =>
              update(node.id, {
                transform: {
                  position: [0, 0, 0],
                  rotation: [0, 0, 0],
                  scale: node.kind === 'plane' ? [12, 12, 1] : [1, 1, 1],
                },
              })
            }
          >
            Reset transform
          </button>
        </div>
        <div className="inspector-section">
          <h4>
            <ChevronDown size={13} /> OBJECT
          </h4>
          <label className="property-row">
            Parent
            <select
              aria-label="Parent object"
              value={node.parentId ?? ''}
              onChange={(e) => useEditor.getState().reparent(node.id, e.target.value || null)}
            >
              <option value="">Scene root</option>
              {scene.nodes
                .filter((n) => !excluded.has(n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
            </select>
          </label>
          <p className="field-hint">
            Reparenting preserves world size and pose. Local values adjust.
          </p>
          <label className="property-row">
            Visible
            <input
              aria-label="Object visible"
              type="checkbox"
              checked={node.visible}
              onChange={(e) => update(node.id, { visible: e.target.checked })}
            />
          </label>
          {node.kind !== 'group' && (
            <label className="property-row">
              Material
              <input
                aria-label="Material color"
                type="color"
                value={node.color}
                onChange={(e) => update(node.id, { color: e.target.value })}
              />
              <code>{node.color}</code>
            </label>
          )}
        </div>
        {node.kind !== 'group' && !node.module && (
          <div className="inspector-section">
            <h4>
              <ChevronDown size={13} /> RIGID BODY <span>MuJoCo</span>
            </h4>
            <label className="property-row">
              Motion
              <select
                aria-label="Body motion"
                value={node.physics.motion}
                disabled={node.kind === 'plane'}
                onChange={(e) =>
                  update(node.id, {
                    physics: { ...node.physics, motion: e.target.value as 'static' | 'dynamic' },
                  })
                }
              >
                <option value="static">Static</option>
                <option value="dynamic">Dynamic</option>
              </select>
            </label>
            <label className="property-row">
              Mass <small>kg</small>
              <NumberField
                label="Mass"
                value={node.physics.mass}
                min={0.001}
                onCommit={(mass) => update(node.id, { physics: { ...node.physics, mass } })}
              />
            </label>
            <label className="property-row">
              Friction
              <NumberField
                label="Friction"
                value={node.physics.friction}
                min={0}
                onCommit={(friction) => update(node.id, { physics: { ...node.physics, friction } })}
              />
            </label>
          </div>
        )}
      </fieldset>
      {node.module && <ModuleInspector key={node.id} node={node} />}
      {status !== 'editing' && (
        <p className="simulation-note">
          Stop simulation to edit properties.
          <br />
          Saved values remain unchanged during preview.
        </p>
      )}
      <div className="inspector-footer">
        ID <code>{node.id}</code>
      </div>
    </aside>
  );
}
