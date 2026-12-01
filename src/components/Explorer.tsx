import { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Folder,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEditor } from '../store';
import { canReparent, type SceneNode } from '../../shared/scene';
import { beginNodeDrag, draggedNode, finishNodeDrag, draggedDefinition } from '../drag';
import { addModule } from '../robotActions';

function Row({ node, depth }: { node: SceneNode; depth: number }) {
  const [expanded, setExpanded] = useState(true);
  const [dropTarget, setDropTarget] = useState(false);
  const scene = useEditor((s) => s.scene);
  const selected = useEditor((s) => s.selectedId);
  const editing = useEditor((s) => s.status === 'editing');
  const children = scene.nodes.filter((n) => n.parentId === node.id);
  const Icon = node.kind === 'group' ? Folder : node.kind === 'sphere' ? Circle : Box;
  return (
    <>
      <div
        role="treeitem"
        aria-selected={selected === node.id}
        aria-expanded={children.length || node.kind === 'group' ? expanded : undefined}
        data-node-id={node.id}
        draggable={editing}
        onDragStart={(event) => {
          if (!editing || (event.target as HTMLElement).closest('button')) {
            event.preventDefault();
            return;
          }
          beginNodeDrag(event.dataTransfer, node.id);
          useEditor.getState().select(node.id);
        }}
        onDragEnd={() => {
          finishNodeDrag();
          setDropTarget(false);
        }}
        onDragOver={(event) => {
          if (editing && draggedDefinition(event.dataTransfer)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setDropTarget(true);
            return;
          }
          const id = draggedNode(event.dataTransfer);
          if (!editing || !id || !canReparent(scene, id, node.id)) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'move';
          setDropTarget(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDropTarget(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const id = draggedNode(event.dataTransfer);
          const definition = draggedDefinition(event.dataTransfer);
          setDropTarget(false);
          if (editing && definition) {
            addModule(definition, node.id);
            setExpanded(true);
            finishNodeDrag();
            return;
          }
          if (editing && id && canReparent(scene, id, node.id)) {
            useEditor.getState().reparent(id, node.id);
            setExpanded(true);
          }
          finishNodeDrag();
        }}
        title="Drag onto another object to parent it. Drag into the asset browser to save a prefab."
        className={`tree-row ${selected === node.id ? 'selected' : ''} ${!node.visible ? 'dimmed' : ''} ${dropTarget ? 'drop-target' : ''}`}
        style={{ paddingLeft: 10 + depth * 16 }}
        onClick={() => useEditor.getState().select(node.id)}
      >
        <button
          className="tree-chevron"
          aria-label={`Toggle ${node.name}`}
          onClick={(event) => {
            event.stopPropagation();
            setExpanded(!expanded);
          }}
        >
          {(node.kind === 'group' || children.length > 0) &&
            (expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
        </button>
        <Icon size={15} className={node.kind === 'group' ? 'folder-icon' : 'node-icon'} />
        <span className="tree-name">{node.name}</span>
        {node.physics.motion === 'dynamic' && (
          <span className="dynamic-indicator" title="Dynamic rigid body" />
        )}
        <button
          className="tree-visibility"
          disabled={!editing}
          title={node.visible ? 'Hide object' : 'Show object'}
          aria-label={`${node.visible ? 'Hide' : 'Show'} ${node.name}`}
          onClick={(e) => {
            e.stopPropagation();
            useEditor.getState().update(node.id, { visible: !node.visible });
          }}
        >
          {node.visible ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
      </div>
      {expanded && children.map((child) => <Row key={child.id} node={child} depth={depth + 1} />)}
    </>
  );
}
export function Explorer() {
  const [rootDrop, setRootDrop] = useState(false);
  const scene = useEditor((s) => s.scene);
  const selected = useEditor((s) => s.selectedId);
  const editing = useEditor((s) => s.status === 'editing');
  return (
    <aside className="explorer panel">
      <div className="panel-heading">
        <Layers size={14} /> Scene explorer<span className="heading-tag">{scene.nodes.length}</span>
      </div>
      <div className="explorer-tools">
        <span>HIERARCHY</span>
        <div>
          <button
            aria-label="Add assembly"
            title="Add assembly"
            disabled={!editing}
            onClick={() => useEditor.getState().add('group')}
          >
            <Plus size={15} />
          </button>
          <button
            aria-label="Duplicate object"
            title="Duplicate (Ctrl+D)"
            disabled={!editing || !selected}
            onClick={() => useEditor.getState().duplicate()}
          >
            <Copy size={13} />
          </button>
          <button
            aria-label="Delete object"
            title="Delete selection"
            disabled={!editing || !selected}
            onClick={() => useEditor.getState().remove()}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      <div
        className={`scene-root ${rootDrop ? 'drop-target' : ''}`}
        data-testid="scene-root"
        onClick={() => useEditor.getState().select(null)}
        title="Drop an object here to move it to the scene root"
        onDragOver={(event) => {
          if (editing && draggedDefinition(event.dataTransfer)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
            setRootDrop(true);
            return;
          }
          const id = draggedNode(event.dataTransfer);
          const definition = draggedDefinition(event.dataTransfer);
          if (editing && definition) {
            addModule(definition, null);
            finishNodeDrag();
            return;
          }
          if (editing && id && canReparent(scene, id, null)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            setRootDrop(true);
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setRootDrop(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setRootDrop(false);
          const id = draggedNode(event.dataTransfer);
          if (editing && id) useEditor.getState().reparent(id, null);
          finishNodeDrag();
        }}
      >
        <ChevronDown size={13} />
        <Layers size={15} />
        <span>{scene.name}</span>
      </div>
      <div className="tree" role="tree" aria-label="Scene hierarchy">
        {scene.nodes
          .filter((n) => !n.parentId)
          .map((node) => (
            <Row key={node.id} node={node} depth={1} />
          ))}
      </div>
      <div className="explorer-bottom">
        <div>
          <span className="dot green" />
          LOCAL WORKSPACE
        </div>
        <p>Drag to parent. Drop below to save.</p>
        <span className="subtle">Drop on the scene name to unparent.</span>
      </div>
    </aside>
  );
}
