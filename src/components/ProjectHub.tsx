import { useEffect, useState } from 'react';
import { FolderOpen, Plus, ArrowLeft, Box, Car, CircuitBoard, Trash2, Search } from 'lucide-react';
import { useWorkspace, enterProject } from '../workspace';
import { useEditor } from '../store';
import { projectAction } from '../projects';
import {
  PROJECT_TEMPLATES,
  validProjectName,
  type ProjectTemplate,
} from '../../shared/projectTemplates';
import type { RecentProject } from '../../shared/api';

export function ProjectHub() {
  const view = useWorkspace((s) => s.view);
  const [projects, setProjects] = useState<RecentProject[]>([]);
  const [name, setName] = useState('My Robot');
  const [location, setLocation] = useState('');
  const [template, setTemplate] = useState<ProjectTemplate>('blank');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const refresh = async () => {
    try {
      const info = await window.studio.projectHub();
      setProjects(info.projects);
      setLocation((value) => value || info.defaultLocation);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void refresh();
    document.title = 'Comet Robotic Studio — Project hub';
  }, [view]);
  useEffect(() => {
    const offMenu = window.studio.onMenu((action) => {
      if (action === 'new') useWorkspace.setState({ view: 'create' });
      else if (action === 'hub') useWorkspace.setState({ view: 'hub' });
      else if (action === 'open') void open();
      else if (action === 'chooseEditor') void projectAction(action);
    });
    const offClose = window.studio.onCloseRequested(() => window.studio.closeWindow());
    return () => {
      offMenu();
      offClose();
    };
  }, []);
  const open = async (file?: string) => {
    setBusy(true);
    setError('');
    try {
      const result = await window.studio.openProject(file);
      if (result) await enterProject(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const iconFor = (id: string) =>
    id === 'rover' || id === 'car' ? (
      <Car size={38} />
    ) : id === 'robotics' ? (
      <CircuitBoard size={38} />
    ) : (
      <Box size={38} />
    );
  return (
    <main className="project-hub" data-testid="project-hub">
      <header className="hub-header">
        <div className="hub-logo">C</div>
        <strong>
          COMET <span>ROBOTIC STUDIO</span>
        </strong>
      </header>
      <div className="hub-body">
        {view === 'hub' ? (
          <>
            <div className="hub-title">
              <div>
                <span className="hub-eyebrow">PROJECT HUB</span>
                <h1>Your projects</h1>
              </div>
              <div className="hub-actions">
                <button disabled={busy} onClick={() => void open()}>
                  <FolderOpen size={17} /> Open existing project
                </button>
                <button
                  className="hub-primary"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    useWorkspace.setState({ view: 'create' });
                  }}
                >
                  <Plus size={18} /> New project
                </button>
              </div>
            </div>
            <label className="hub-search">
              <Search size={17} />
              <input
                aria-label="Search projects"
                placeholder="Search projects"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            {error && (
              <p className="hub-error" role="alert">
                {error}
              </p>
            )}
            <div className="hub-project-list">
              {projects
                .filter((p) => `${p.name} ${p.path}`.toLowerCase().includes(search.toLowerCase()))
                .map((project) => (
                  <div className="hub-project-row" key={project.path}>
                    <button
                      className="hub-project-open"
                      aria-label={`Open project ${project.name}`}
                      disabled={busy || project.missing}
                      onClick={() => void open(project.path)}
                    >
                      <div className="hub-project-icon">
                        <FolderOpen size={28} />
                      </div>
                      <span>
                        <strong>{project.name}</strong>
                        <small>{project.path}</small>
                      </span>
                      <span className="hub-project-date">
                        {project.missing
                          ? 'Project not found'
                          : new Date(project.lastOpened).toLocaleDateString()}
                      </span>
                    </button>
                    <button
                      aria-label={`Delete project ${project.name}`}
                      title="Delete this project and its files"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          if (await window.studio.deleteProject(project.path)) {
                            setError('');
                            await refresh();
                          }
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              {!projects.length && (
                <div className="hub-empty">
                  <FolderOpen size={48} />
                  <h2>A home for your robots.</h2>
                  <p>
                    Create your first project, or open an existing .comet project to add it here.
                  </p>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <button
              className="hub-back"
              disabled={busy}
              onClick={() => {
                setError('');
                useWorkspace.setState({ view: 'hub' });
              }}
            >
              <ArrowLeft size={16} /> Back to projects
            </button>
            <span className="hub-eyebrow">NEW PROJECT</span>
            <h1>Choose your starting point</h1>
            <form
              className="hub-create-layout"
              onSubmit={async (e) => {
                e.preventDefault();
                setError('');
                setBusy(true);
                try {
                  const result = await window.studio.createProject({
                    name: name.trim(),
                    template,
                    location,
                  });
                  await enterProject(result);
                  if (result.scene.name !== name.trim())
                    useEditor.setState({
                      message: `A project with that name already exists, so Studio created "${result.scene.name}".`,
                    });
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="hub-template-grid">
                {PROJECT_TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className="hub-template"
                    aria-label={t.name}
                    aria-pressed={template === t.id}
                    disabled={busy}
                    onClick={() => setTemplate(t.id)}
                  >
                    <div className={`hub-template-image ${t.id}`}>{iconFor(t.id)}</div>
                    <small>{t.tag}</small>
                    <strong>{t.name}</strong>
                    <p>{t.description}</p>
                  </button>
                ))}
              </div>
              <div className="hub-create-panel">
                <h2>Project details</h2>
                <label>
                  Project name
                  <input
                    aria-label="Project name"
                    value={name}
                    maxLength={80}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  Location
                  <input aria-label="Project location" value={location} readOnly disabled={busy} />
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      const folder = await window.studio.chooseProjectLocation();
                      if (folder) setLocation(folder);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  <FolderOpen size={16} /> Choose location
                </button>
                <p className="hub-location-preview">
                  Creates{' '}
                  <strong>
                    {name.trim() || 'Project'}/{name.trim() || 'Project'}.comet
                  </strong>{' '}
                  and a Scripts folder. If that name is already taken, Studio adds (1), (2) and so
                  on instead of replacing the existing project.
                </p>
                {error && (
                  <p className="hub-error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="hub-primary"
                  type="submit"
                  disabled={busy || !location || !validProjectName(name.trim())}
                >
                  {busy ? 'Creating project…' : 'Create project'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
