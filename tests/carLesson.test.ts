import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyCarBuildStep, carBuildStepComplete, createCarWorkshop } from '../shared/carLesson';
import { clone, parseScene, createScene } from '../shared/scene';
import { useEditor } from '../src/store';
import {
  useCarTutorial,
  startCarTutorial,
  buildCarTutorialStep,
  carTutorialCheckpoint,
  advanceCarTutorial,
  observeCarTutorial,
  openCarTutorial,
} from '../src/carTutorial';

describe('car bot onboarding recipe', () => {
  it('builds a real modular car in five idempotent, serializable stages', () => {
    const { scene, ids } = createCarWorkshop();
    expect(scene.nodes).toHaveLength(2);
    expect(carBuildStepComplete(scene, ids, 0)).toBe(true);
    for (let step = 1; step <= 5; step++) {
      expect(carBuildStepComplete(scene, ids, step)).toBe(false);
      applyCarBuildStep(scene, ids, step);
      expect(carBuildStepComplete(scene, ids, step)).toBe(true);
      const count = scene.nodes.length;
      applyCarBuildStep(scene, ids, step);
      expect(scene.nodes).toHaveLength(count);
      expect(parseScene(scene)).toEqual(scene);
    }
    expect(scene.nodes).toHaveLength(22);
    expect(scene.robotics!.joints).toHaveLength(4);
    expect(logicalConnections(scene)).toHaveLength(4);
    expect(scene.nodes.find((n) => n.id === ids.chassis)!.module!.values.mass).toBe(3);
  });
  it('rejects out-of-order building and gives separate workshops independent IDs', () => {
    const a = createCarWorkshop(),
      b = createCarWorkshop();
    expect(a.ids.root).not.toBe(b.ids.root);
    expect(() => applyCarBuildStep(a.scene, a.ids, 3)).toThrow('previous');
  });
});
describe('onboarding progress checks and project protection', () => {
  beforeEach(() => {
    useEditor.getState().load(createScene(), null);
    useCarTutorial.setState({
      visible: false,
      intro: true,
      minimized: false,
      busy: false,
      ids: null,
      step: 0,
      graduated: false,
      driveDone: false,
      turnDone: false,
    });
  });
  it('only opens an invitation until the user starts the lesson', () => {
    const before = clone(useEditor.getState().scene);
    openCarTutorial();
    expect(useCarTutorial.getState().intro).toBe(true);
    expect(useEditor.getState().scene).toEqual(before);
  });
  it('does not replace unsaved work when the discard prompt is declined', async () => {
    useEditor.getState().add('sphere');
    const before = clone(useEditor.getState().scene);
    vi.stubGlobal('window', { studio: { confirmDiscard: vi.fn().mockResolvedValue(false) } });
    try {
      await startCarTutorial();
      expect(useEditor.getState().scene).toEqual(before);
      expect(useCarTutorial.getState().ids).toBeNull();
      expect(useCarTutorial.getState().busy).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('checks real property edits, motion and turns rather than button presses', () => {
    const { scene, ids } = createCarWorkshop();
    useEditor.getState().load(scene, null);
    useCarTutorial.setState({ ids, intro: false, step: 1 });
    for (let step = 1; step <= 5; step++) {
      useCarTutorial.setState({ step });
      buildCarTutorialStep();
      expect(carTutorialCheckpoint()).toBe(true);
    }
    useCarTutorial.setState({ step: 6 });
    expect(carTutorialCheckpoint()).toBe(false);
    useEditor.getState().edit((s) => {
      s.nodes.find((n) => n.id === ids.chassis)!.module!.values.mass = 4;
    });
    expect(carTutorialCheckpoint()).toBe(true);
    advanceCarTutorial();
    expect(useCarTutorial.getState().step).toBe(7);
    const frame = {
      time: 0.2,
      transforms: [
        {
          id: ids.chassis,
          position: [0, 0, 0.31] as [number, number, number],
          quaternion: [0, 0, 0, 1] as [number, number, number, number],
        },
      ],
      diagnostics: { bodies: 6, joints: 4, actuators: 4, sensors: 0, warnings: [] },
    };
    useEditor.setState({ status: 'running', frame });
    advanceCarTutorial();
    expect(useCarTutorial.getState().step).toBe(8);
    observeCarTutorial();
    expect(carTutorialCheckpoint()).toBe(false);
    useEditor.setState({
      frame: {
        ...frame,
        time: 0.5,
        transforms: [{ ...frame.transforms[0], position: [0.2, 0, 0.31] }],
      },
    });
    observeCarTutorial();
    expect(carTutorialCheckpoint()).toBe(true);
    advanceCarTutorial();
    useEditor.setState({
      frame: {
        ...frame,
        time: 0.8,
        readings: { [ids.left]: { frontLeftMotor: -4 }, [ids.right]: { frontRightMotor: 4 } },
        transforms: [{ ...frame.transforms[0], quaternion: [0, 0, Math.sin(0.1), Math.cos(0.1)] }],
      },
    });
    observeCarTutorial();
    expect(carTutorialCheckpoint()).toBe(true);
  });
  it('does not skip incomplete steps and handles switching to a different project', () => {
    const { scene, ids } = createCarWorkshop();
    useEditor.getState().load(scene, null);
    useCarTutorial.setState({ ids, intro: false, step: 4 });
    advanceCarTutorial();
    expect(useCarTutorial.getState().step).toBe(4);
    useEditor.getState().load(createScene(), null);
    expect(carTutorialCheckpoint()).toBe(false);
    openCarTutorial();
    expect(useCarTutorial.getState().intro).toBe(true);
  });
});
import { logicalConnections } from '../shared/controllerScripts';
