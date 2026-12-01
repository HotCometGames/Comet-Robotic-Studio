import { useEffect, useState } from 'react';
import { useEditor } from '../store';
import {
  definitionFor,
  compatiblePorts,
  propertyValid,
  definitions,
  isBody,
  type Property,
  type Value,
} from '../../shared/robotics';
import type { SceneNode } from '../../shared/scene';
import {
  applyJoint,
  connectInput,
  updateModule,
  snapModules,
  snapNearest,
  exportAsset,
  sendCommands,
} from '../robotActions';

export function ValueField({
  property,
  value,
  label,
  onCommit,
  disabled = false,
  options = [],
}: {
  property: Property;
  value: Value;
  label: string;
  onCommit: (value: Value) => void;
  disabled?: boolean;
  options?: { id: string; name: string }[];
}) {
  const [text, setText] = useState(Array.isArray(value) ? value.join(', ') : String(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(Array.isArray(value) ? value.join(', ') : String(value));
    setInvalid(false);
  }, [JSON.stringify(value)]);
  const commit = () => {
    const parsed: Value = ['number', 'integer'].includes(property.type)
      ? Number(text)
      : ['vector', 'array'].includes(property.type)
        ? text.split(',').map((x) => Number(x.trim()))
        : text;
    if (
      (text.trim() || ['text', 'reference'].includes(property.type)) &&
      propertyValid(property, parsed)
    ) {
      setInvalid(false);
      onCommit(parsed);
    } else {
      setInvalid(true);
    }
  };
  if (property.type === 'boolean')
    return (
      <input
        aria-label={label}
        disabled={disabled}
        type="checkbox"
        checked={Boolean(value)}
        onChange={(e) => onCommit(e.target.checked)}
      />
    );
  if (property.type === 'enum' || property.type === 'reference')
    return (
      <select
        aria-label={label}
        disabled={disabled}
        value={String(value)}
        onChange={(e) => onCommit(e.target.value)}
      >
        {property.type === 'reference' && <option value="">Not assigned</option>}
        {(property.options?.map((x) => ({ id: x, name: x })) ?? options).map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    );
  const props = {
    'aria-label': label,
    'aria-invalid': invalid,
    disabled,
    value: text,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setText(e.target.value),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
  };
  return property.type === 'text' && label.toLowerCase().includes('expression') ? (
    <textarea {...props} rows={3} />
  ) : (
    <input
      {...props}
      type={['number', 'integer'].includes(property.type) ? 'number' : 'text'}
      min={property.min}
      max={property.max}
      step={property.type === 'integer' ? 1 : 'any'}
      title={property.type === 'vector' ? 'Three comma-separated numbers' : property.description}
    />
  );
}

export function ModuleInspector({ node }: { node: SceneNode }) {
  const scene = useEditor((s) => s.scene),
    status = useEditor((s) => s.status),
    frame = useEditor((s) => s.frame);
  const d = definitionFor(scene, node)!;
  const [parent, setParent] = useState(String(node.module!.values.parentBody ?? ''));
  const [child, setChild] = useState(String(node.module!.values.childBody ?? ''));
  const [sourcePoint, setSourcePoint] = useState(d.attachments[0]?.id ?? '');
  const [target, setTarget] = useState('');
  const [targetPoint, setTargetPoint] = useState('');
  const [fixed, setFixed] = useState(true);
  useEffect(() => {
    setParent(String(node.module!.values.parentBody ?? ''));
    setChild(String(node.module!.values.childBody ?? ''));
  }, [node.id, node.module!.values.parentBody, node.module!.values.childBody]);
  const editing = status === 'editing';
  const bodies = scene.nodes
    .filter((n) => isBody(scene, n))
    .map((n) => ({ id: n.id, name: n.name }));
  const joints = (scene.robotics?.joints ?? []).map((j) => ({
    id: j.id,
    name: scene.nodes.find((n) => n.id === j.moduleId)?.name ?? j.id,
  }));
  const selectedTarget = scene.nodes.find((n) => n.id === target);
  const targetDefinition = selectedTarget && definitionFor(scene, selectedTarget);
  const incoming = scene.robotics?.connections ?? [];
  return (
    <div className="module-inspector" data-testid="module-inspector">
      <div className="inspector-section">
        <h4>
          MODULE{' '}
          <span>
            {d.category} · {d.version}
          </span>
        </h4>
        <p className="field-hint">{d.description}</p>
        <code className="definition-id">{d.id}</code>
        {d.simulation.limitations.map((text) => (
          <p className="module-limitation" key={text}>
            {text}
          </p>
        ))}
        <button className="text-button" onClick={() => void exportAsset(true)}>
          Export definition
        </button>
        {Object.entries(d.properties)
          .filter(
            ([key]) =>
              !(d.simulation.kind === 'joint' && ['parentBody', 'childBody'].includes(key)),
          )
          .map(([key, p]) => (
            <label className="module-property" key={key}>
              <span>
                {p.label}
                {p.unit && <small>{p.unit}</small>}
              </span>
              <ValueField
                label={`Module ${p.label}`}
                property={p}
                value={node.module!.values[key]}
                disabled={!editing}
                options={
                  p.reference === 'body'
                    ? bodies
                    : p.reference === 'joint'
                      ? joints
                      : scene.prefabs.map((a) => ({ id: a.id, name: a.name }))
                }
                onCommit={(value) => updateModule(node.id, key, value)}
              />
            </label>
          ))}
      </div>
      {d.simulation.kind === 'joint' && (
        <div className="inspector-section">
          <h4>
            PHYSICAL JOINT <span>{d.simulation.implementation}</span>
          </h4>
          <label className="module-property">
            <span>Parent body</span>
            <select
              aria-label="Physical parent body"
              value={parent}
              disabled={!editing}
              onChange={(e) => setParent(e.target.value)}
            >
              <option value="">Choose body</option>
              {bodies.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label className="module-property">
            <span>Child body</span>
            <select
              aria-label="Physical child body"
              value={child}
              disabled={!editing}
              onChange={(e) => setChild(e.target.value)}
            >
              <option value="">Choose body</option>
              {bodies
                .filter((b) => b.id !== parent)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="robot-button"
            disabled={!editing || !parent || !child}
            onClick={() => applyJoint(node.id, parent, child)}
          >
            Apply physical joint
          </button>
          <p className="field-hint">
            Separate from explorer parenting. Joint origin is the child body origin; axis is in
            child-local coordinates.
          </p>
        </div>
      )}
      {!!d.attachments.length && (
        <div className="inspector-section">
          <h4>ATTACH & SNAP</h4>
          <label className="module-property">
            <span>Source point</span>
            <select
              aria-label="Source attachment point"
              disabled={!editing}
              value={sourcePoint}
              onChange={(e) => setSourcePoint(e.target.value)}
            >
              {d.attachments.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id} ({p.type})
                </option>
              ))}
            </select>
          </label>
          <label className="module-property">
            <span>Target module</span>
            <select
              aria-label="Attachment target module"
              disabled={!editing}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                const n = scene.nodes.find((n) => n.id === e.target.value);
                setTargetPoint(n ? (definitionFor(scene, n)?.attachments[0]?.id ?? '') : '');
              }}
            >
              <option value="">Choose module</option>
              {scene.nodes
                .filter((n) => n.module && n.id !== node.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
            </select>
          </label>
          {target && (
            <label className="module-property">
              <span>Target point</span>
              <select
                aria-label="Target attachment point"
                disabled={!editing}
                value={targetPoint}
                onChange={(e) => setTargetPoint(e.target.value)}
              >
                {targetDefinition?.attachments.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} ({p.type})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="property-row">
            Add fixed physical joint
            <input
              type="checkbox"
              aria-label="Add fixed attachment joint"
              checked={fixed}
              disabled={!editing}
              onChange={(e) => setFixed(e.target.checked)}
            />
          </label>
          <div className="robot-inline">
            <button
              className="robot-button"
              disabled={!editing || !target || !sourcePoint || !targetPoint}
              onClick={() => snapModules(node.id, sourcePoint, target, targetPoint, fixed)}
            >
              Snap & attach
            </button>
            <button
              className="robot-button"
              disabled={!editing}
              onClick={() => snapNearest(node.id)}
            >
              Snap nearest
            </button>
          </div>
          <p className="field-hint">
            Facing attachment frames align. Near-point snap threshold: 0.2 m. Manual transforms
            remain available.
          </p>
        </div>
      )}
      <div className="inspector-section">
        <h4>
          LOGICAL PORTS <span>{d.ports.length}</span>
        </h4>
        {!d.ports.length && <p className="field-hint">No logical ports on this module.</p>}
        {d.ports.map((port) => {
          const connection = incoming.find(
            (c) => c.to.moduleId === node.id && c.to.portId === port.id,
          );
          const live = frame?.readings?.[node.id]?.[port.id];
          return (
            <div className="port-field" key={port.id}>
              <label>
                {port.direction === 'input' ? 'IN' : 'OUT'} · {port.name}
                <small>
                  {port.dataType}
                  {port.shape.length ? ` [${port.shape.join('×')}]` : ''} ·{' '}
                  {port.unit || 'unitless'} · {port.updateHz} Hz
                </small>
              </label>
              {port.direction === 'input' && (
                <select
                  aria-label={`Connection ${port.name}`}
                  disabled={!editing}
                  value={connection ? JSON.stringify(connection.from) : ''}
                  onChange={(e) =>
                    connectInput(
                      node.id,
                      port.id,
                      e.target.value ? JSON.parse(e.target.value) : null,
                    )
                  }
                >
                  <option value="">Unconnected / manual</option>
                  {scene.nodes
                    .filter((n) => n.module)
                    .flatMap((n) =>
                      (definitionFor(scene, n)?.ports ?? [])
                        .filter((out) => compatiblePorts(out, port))
                        .map((out) => (
                          <option
                            key={`${n.id}/${out.id}`}
                            value={JSON.stringify({ moduleId: n.id, portId: out.id })}
                          >
                            {n.name} → {out.name}
                          </option>
                        )),
                    )}
                </select>
              )}
              {live !== undefined && (
                <output aria-label={`Live ${port.name}`}>
                  {Array.isArray(live)
                    ? live.map((v) => v.toFixed(4)).join(', ')
                    : typeof live === 'number'
                      ? live.toFixed(4)
                      : String(live)}
                </output>
              )}
              {!editing && port.direction === 'input' && !connection && (
                <ValueField
                  label={`Command ${port.name}`}
                  property={
                    {
                      label: port.name,
                      type:
                        port.dataType === 'float'
                          ? 'number'
                          : port.dataType === 'vector'
                            ? 'vector'
                            : port.dataType === 'array'
                              ? 'array'
                              : port.dataType,
                      default: port.default,
                      min: port.min,
                      max: port.max,
                    } as Property
                  }
                  value={live ?? port.default}
                  onCommit={(value) =>
                    void sendCommands([{ moduleId: node.id, portId: port.id, value }])
                  }
                />
              )}
            </div>
          );
        })}
        {d.simulation.kind === 'sensor' && (
          <p className="field-hint">
            Readings update at the configured sampling frequency during simulation. Paused readings
            are held.
          </p>
        )}
      </div>
    </div>
  );
}
