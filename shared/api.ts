import type { SceneDocument, PhysicsFrame } from './scene';
import type { ControlCommand } from './robotics';
import type { RobotAsset } from './assets';
import type { ProjectTemplate } from './projectTemplates';
export interface RecentProject {
  name: string;
  path: string;
  lastOpened: number;
  missing: boolean;
}
export interface OpenProjectResult {
  path: string;
  scene: SceneDocument;
  scriptError?: string;
}
export interface EditorApp {
  id: string;
  name: string;
  icon: string | null;
}
export type MenuAction =
  | 'new'
  | 'hub'
  | 'open'
  | 'save'
  | 'saveAs'
  | 'openCode'
  | 'chooseEditor'
  | 'undo'
  | 'redo'
  | 'delete'
  | 'duplicate';
export interface StudioAPI {
  openProject(recentPath?: string): Promise<OpenProjectResult | null>;
  projectHub(): Promise<{ projects: RecentProject[]; defaultLocation: string }>;
  chooseProjectLocation(): Promise<string | null>;
  createProject(options: {
    name: string;
    template: ProjectTemplate;
    location: string;
  }): Promise<OpenProjectResult>;
  deleteProject(path: string): Promise<boolean>;
  saveProject(scene: SceneDocument, path: string | null): Promise<string | null>;
  openScript(scene: SceneDocument, projectPath: string, assetId: string): Promise<string | null>;
  syncScriptFiles(scene: SceneDocument, projectPath: string): Promise<void>;
  openCodeProject(scene: SceneDocument, projectPath: string): Promise<string | null>;
  chooseCodeEditor(): Promise<boolean>;
  onEditorChoice(callback: (apps: EditorApp[]) => void): () => void;
  selectEditor(id: string | null): Promise<void>;
  browseEditor(): Promise<boolean>;
  readScripts(scene: SceneDocument, projectPath: string): Promise<{ id: string; source: string }[]>;
  confirmDiscard(): Promise<boolean>;
  compile(scene: SceneDocument): Promise<PhysicsFrame>;
  step(count: number): Promise<PhysicsFrame>;
  reset(): Promise<PhysicsFrame>;
  control(commands: ControlCommand[]): Promise<PhysicsFrame>;
  keyboard(codes: string[]): Promise<void>;
  importAsset(): Promise<RobotAsset | null>;
  exportAsset(asset: RobotAsset): Promise<string | null>;
  backendInfo(): Promise<{ python: string; version: string }>;
  onMenu(callback: (action: MenuAction) => void): () => void;
  onCloseRequested(callback: () => void): () => void;
  closeWindow(): void;
}
