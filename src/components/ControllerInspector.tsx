import { useEditor } from '../store';
import { compileControllerScript, type ControllerScript } from '../../shared/controllerScripts';
import { compatiblePorts, portsFor } from '../../shared/robotics';
import type { SceneNode } from '../../shared/scene';
import { ValueField } from './ModuleInspector';
import { ReloadScriptsButton } from './ScriptAssets';
import { requestNewScript } from '../moduleCreation';
import { openScript, attachScript } from '../scriptActions';

export function ControllerInspector({ node }: { node: SceneNode }) {
  const scene = useEditor((s) => s.scene),
    editing = useEditor((s) => s.status === 'editing');
  const script = node.module!.script;
  const asset = scene.scripts?.find((a) => a.id === script?.assetId);
  const program = script && compileControllerScript(script.source);
  const change = (apply: (script: ControllerScript) => void) => {
    useEditor.getState().edit((draft) => {
      const target = draft.nodes.find((n) => n.id === node.id)!.module!.script!;
      apply(target);
    });
  };
  return (
    <div className="inspector-section controller-script">
      <h4>CONTROLLER SCRIPT</h4>
      <p className="field-hint">
        Edit the .js file in your code editor. Save there and return here to reload. Variables and
        object references are configured below; source is stored in Project assets.
      </p>
      <select
        aria-label="Attached script asset"
        disabled={!editing}
        value={asset?.id ?? ''}
        onChange={(e) => {
          if (e.target.value) attachScript(node.id, e.target.value);
        }}
      >
        <option value="">Choose a project script…</option>
        {scene.scripts?.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}.js
          </option>
        ))}
      </select>
      {asset && (
        <>
          <strong>{asset.name}.js</strong>
          <button disabled={!editing} onClick={() => void openScript(asset.id)}>
            Open in code editor
          </button>
          <ReloadScriptsButton />
        </>
      )}
      {!script && (
        <button disabled={!editing} onClick={requestNewScript}>
          New script…
        </button>
      )}
      {program?.variables.map((v) => (
        <label className="module-property" key={v.name}>
          <span>{v.property.label}</span>
          <ValueField
            label={`Script ${v.name}`}
            property={v.property}
            value={script!.values[v.name]}
            disabled={!editing}
            onCommit={(value) =>
              change((s) => {
                s.values[v.name] = value;
              })
            }
          />
        </label>
      ))}
      {program &&
        [...program.inputs, ...program.outputs].map((port) => {
          const options = scene.nodes
            .filter((n) => n.module && n.id !== node.id)
            .flatMap((n) =>
              portsFor(scene, n)
                .filter((p) =>
                  port.direction === 'input' ? compatiblePorts(p, port) : compatiblePorts(port, p),
                )
                .map((p) => ({
                  endpoint: { moduleId: n.id, portId: p.id },
                  label: `${n.name} → ${p.name}`,
                })),
            );
          return (
            <div className="port-field" key={port.id}>
              <label>
                {port.direction === 'input' ? 'INPUT SOURCE' : 'OUTPUT TARGETS'} · {port.name}
              </label>
              {port.direction === 'input' ? (
                <select
                  aria-label={`Script input ${port.id}`}
                  disabled={!editing}
                  value={script!.inputs[port.id] ? JSON.stringify(script!.inputs[port.id]) : ''}
                  onChange={(e) =>
                    change((s) => {
                      s.inputs[port.id] = e.target.value ? JSON.parse(e.target.value) : null;
                    })
                  }
                >
                  <option value="">Unbound (script default)</option>
                  {options.map((o) => (
                    <option key={JSON.stringify(o.endpoint)} value={JSON.stringify(o.endpoint)}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  {script!.outputs[port.id].map((endpoint, index) => (
                    <div key={JSON.stringify(endpoint)}>
                      <span>
                        {options.find(
                          (o) =>
                            o.endpoint.moduleId === endpoint.moduleId &&
                            o.endpoint.portId === endpoint.portId,
                        )?.label ?? endpoint.moduleId}
                      </span>
                      <button
                        aria-label={`Remove ${port.id} target ${index + 1}`}
                        disabled={!editing}
                        onClick={() =>
                          change((s) => {
                            s.outputs[port.id].splice(index, 1);
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <select
                    aria-label={`Script output ${port.id}`}
                    disabled={!editing}
                    value=""
                    onChange={(e) => {
                      if (e.target.value)
                        change((s) => {
                          s.outputs[port.id].push(JSON.parse(e.target.value));
                        });
                    }}
                  >
                    <option value="">Add target…</option>
                    {options
                      .filter(
                        (o) =>
                          !script!.outputs[port.id].some(
                            (e) =>
                              e.moduleId === o.endpoint.moduleId && e.portId === o.endpoint.portId,
                          ),
                      )
                      .map((o) => (
                        <option key={JSON.stringify(o.endpoint)} value={JSON.stringify(o.endpoint)}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                </>
              )}
            </div>
          );
        })}
      {!!program?.keys.length && (
        <p className="field-hint">
          {program.keys.map((k) => `${k.code}: ${k.label}`).join(' · ')}. Enable keyboard controls
          in the simulation toolbar.
        </p>
      )}
    </div>
  );
}
