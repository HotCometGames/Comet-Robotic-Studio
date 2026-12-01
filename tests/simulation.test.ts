import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScene, type PhysicsFrame } from '../shared/scene';
import { useEditor } from '../src/store';
import { pause, play, step, stop } from '../src/simulation';
const frame = (time: number): PhysicsFrame => ({
  time,
  transforms: [{ id: 'body', position: [0, 0, 2 - time], quaternion: [0, 0, 0, 1] }],
});
beforeEach(() => {
  useEditor.getState().load(createScene(), null);
  vi.stubGlobal('window', {
    studio: {
      compile: vi.fn().mockResolvedValue(frame(0)),
      step: vi.fn().mockResolvedValue(frame(0.002)),
    },
  });
});
afterEach(async () => {
  await stop();
  vi.unstubAllGlobals();
});
describe('simulation lifecycle', () => {
  it('steps without mutating authored transforms and clears on stop', async () => {
    await step();
    expect(useEditor.getState().status).toBe('paused');
    expect(useEditor.getState().frame?.time).toBe(0.002);
    expect(useEditor.getState().scene.nodes[1].transform.position[2]).toBe(2);
    expect(useEditor.getState().past).toHaveLength(0);
    await stop();
    expect(useEditor.getState().frame).toBeNull();
    expect(useEditor.getState().status).toBe('editing');
  });
  it('ignores late frames after pause/stop and prevents overlapping batches', async () => {
    let resolve!: (value: PhysicsFrame) => void;
    vi.mocked(window.studio.step).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await play();
    expect(window.studio.step).toHaveBeenCalledTimes(1);
    pause();
    const stopped = stop();
    await play();
    expect(window.studio.step).toHaveBeenCalledTimes(1);
    resolve(frame(0.2));
    await stopped;
    expect(useEditor.getState().frame).toBeNull();
    expect(useEditor.getState().status).toBe('editing');
  });
  it('returns to editing after failed compilation', async () => {
    vi.mocked(window.studio.compile).mockRejectedValue(new Error('Invalid cylinder scale'));
    await play();
    expect(useEditor.getState().status).toBe('editing');
    expect(useEditor.getState().error).toContain('Invalid cylinder scale');
    expect(window.studio.step).not.toHaveBeenCalled();
  });
});
