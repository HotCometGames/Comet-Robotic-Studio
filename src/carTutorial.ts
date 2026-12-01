import { create } from 'zustand';
import { useEditor, isDirty } from './store';
import { stop } from './simulation';
import { logicalConnections } from '../shared/controllerScripts';
import {
  applyCarBuildStep,
  carBuildStepComplete,
  createCarWorkshop,
  type CarLessonIds,
} from '../shared/carLesson';

export const CAR_LESSON = [
  {
    title: 'Your robot workshop',
    eyebrow: 'SCENE & ASSEMBLY',
    body: 'The ground is a static surface. “My car bot” is an assembly that keeps the robot’s parts together. Drag the viewport to orbit, right-drag to pan, and scroll to zoom.',
    task: 'Find the ground plane and the empty car assembly on the left.',
    tip: 'This lesson is simulation-only. Guided buttons use the regular module library. Use the lesson’s frame button to bring your car back into view.',
  },
  {
    title: 'Give it a chassis',
    eyebrow: 'A RIGID BODY',
    body: 'The chassis is the car’s main body: a simple box, 1.2 × 0.75 × 0.18 metres, starting above the floor.',
    task: 'Add a chassis with a mass of 3 kg.',
    tip: 'To build one yourself later: Asset browser → Robotics modules → Chassis. Dimensions, mass and friction live in the module inspector.',
    action: 'Add car chassis',
  },
  {
    title: 'Put on four wheels',
    eyebrow: 'SHAPES & TRANSFORMS',
    body: 'Four cylinder wheels sit at the corners. Their axles point across the car, along world Y. Each wheel has a diameter of 0.38 m.',
    task: 'Add and position the four wheels.',
    tip: 'A wheel is a real collider, not a motor by itself. In the regular editor, use position and rotation to arrange modules.',
    action: 'Add four wheels',
  },
  {
    title: 'Let the wheels rotate',
    eyebrow: 'PHYSICAL JOINTS',
    body: 'A continuous joint connects each wheel to the chassis while allowing unlimited rotation. Its axis is local Z in the rotated wheel’s frame.',
    task: 'Create four continuous axle joints.',
    tip: 'Hierarchy parenting only organizes transforms. Physical parent/child bodies and joints are a separate system.',
    action: 'Create axle joints',
  },
  {
    title: 'Power the axles',
    eyebrow: 'SIMULATED ACTUATORS',
    body: 'Each rotational motor controls a joint’s speed. The car uses a 12 rad/s command limit and a 5 N·m torque limit.',
    task: 'Add a motor to each axle.',
    tip: 'Select a motor and look at Associated joint. A motor must reference a physical joint before it can move anything.',
    action: 'Add wheel motors',
  },
  {
    title: 'Script the drive signals',
    eyebrow: 'LOGICAL CONNECTIONS',
    body: 'Each controller has a named script asset declaring speed, front/rear motor references, and W/A/S/D keys. Conditions in update(dt) decide what speed to send. Wheel assemblies group each wheel, axle and motor.',
    task: 'Add two controllers and connect their outputs.',
    tip: 'A motor shows its input source read-only. Select its controller to bind references, or open the .js asset in VS Code. Project assets contains both named drive files and reusable prefab assemblies.',
    action: 'Connect drive controllers',
  },
  {
    title: 'Make a real edit',
    eyebrow: 'YOUR TURN',
    body: 'Try the regular inspector. Select Car chassis, find the module’s Mass field and change it from 3 to 4 kg. Press Enter to commit.',
    task: 'Set Module Mass to 4 kg in the inspector.',
    tip: 'This checkpoint checks the actual project value. Undo and redo also work for module property edits.',
  },
  {
    title: 'Compile and simulate',
    eyebrow: 'MUJOCO PHYSICS',
    body: 'Run compiles the bodies, joints, motors and connections into a real physics model. MuJoCo handles the motion; the viewport displays the result.',
    task: 'Click Run in the top simulation toolbar. Let the wheels settle onto the floor.',
    tip: 'You should see four joints and four actuators in the compiled model. Stop always restores your original editor transforms.',
  },
  {
    title: 'Take your first drive',
    eyebrow: 'LIVE CONTROL',
    body: 'Click Enable keyboard controls in the robotics toolbar, then hold W. The scripts read that key and call their motor output references.',
    task: 'Drive the simulated car forward at least 0.15 m.',
    tip: 'Release W to stop commanding motion. Keyboard capture releases on pause, focus loss or text editing. Speed is a script variable in each controller.',
  },
  {
    title: 'Try a turn',
    eyebrow: 'DIFFERENTIAL STEERING',
    body: 'This simple bot turns by driving the wheels on opposite sides at different speeds. No steering rack is needed.',
    task: 'Hold A or D with keyboard controls enabled and let the car rotate.',
    tip: 'A turn is complete only after the car actually changes heading. Release the key when you are happy with it.',
  },
  {
    title: 'Save a reusable car',
    eyebrow: 'PROJECT PREFABS',
    body: 'Stop the simulation, then save the whole car assembly as a prefab. Its bodies, joints, motors and logical connections stay together.',
    task: 'Create a car prefab in the project asset library.',
    tip: 'You can also drag My car bot from the hierarchy into the asset browser. Prefabs are snapshots; editing a copy does not change the original.',
  },
  {
    title: 'Save your project',
    eyebrow: 'KEEP WHAT YOU BUILT',
    body: 'A project prefab is kept in memory until you save the project. Save a .comet file now to keep both the car and its prefab.',
    task: 'Save the project to disk.',
    tip: 'For reuse in a different project, select My car bot and use Export selection to write a .cometasset file.',
  },
] as const;

interface TutorialState {
  visible: boolean;
  intro: boolean;
  minimized: boolean;
  busy: boolean;
  ids: CarLessonIds | null;
  step: number;
  graduated: boolean;
  driveDone: boolean;
  turnDone: boolean;
  driveOrigin: number;
  turnOrigin: number;
}
export const useCarTutorial = create<TutorialState>(() => ({
  visible: false,
  intro: true,
  minimized: false,
  busy: false,
  ids: null,
  step: 0,
  graduated: false,
  driveDone: false,
  turnDone: false,
  driveOrigin: 0,
  turnOrigin: 0,
}));
export function openCarTutorial() {
  const t = useCarTutorial.getState();
  const exists = t.ids && useEditor.getState().scene.nodes.some((n) => n.id === t.ids!.root);
  useCarTutorial.setState({ visible: true, minimized: false, intro: !exists });
}
export async function startCarTutorial() {
  if (useCarTutorial.getState().busy || useEditor.getState().status === 'compiling') return;
  useCarTutorial.setState({ busy: true });
  try {
    if (isDirty() && !(await window.studio.confirmDiscard())) return;
    const { scene, ids } = createCarWorkshop();
    const path = await window.studio.saveProject(scene, null);
    if (!path) return;
    await stop();
    useEditor.getState().load(scene, path);
    useEditor.getState().select(ids.root);
    useCarTutorial.setState({
      visible: true,
      intro: false,
      minimized: false,
      ids,
      step: 0,
      graduated: false,
      driveDone: false,
      turnDone: false,
      driveOrigin: 0,
      turnOrigin: 0,
    });
    focusCarTutorial();
  } catch (error) {
    useEditor.getState().setError(error);
  } finally {
    useCarTutorial.setState({ busy: false });
  }
}
export function buildCarTutorialStep() {
  const t = useCarTutorial.getState();
  if (!t.ids || t.step < 1 || t.step > 5) return;
  const before = useEditor.getState().scene;
  let selected: string | null = null;
  useEditor.getState().edit((scene) => {
    selected = applyCarBuildStep(scene, t.ids!, t.step);
  });
  if (selected && useEditor.getState().scene !== before) {
    useEditor.getState().select(selected);
    focusCarTutorial();
  }
}
export function focusCarTutorial() {
  const id = useCarTutorial.getState().ids?.root;
  if (!id || typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('comet:frame-object', { detail: { id } }));
    }),
  );
}
export function carYaw(quaternion: [number, number, number, number]) {
  const [x, y, z, w] = quaternion;
  return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
}
export function carTutorialCheckpoint(): boolean {
  const t = useCarTutorial.getState(),
    s = useEditor.getState(),
    ids = t.ids;
  if (!ids || !carBuildStepComplete(s.scene, ids, 0)) return false;
  if (t.step <= 5)
    return Array.from({ length: t.step + 1 }, (_, i) => i).every((i) =>
      carBuildStepComplete(s.scene, ids, i),
    );
  if (![1, 2, 3, 4, 5].every((i) => carBuildStepComplete(s.scene, ids, i))) return false;
  if (t.step === 6)
    return s.scene.nodes.find((n) => n.id === ids.chassis)?.module?.values.mass === 4;
  if (t.step === 7)
    return (
      !!s.frame?.transforms.some((p) => p.id === ids.chassis) &&
      s.frame.time > 0 &&
      s.frame.diagnostics?.actuators === 4
    );
  if (t.step === 8) return t.driveDone;
  if (t.step === 9) return t.turnDone;
  const prefab = s.scene.prefabs.find(
    (p) =>
      p.rootId === ids.root &&
      p.robotics?.joints.length === 4 &&
      logicalConnections({ ...s.scene, nodes: p.nodes, robotics: p.robotics }).length === 4,
  );
  if (t.step === 10) return s.status === 'editing' && !!prefab;
  return s.status === 'editing' && !!prefab && !!s.path && !isDirty();
}
export function advanceCarTutorial() {
  if (!carTutorialCheckpoint()) return;
  const t = useCarTutorial.getState(),
    frame = useEditor.getState().frame;
  if (t.step === CAR_LESSON.length - 1) {
    useCarTutorial.setState({ graduated: true });
    return;
  }
  const pose = frame?.transforms.find((p) => p.id === t.ids?.chassis);
  useCarTutorial.setState({
    step: t.step + 1,
    ...(t.step === 7 ? { driveOrigin: pose?.position[0] ?? 0, driveDone: false } : {}),
    ...(t.step === 8 ? { turnOrigin: pose ? carYaw(pose.quaternion) : 0, turnDone: false } : {}),
  });
}
export function observeCarTutorial() {
  const t = useCarTutorial.getState(),
    s = useEditor.getState();
  if (!t.ids || t.intro || !s.frame || !['running', 'paused'].includes(s.status)) return;
  const pose = s.frame.transforms.find((p) => p.id === t.ids!.chassis);
  if (!pose) return;
  if (t.step === 8 && !t.driveDone && pose.position[0] - t.driveOrigin >= 0.15)
    useCarTutorial.setState({ driveDone: true });
  if (t.step === 9 && !t.turnDone) {
    const left = s.frame.readings?.[t.ids.left]?.frontLeftMotor,
      right = s.frame.readings?.[t.ids.right]?.frontRightMotor;
    const delta = carYaw(pose.quaternion) - t.turnOrigin;
    if (
      typeof left === 'number' &&
      typeof right === 'number' &&
      Math.abs(left - right) > 0.1 &&
      Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) > 0.08
    )
      useCarTutorial.setState({ turnDone: true });
  }
}
export async function saveCarTutorialPrefab() {
  const t = useCarTutorial.getState();
  if (!t.ids || useEditor.getState().status === 'compiling') return;
  await stop();
  const s = useEditor.getState();
  s.select(t.ids.root);
  if (!s.scene.prefabs.some((p) => p.rootId === t.ids!.root)) s.savePrefab(t.ids.root);
}
/** Reveal real editor controls rather than duplicating a property editor in the lesson. */
export function revealCarTutorialTarget() {
  const t = useCarTutorial.getState();
  if (!t.ids) return;
  const id =
    t.step === 3 ? t.ids.axles[0] : t.step === 4 || t.step === 5 ? t.ids.motors[0] : t.ids.chassis;
  useEditor.getState().select(id);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const label =
        t.step === 6
          ? 'Module Mass'
          : t.step === 5
            ? 'Connection command'
            : t.step === 4
              ? 'Module Associated joint'
              : null;
      if (label) {
        const input = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
        input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        input?.focus({ preventScroll: true });
      }
    }),
  );
}
