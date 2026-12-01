import type { SceneDocument, PhysicsFrame } from './scene';
import type { ControlCommand } from './robotics';
import type { RobotAsset } from './assets';
export type MenuAction =
  'new' | 'open' | 'save' | 'saveAs' | 'undo' | 'redo' | 'delete' | 'duplicate';
export interface StudioAPI {
  openProject(): Promise<{ path: string; scene: SceneDocument } | null>;
  saveProject(scene: SceneDocument, path: string | null): Promise<string | null>;
  confirmDiscard(): Promise<boolean>;
  compile(scene: SceneDocument): Promise<PhysicsFrame>;
  step(count: number): Promise<PhysicsFrame>;
  reset(): Promise<PhysicsFrame>;
  control(commands: ControlCommand[]): Promise<PhysicsFrame>;
  importAsset(): Promise<RobotAsset | null>;
  exportAsset(asset: RobotAsset): Promise<string | null>;
  backendInfo(): Promise<{ python: string; version: string }>;
  onMenu(callback: (action: MenuAction) => void): () => void;
  onCloseRequested(callback: () => void): () => void;
  closeWindow(): void;
}
