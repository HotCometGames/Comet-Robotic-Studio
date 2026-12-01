import { useEffect, useState } from 'react';
import { Box, Circle, Cylinder, Folder, Layers, Package, Square, Trash2 } from 'lucide-react';
import { useEditor } from '../store';
import type { Prefab, Primitive } from '../../shared/scene';
import { draggedNode, finishNodeDrag, beginModuleDrag } from '../drag';
import { definitions } from '../../shared/robotics';
import { exportAsset, importAsset } from '../robotActions';
import { ScriptAssetCard, ReloadScriptsButton } from './ScriptAssets';
import { requestAddModule as addModule, requestNewScript } from '../moduleCreation';
import { openCodeProject } from '../scriptActions';
const assets = [
  { kind: 'box', label: 'Box', detail: '1 × 1 × 1 m', icon: Box },
  { kind: 'sphere', label: 'Sphere', detail: 'Radius 0.5 m', icon: Circle },
  { kind: 'cylinder', label: 'Cylinder', detail: 'Radius 0.5 · height 1', icon: Cylinder },
  { kind: 'plane', label: 'Ground plane', detail: 'Static surface', icon: Square },
  { kind: 'group', label: 'Assembly', detail: 'Scene container', icon: Layers },
] as const;
function PrefabCard({ prefab, editing }: { prefab: Prefab; editing: boolean }) {
  const [name, setName] = useState(prefab.name);
  useEffect(() => setName(prefab.name), [prefab.name]);
  return (
    <div className="prefab-card" data-prefab-id={prefab.id}>
      <button
        className="asset-card"
        disabled={!editing}
        aria-label={`Instantiate prefab ${prefab.name}`}
        title="Create an independent copy of this prefab"
        onClick={() => useEditor.getState().instantiatePrefab(prefab.id)}
      >
        <div className="asset-preview prefab">
          <Package size={34} strokeWidth={1.2} />
          <span>+</span>
        </div>
        <small>
          {prefab.nodes.length} object{prefab.nodes.length === 1 ? '' : 's'} · snapshot
        </small>
      </button>
      <div className="prefab-card-footer">
        <input
          aria-label={`Prefab name ${prefab.name}`}
          value={name}
          maxLength={200}
          disabled={!editing}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            useEditor.getState().renamePrefab(prefab.id, name);
            setName(name.trim() || prefab.name);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <button
          aria-label={`Delete prefab ${prefab.name}`}
          title="Delete prefab (instances are kept)"
          disabled={!editing}
          onClick={() => useEditor.getState().deletePrefab(prefab.id)}
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}
export function Assets() {
  const editing = useEditor((s) => s.status === 'editing');
  const scene = useEditor((s) => s.scene);
  const [tab, setTab] = useState<'primitives' | 'project' | 'modules'>('primitives');
  const [category, setCategory] = useState('all');
  const [dropTarget, setDropTarget] = useState(false);
  useEffect(() => {
    const clear = () => setDropTarget(false);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, []);
  return (
    <section
      className={`asset-browser panel ${dropTarget ? 'prefab-drop-target' : ''}`}
      aria-label="Asset browser"
      onDragOver={(event) => {
        const id = draggedNode(event.dataTransfer);
        if (!editing || !id || !scene.nodes.some((n) => n.id === id)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        setDropTarget(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        const id = draggedNode(event.dataTransfer);
        setDropTarget(false);
        if (editing && id && useEditor.getState().savePrefab(id)) setTab('project');
        finishNodeDrag();
      }}
    >
      <div className="panel-heading">
        <Folder size={14} /> Asset browser <span className="heading-tag">LOCAL</span>
        {tab === 'project' && (
          <div className="project-asset-tools">
            <button disabled={!editing} onClick={requestNewScript}>
              New script…
            </button>
            <button onClick={() => void openCodeProject()}>Open project in code editor</button>
            <ReloadScriptsButton />
          </div>
        )}
      </div>
      <div className="asset-content">
        <div className="asset-sidebar">
          <span>LIBRARY</span>
          <button className={tab === 'modules' ? 'active' : ''} onClick={() => setTab('modules')}>
            <Package size={14} />
            Robotics modules <small>{definitions(scene).length}</small>
          </button>
          <button
            className={tab === 'primitives' ? 'active' : ''}
            onClick={() => setTab('primitives')}
          >
            <Box size={14} /> Primitives <small>5</small>
          </button>
          <button className={tab === 'project' ? 'active' : ''} onClick={() => setTab('project')}>
            <Package size={14} /> Project assets{' '}
            <small>{scene.prefabs.length + (scene.scripts?.length ?? 0)}</small>
          </button>
        </div>
        <div
          className="asset-cards"
          aria-label={
            tab === 'project'
              ? 'Project assets'
              : tab === 'modules'
                ? 'Robotics modules'
                : 'Primitives'
          }
        >
          {tab === 'primitives' &&
            assets.map(({ kind, label, detail, icon: Icon }) => (
              <button
                className="asset-card"
                key={kind}
                disabled={!editing}
                aria-label={`Add ${label}`}
                onClick={() => useEditor.getState().add(kind as Primitive)}
              >
                <div className={`asset-preview ${kind}`}>
                  <Icon size={34} strokeWidth={1.2} />
                  <span>+</span>
                </div>
                <strong>{label}</strong>
                <small>{detail}</small>
              </button>
            ))}
          {tab === 'project' &&
            scene.prefabs.map((prefab) => (
              <PrefabCard key={prefab.id} prefab={prefab} editing={editing} />
            ))}
          {tab === 'project' && !scene.prefabs.length && !scene.scripts?.length && (
            <div className="prefab-empty">
              <Package size={26} />
              <p>Drag an object from the hierarchy into this browser.</p>
              <span>Its children, transforms, materials and physics properties will be saved.</span>
            </div>
          )}
          {tab === 'project' && (
            <>
              {scene.scripts?.map((asset) => (
                <ScriptAssetCard key={asset.id} asset={asset} />
              ))}
            </>
          )}
          {tab === 'modules' && (
            <div className="module-library">
              <div className="module-library-tools">
                <select
                  aria-label="Module category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {['all', 'structural', 'joint', 'actuator', 'sensor', 'computing'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button onClick={() => void importAsset()} disabled={!editing}>
                  Import asset
                </button>
                <button onClick={() => void exportAsset()}>Export selected assembly</button>
              </div>
              <div className="module-cards">
                {definitions(scene)
                  .filter((d) => category === 'all' || d.category === category)
                  .map((d) => (
                    <button
                      key={d.id}
                      className="module-card"
                      draggable={editing}
                      disabled={!editing}
                      aria-label={`Add module ${d.name}`}
                      title={`${d.description}\n${d.simulation.limitations.join('\n')}`}
                      onDragStart={(e) => beginModuleDrag(e.dataTransfer, d.id)}
                      onDragEnd={finishNodeDrag}
                      onClick={() => addModule(d.id)}
                    >
                      <Package size={24} style={{ color: d.visual.color }} />
                      <strong>{d.name}</strong>
                      <small>
                        {d.category} · {d.version}
                      </small>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {dropTarget && (
        <div className="prefab-drop-hint">
          <Package size={24} />
          <strong>Release to save a project prefab</strong>
          <span>Copies this object and all children. The scene stays unchanged.</span>
        </div>
      )}
    </section>
  );
}
