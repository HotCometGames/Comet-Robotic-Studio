import { useEditor } from './store';
import { releaseKeyboard } from './keyboard';
import { reloadScripts } from './scriptActions';

let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight: Promise<unknown> | null = null;
let stopping = false;

async function compile() {
  await reloadScripts();
  useEditor.setState({ status: 'compiling', error: null });
  try {
    const frame = await window.studio.compile(useEditor.getState().scene);
    useEditor.setState({ frame, status: 'paused', message: 'Scene compiled successfully.' });
  } catch (error) {
    useEditor.setState({ status: 'editing' });
    throw error;
  }
}
async function advance(count: number, token: number) {
  const promise = window.studio.step(count);
  inFlight = promise;
  try {
    const frame = await promise;
    if (token === generation) useEditor.setState({ frame });
  } finally {
    if (inFlight === promise) inFlight = null;
  }
}
function report(error: unknown, token: number) {
  if (token !== generation) return;
  if (useEditor.getState().status !== 'editing') useEditor.setState({ status: 'paused' });
  useEditor.getState().setError(error);
}
export async function play() {
  const s = useEditor.getState();
  if (s.status === 'compiling' || stopping) return;
  if (s.status === 'running') {
    pause();
    return;
  }
  const token = ++generation;
  try {
    // A paused batch may still be completing. Never overlap step requests.
    await inFlight;
    if (token !== generation) return;
    if (useEditor.getState().status === 'editing') await compile();
    useEditor.setState({
      status: 'running',
      message: 'Simulation running • authored scene is unchanged.',
    });
    const tick = async () => {
      if (token !== generation) return;
      try {
        await advance(
          Math.max(1, Math.round(1 / 60 / useEditor.getState().scene.settings.timestep)),
          token,
        );
        if (token === generation) timer = setTimeout(tick, 16);
      } catch (error) {
        report(error, token);
      }
    };
    void tick();
  } catch (error) {
    report(error, token);
  }
}
export function pause() {
  if (useEditor.getState().status === 'compiling') return;
  generation++;
  releaseKeyboard();
  clearTimeout(timer);
  useEditor.setState({ status: 'paused', message: 'Simulation paused.' });
}
export async function step() {
  if (stopping || inFlight || ['running', 'compiling'].includes(useEditor.getState().status))
    return;
  const token = ++generation;
  try {
    if (useEditor.getState().status === 'editing') await compile();
    await advance(1, token);
    if (token === generation) useEditor.setState({ message: 'Advanced one physics step.' });
  } catch (error) {
    report(error, token);
  }
}
export async function stop() {
  if (stopping || useEditor.getState().status === 'compiling') return;
  stopping = true;
  pause();
  try {
    await inFlight;
  } catch {
    /* Always restore the authored scene. */
  }
  useEditor.setState({ status: 'editing', frame: null, message: 'Returned to authored scene.' });
  stopping = false;
}
export async function resetSimulation() {
  const s = useEditor.getState();
  if (stopping || ['editing', 'compiling'].includes(s.status)) return;
  pause();
  const token = generation;
  try {
    await inFlight;
    const frame = await window.studio.reset();
    if (token === generation)
      useEditor.setState({
        frame,
        status: 'paused',
        message: 'Simulation reset. Commands and sensor sample clocks cleared.',
      });
  } catch (error) {
    report(error, token);
  }
}
