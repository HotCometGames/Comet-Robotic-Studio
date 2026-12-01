import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  Box,
  ChevronDown,
  FilePlus2,
  FolderOpen,
  MousePointer2,
  Move3D,
  Pause,
  Play,
  Redo2,
  Rotate3D,
  Save,
  Scaling,
  SkipForward,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useEditor, isDirty } from './store';
import { projectAction } from './projects';
import { pause, play, step, stop } from './simulation';
import { Viewport } from './components/Viewport';
import { Explorer } from './components/Explorer';
import { Inspector } from './components/Inspector';
import { Assets } from './components/Assets';
import { RoboticsBar } from './components/RoboticsBar';
import { reloadScripts } from './scriptActions';
import { ScriptCreationDialog } from './components/ScriptCreationDialog';
import { EditorChooser } from './components/EditorChooser';
import { ProjectHub } from './components/ProjectHub';
import { useWorkspace } from './workspace';

function Divider({ axis, onResize }: { axis: 'x' | 'y'; onResize: (delta: number) => void }) {
  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      className={`divider divider-${axis}`}
      onPointerDown={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        element.setPointerCapture(event.pointerId);
        let previous = axis === 'x' ? event.clientX : event.clientY;
        const move = (e: PointerEvent) => {
          const current = axis === 'x' ? e.clientX : e.clientY;
          onResize(current - previous);
          previous = current;
        };
        const end = () => {
          element.removeEventListener('pointermove', move);
          element.removeEventListener('pointerup', end);
          element.removeEventListener('pointercancel', end);
        };
        element.addEventListener('pointermove', move);
        element.addEventListener('pointerup', end);
        element.addEventListener('pointercancel', end);
      }}
    />
  );
}
export function App() {
  const view = useWorkspace((s) => s.view);
  return (
    <>
      <EditorChooser />
      {view === 'editor' ? <EditorApp /> : <ProjectHub />}
    </>
  );
}
function EditorApp() {
  const s = useEditor();
  const [left, setLeft] = useState(235);
  const [right, setRight] = useState(290);
  const [bottom, setBottom] = useState(216);
  const [menu, setMenu] = useState<'file' | 'edit' | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(s.scene) !== s.saved;
  useEffect(() => {
    if (!window.studio) {
      s.setError('Launch this application through Electron using npm run dev or npm start.');
      return;
    }
    const unsubscribe = window.studio.onMenu((action) => void projectAction(action));
    let closing = false;
    const offClose = window.studio.onCloseRequested(async () => {
      if (closing) return;
      closing = true;
      try {
        if (!isDirty() || (await window.studio.confirmDiscard())) window.studio.closeWindow();
      } finally {
        closing = false;
      }
    });
    window.studio
      .backendInfo()
      .then((info) => useEditor.setState({ backend: `MuJoCo ${info.version}` }))
      .catch((error) => {
        useEditor.setState({ backend: 'Python unavailable' });
        useEditor.getState().setError(error);
      });
    const keydown = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (e.key === 'Delete') useEditor.getState().remove();
      if (e.key.toLowerCase() === 'w') useEditor.getState().setMode('translate');
      if (e.key.toLowerCase() === 'e') useEditor.getState().setMode('rotate');
      if (e.key.toLowerCase() === 'r') useEditor.getState().setMode('scale');
      if (e.code === 'Space') {
        e.preventDefault();
        void play();
      }
      if (e.key === 'Escape') {
        if (useEditor.getState().status === 'running') pause();
        else useEditor.getState().select(null);
      }
    };
    window.addEventListener('keydown', keydown);
    const refreshScripts = () => {
      void reloadScripts().catch((error) => useEditor.getState().setError(error));
    };
    window.addEventListener('focus', refreshScripts);
    return () => {
      unsubscribe();
      offClose();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('focus', refreshScripts);
    };
  }, []);
  useEffect(() => {
    const click = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', click);
    return () => window.removeEventListener('pointerdown', click);
  }, []);
  useEffect(() => {
    document.title = `${dirty ? '● ' : ''}${s.scene.name} — Comet Robotic Studio`;
  }, [dirty, s.scene.name]);
  const editing = s.status === 'editing';
  const runMenu = (action: Parameters<typeof projectAction>[0]) => {
    setMenu(null);
    void projectAction(action);
  };
  return (
    <div className="studio" data-backend-ready={s.backend.startsWith('MuJoCo')}>
      <ScriptCreationDialog />
      <header className="menubar">
        <div className="brand">
          <div className="brand-mark">
            C<span />
          </div>
          <strong>
            COMET<span>ROBOTIC STUDIO</span>
          </strong>
        </div>
        <div className="menus" ref={menuRef}>
          <div>
            <button
              className={menu === 'file' ? 'active' : ''}
              onClick={() => setMenu(menu === 'file' ? null : 'file')}
            >
              File
            </button>
            {menu === 'file' && (
              <div className="dropdown">
                <button onClick={() => runMenu('new')}>
                  <FilePlus2 size={14} />
                  New project<kbd>Ctrl N</kbd>
                </button>
                <button onClick={() => runMenu('hub')}>
                  <FolderOpen size={14} /> Project hub
                </button>
                <button onClick={() => runMenu('open')}>
                  <FolderOpen size={14} />
                  Open project…<kbd>Ctrl O</kbd>
                </button>
                <hr />
                <button onClick={() => runMenu('save')}>
                  <Save size={14} />
                  Save<kbd>Ctrl S</kbd>
                </button>
                <button onClick={() => runMenu('saveAs')}>
                  <ArrowDownToLine size={14} />
                  Save as…<kbd>Ctrl ⇧ S</kbd>
                </button>
                <hr />
                <button onClick={() => runMenu('openCode')}>
                  <FolderOpen size={14} /> Open project in code editor
                </button>
                <button onClick={() => runMenu('chooseEditor')}>Choose code editor…</button>
              </div>
            )}
          </div>
          <div>
            <button
              className={menu === 'edit' ? 'active' : ''}
              onClick={() => setMenu(menu === 'edit' ? null : 'edit')}
            >
              Edit
            </button>
            {menu === 'edit' && (
              <div className="dropdown">
                <button disabled={!editing || !s.past.length} onClick={() => runMenu('undo')}>
                  Undo<kbd>Ctrl Z</kbd>
                </button>
                <button disabled={!editing || !s.future.length} onClick={() => runMenu('redo')}>
                  Redo<kbd>Ctrl ⇧ Z</kbd>
                </button>
                <hr />
                <button disabled={!editing || !s.selectedId} onClick={() => runMenu('duplicate')}>
                  Duplicate<kbd>Ctrl D</kbd>
                </button>
                <button disabled={!editing || !s.selectedId} onClick={() => runMenu('delete')}>
                  Delete<kbd>Del</kbd>
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="project-title">
          <span className={dirty ? 'unsaved-dot' : 'saved-dot'} />
          {s.scene.name}
          <ChevronDown size={12} />
        </div>
        <button className="save-button" aria-label="Save project" onClick={() => runMenu('save')}>
          <Save size={14} />
          Save project
        </button>
      </header>
      <div className="toolbar">
        <div className="tool-group">
          <MousePointer2 size={16} className="muted selection-icon" />
          {(
            [
              { mode: 'translate', label: 'Move', key: 'W', icon: Move3D },
              { mode: 'rotate', label: 'Rotate', key: 'E', icon: Rotate3D },
              { mode: 'scale', label: 'Scale', key: 'R', icon: Scaling },
            ] as const
          ).map(({ mode, label, key, icon: Icon }) => (
            <button
              aria-label={label}
              disabled={!editing}
              key={mode}
              className={`transform-tool ${s.mode === mode ? 'active' : ''}`}
              onClick={() => s.setMode(mode)}
              title={`${label} (${key})`}
            >
              <Icon size={17} />
              <span>{label}</span>
              <kbd>{key}</kbd>
            </button>
          ))}
        </div>
        <div className="simulation-tools">
          <span className="toolbar-label">SIMULATION</span>
          <button
            aria-label={s.status === 'running' ? 'Pause simulation' : 'Run simulation'}
            className={`play-button ${s.status === 'running' ? 'playing' : ''}`}
            disabled={s.status === 'compiling'}
            onClick={() => void play()}
          >
            {s.status === 'running' ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            <span>
              {s.status === 'running' ? 'Pause' : s.status === 'compiling' ? 'Compiling…' : 'Run'}
            </span>
          </button>
          <button
            aria-label="Step simulation"
            title="Advance one physics step"
            disabled={s.status === 'running' || s.status === 'compiling'}
            onClick={() => void step()}
          >
            <SkipForward size={17} />
          </button>
          <button
            aria-label="Stop simulation"
            title="Stop and restore authored transforms"
            disabled={editing || s.status === 'compiling'}
            onClick={() => void stop()}
          >
            <Square size={14} />
          </button>
          <span className="simulation-time" data-testid="simulation-time">
            {(s.frame?.time ?? 0).toFixed(3)}
            <small>s</small>
          </span>
        </div>
        <div className="history-tools">
          <button
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!editing || !s.past.length}
            onClick={s.undo}
          >
            <Undo2 size={17} />
          </button>
          <button
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!editing || !s.future.length}
            onClick={s.redo}
          >
            <Redo2 size={17} />
          </button>
        </div>
      </div>
      {s.error && (
        <div className="error-banner" role="alert">
          <Activity size={16} />
          <span>{s.error}</span>
          <button aria-label="Dismiss error" onClick={() => useEditor.setState({ error: null })}>
            <X size={16} />
          </button>
        </div>
      )}
      <RoboticsBar />
      <main
        className="workspace"
        style={{
          gridTemplateColumns: `${left}px 5px minmax(300px, 1fr) 5px ${right}px`,
          gridTemplateRows: `minmax(280px, 1fr) 5px ${bottom}px`,
        }}
      >
        <div className="explorer-slot">
          <Explorer />
        </div>
        <div className="left-divider">
          <Divider axis="x" onResize={(d) => setLeft((n) => Math.max(180, Math.min(340, n + d)))} />
        </div>
        <div className="viewport-slot">
          <Viewport />
        </div>
        <div className="right-divider">
          <Divider
            axis="x"
            onResize={(d) => setRight((n) => Math.max(260, Math.min(400, n - d)))}
          />
        </div>
        <div className="inspector-slot">
          <Inspector />
        </div>
        <div className="bottom-divider">
          <Divider
            axis="y"
            onResize={(d) =>
              setBottom((n) => Math.max(155, Math.min(window.innerHeight - 450, n - d)))
            }
          />
        </div>
        <div className="asset-slot">
          <Assets />
        </div>
      </main>
      <footer className="statusbar">
        <span className="status-message">{s.message}</span>
        <span className="status-right">
          <Box size={12} />
          {s.scene.nodes.filter((n) => n.kind !== 'group').length} objects
          <span className="status-divider" />
          {dirty ? 'Unsaved changes' : s.path ? 'All changes saved' : 'Not saved to disk'}
          <span className="local-label">LOCAL</span>
        </span>
      </footer>
    </div>
  );
}
