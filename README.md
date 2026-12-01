# Comet Robotic Studio — Phase 3

Current version: **0.3.2** — `release.phase.adjustment`: `0` means unreleased, `3` is the current phase, and the final number tracks fixes/adjustments within the phase. See [AGENTS.md](AGENTS.md) for the versioning rule.

A local-first Electron desktop studio built with React, TypeScript, Three.js and a real headless MuJoCo worker. No cloud services, browser server, or account are needed to run the production application.

The original repository contained only an empty `CometRoboticStudio.MD`; this implementation establishes the initial architecture from the Phase 1 requirements.

Phase 2 adds a modular robotics framework, articulated MuJoCo models, simulated actuators/sensors, typed connections, attachment snapping and portable robot assets. See the [Phase 2 development report](docs/phase2-report.md) for architecture, supported behavior, validation and limitations.

## Project hub

The application starts in the **Project hub**. Create a new project or reopen one from your local project list. **Open existing project** adds older `.comet` projects to the list without scanning your Documents folder.

**New project** opens a dedicated creation screen with **Blank project**, **Empty robotics project**, **Modular rover**, and **Car bot** starters. Choose a name and parent location, then create. Before the editor opens, Studio writes:

```text
<location>/<project-name>/
  <project-name>.comet
  Scripts/
    ...template scripts, when applicable
```

The folder exists immediately, even for blank projects—opening a script is no longer required to establish the project. **Save as…** also places new copies inside their own project folders. Existing folders are never overwritten: if the name is already taken in that location, Studio creates `Name(1)`, then `Name(2)`, and so on, and renames the project document to match.

Return through **Project hub** in the editor or **File → Project hub**. Unsaved changes require confirmation before leaving. The list persists across restarts. The trash button deletes the project from disk: Studio asks for confirmation first, then removes the project folder (its `.comet` document and `Scripts`). Missing projects are marked as unavailable. This hub is local-only and does not require an account.

## First time? Build a car bot

Create or open a project from the hub, then click **Build a car bot** in the robotics toolbar to start the interactive onboarding lesson. Starting a fresh lesson asks where to save its own project folder before replacing the current workspace.

The 12-checkpoint guide creates a real simulation project and teaches:

1. Scene/assembly and viewport basics.
2. A box chassis, four cylinder wheels and their transforms.
3. Continuous axle joints and simulated rotational motors.
4. Logical controller-to-motor connections.
5. Editing a real mass property in the normal inspector.
6. Compiling, driving and differential steering.
7. Saving a robot-aware prefab and a `.comet` project.

Guided buttons add the standard modules in small, undoable steps; editing, movement, steering and saving are checked against actual project/runtime state. The lesson never marks driving complete just because a button was pressed.

Opening the invitation does not change the project. Starting replaces the workspace only after confirmation for unsaved changes. Minimize the guide to experiment, use its **Frame lesson car** button to recover the view, and close it without deleting the car. **Back** reviews instructions rather than undoing changes. Progress is session-local; the built car is normal project data.

A completed example is also generated at `examples/primitive-car.comet`. This onboarding is simulation-only and does not require physical hardware. See `docs/car-onboarding.md` for implementation and validation details.

## Modular rover demonstration

1. Launch the application using the instructions below.
2. In the hub, choose **New project → Modular rover**, choose a name/location and create. You can also open `examples/modular-rover.comet` as an existing project.
3. Click **Run**, then **Enable keyboard controls**. Hold **W/S** to drive and **A/D** to turn; release to stop. These keys are declared in the demo’s scripts, not built-in drive channels.
4. Expand **Sensors — distance, IMU and encoders** and select a named sensor. Scroll to **Logical ports** for live readings. Wheel assemblies group each corner’s wheel, axle and motor. Motor input sources are read-only; select the source controller to edit its references.
5. **Pause**, **Step**, **Reset simulation** and **Stop** are functional. Reset clears live commands and restores the compiled initial state; Stop restores the authored scene.
6. Stop, select the **Rover** assembly and **Export selection** to save a `.cometasset`. Return to the hub and create an **Empty robotics project**, then **Import asset** to insert it with fresh IDs. Importing again creates an independent second robot.

The example uses the same public module definitions, factories and compiler as user-built robots, not special rover physics. Its initial range reading is about 3.07 m. Core physics runs headlessly on the CPU without CUDA or an NVIDIA GPU.

## Assemble a robot

- Create an **Empty robotics project** from the hub, then choose **Robotics modules** in the asset browser. The 18 definitions span structural, joint, actuator, sensor and computing categories.
- Drag a module into the viewport (Z=0.5 m placement plane) or onto a hierarchy item; clicking also instantiates it. Use assemblies to organize complete robots.
- Parenting preserves world size/pose but is **not** a weld. Add a joint module, select **Physical parent body** and **Physical child body**, then **Apply physical joint**. Configure axis, limits and damping. Assign the resulting joint to a motor/servo.
- Toggle **Attachments** to display mount frames. Move near a compatible point and release the gizmo to snap within 0.2 m, or use **Snap & attach** in the inspector. The optional fixed-joint checkbox adds a physical weld between body modules; leave it off when preparing a wheel for a rotational joint.
- Module fields are schema-generated and validated. Dimensions are comma-separated metre vectors; sensor orientation is the ordinary XYZ transform rotation.
- Under **Logical ports**, choose a compatible output for each input. Types, shapes, directions and explicit units are checked. Inputs have one source; outputs may fan out. There is no implicit unit conversion.
- Dropping a computing module into the hierarchy opens a filename popup; confirm to create the object and its `.js` asset together. **Project assets** shows script icons with filenames underneath, alongside prefabs. Click a script to open its project and file in your chosen editor. An **Open with** popup lists detected installed apps with icons and remembers your selection across sessions; change it under **File → Choose code editor…**. Sources live in `<project-name>/Scripts/`, and the editor opens only that project folder—not Documents or another broad parent. See [controller scripting](docs/controller-scripting.md).
- Drag a robot into **Project assets** to retain a prefab of its nodes and internal physical/logical graph alongside the project’s scripts. **Export selection / Import asset** supports cross-project reuse. **Export definition** on a module exports its reusable definition; custom imported definitions appear in the module library.
- Exports with external body/joint references are rejected: export the containing robot assembly instead. Conflicting definition IDs never overwrite project data.

## Launch on Windows

Prerequisites for **development**: Node.js 22.12+ (tested with 24), npm, and 64-bit Python 3.12 available through the Windows `py` launcher.

```powershell
npm ci
npm run setup:physics
npm run dev
```

`setup:physics` creates a local `.venv` and installs MuJoCo. No environment activation is needed. The application launches its own worker automatically. Development uses Vite on loopback only; no separate backend terminal is required.

To run the production build without Vite:

```powershell
npm run build
npm start
```

### Standalone desktop distribution

```powershell
npm run package
```

This freezes Python, MuJoCo and NumPy into a private worker using PyInstaller, then packages Electron into `release/win-unpacked/`. Launch:

```powershell
& ".\release\win-unpacked\Comet Robotic Studio.exe"
```

Distribute the **entire** `win-unpacked` folder, not just the EXE. The packaged application does not need Node, Python, an internet connection, Vite, or a separately running backend. This is an unsigned portable development build, not a signed installer. Windows SmartScreen may warn about unsigned software.

### Other environments / Python override

The source supports macOS/Linux Python paths, but the packaged distribution is currently validated on Windows only. On those systems use Python 3.12 with `python3 -m venv .venv`, then `npm run setup:physics`. For an existing Python environment containing `backend/requirements.txt`:

```powershell
$env:COMET_PYTHON = "C:\path\to\python.exe"
npm start
```

The override takes precedence even in packaged builds. If physics is missing, the editor still opens and displays an actionable error. A restart is required after changing the Python environment. If launching from a tool that exports `ELECTRON_RUN_AS_NODE`, remove that variable first (`Remove-Item Env:ELECTRON_RUN_AS_NODE`).

## Working in the studio

- **File** menu / native menu: New, Open, Save, Save As. Projects are versioned `.comet` JSON files. Unsaved work is guarded when opening, creating or closing a project.
- **Scene explorer**: select objects, toggle visibility, add assemblies, duplicate or delete selections. Drag an object onto any other object to make that object its parent; drag onto the scene name to unparent it. Self/descendant drops are rejected. Deleting/duplicating any parent operates on its entire subtree.
- **Asset browser**: click Box, Sphere, Cylinder, Ground plane or Assembly. New objects are added to the selected assembly, or to the scene root otherwise.
- **Viewport**: left-drag to orbit, right-drag to pan, scroll to zoom. Click geometry to select; click empty space to deselect. `F` focuses the selection.
- **Transform tools**: `W` move, `E` rotate, `R` scale; drag the colored gizmo handles. Move/rotation use world axes; scaling uses local axes. A gizmo drag is one undo transaction. Toggle the magnet for 0.25 m / 15° / 0.1 scale snapping.
- **Inspector**: rename objects, edit local position, Euler XYZ rotation (displayed in degrees), scale, material, visibility, parent object, motion, mass and friction. Numeric edits commit on blur or Enter. Reparenting preserves **world** size, position and rotation by recalculating local values.
- **Hierarchy**: any scene object can be a parent. Parenting, switching parents and unparenting preserve world-space size, dimensions and pose, including its subtree. Local scale is compensated once; subsequent parent scaling still affects children normally. Parenting alone is not a weld: physical joints are configured separately. Deselect to edit the project name.
- **Project assets**: contains scripts and prefab assemblies. Drag a hierarchy object anywhere into the asset browser to save a prefab snapshot of it and all descendants. The scene objects are kept. The browser switches to **Project assets**; click a prefab card to instantiate a fresh, independent copy with new IDs (inside the selected assembly, or at scene root otherwise). Rename a prefab below its preview, or delete it with its trash button. Existing instances are unaffected by library changes.
- **Prefab persistence**: snapshots are embedded in `.comet` projects and participate in history and dirty-state tracking. Save the project to persist them. Legacy primitive prefabs retain local root transforms. Robotics prefabs preserve the extracted root's world pose and include internal definitions, joints, connections and bindings. Both detach the root from its old parent. Use `.cometasset` export/import for cross-project reuse; instances are not live-linked.
- **Resize**: drag the separators beside the explorer/inspector or above the asset browser.
- **History**: Ctrl+Z undo, Ctrl+Shift+Z redo, Ctrl+D duplicate, Delete remove. History covers structural/property edits, is capped at 100 snapshots, and is not persisted. Keyboard shortcuts do not override text input.
- **Simulation**: Run (`Space`), Pause (`Space`), Step (one 0.002 s step), Stop. Stop clears the preview and restores authored transforms. Editing is locked during preview. Saving during simulation saves the authored scene, never transient physics poses.

The initial project contains a ground plane and a 1 kg cube at Z = 2 m. Run to watch the cube fall and rest on the ground.

## Tests

```powershell
npm test
npm run test:physics
npm run test:e2e
```

- **Vitest**: document round trips and validation, history branching, structural transactions, hierarchy duplication/deletion, editing locks.
- **Python unittest**: actual MuJoCo compilation, gravity, collision settling, reset, hierarchical world poses, hidden subtrees, invalid configuration, JSON-lines RPC.
- **Playwright / real Electron**: production renderer and preload, WebGL viewport, inspector edits and undo/redo, nested components, resizable panels, native-dialog-backed project persistence, real Python IPC, run/pause/stop, restoration of authored transforms. Only OS file/confirmation dialogs are substituted; filesystem and physics are real. No browser download is necessary because Electron supplies Chromium.

Development mode can run the same desktop suite with Vite managed automatically:

```powershell
$env:COMET_DEV = "1"
npx playwright test
Remove-Item Env:COMET_DEV
```

The desktop tests save screenshots to `test-results/studio.png` and `test-results/prefabs.png`. They also exercise real hierarchy drags, prefab creation/instantiation and library persistence. To test the **packaged** application with the same suite:

```powershell
$env:COMET_APP_EXECUTABLE = (Resolve-Path ".\release\win-unpacked\Comet Robotic Studio.exe").Path
npx playwright test
Remove-Item Env:COMET_APP_EXECUTABLE
```

## Architecture

```text
shared/scene.ts          Canonical JSON document, factories and boundary validation
shared/api.ts            Narrow, typed preload contract and physics-frame types
src/store.ts             Zustand state, immutable editing transactions, undo/redo
src/projects.ts          Project actions, dirty state and discard protection
src/simulation.ts        Compile/run/pause/step/stop orchestration
src/drag.ts              Internal hierarchy drag payload and source tracking
src/sceneTransforms.ts   Renderer transform adapter, including moving-parent physics poses
src/components/          Scene explorer, inspector, asset library, Three.js adapter
electron/main.ts        Native menus/dialogs, atomic saving, IPC permissions, lifecycle
electron/preload.ts     Sandboxed context bridge; no filesystem/Node in renderer
electron/physics.ts     Worker lifecycle and timeout-protected stdio RPC
backend/server.py       Scene → MJCF compiler, MuJoCo runtime and RPC dispatcher
backend/tests/          Real physics and protocol tests
tests/                  Scene/store unit tests
e2e/                    Production Electron integration test
scripts/python.mjs      Cross-platform Python setup, tests and worker packaging
```

### Scene representation

The document contains a schema version, project name, flat node list, parent IDs, transforms, materials, physical properties, settings and prefabs. Optional `robotics` data adds definitions and separate physical/logical/attachment graphs; instances reference definitions and own their values. Robotics prefabs include their internal graphs. Old Phase 1 files still load. Everything is plain JSON; **neither Three.js nor MuJoCo types enter the canonical model**. See `docs/phase2-report.md` for the complete data flow.

Coordinates are right-handed, Z-up, meters, kilograms, seconds and radians internally. A box is a 1 m cube; spheres have radius 0.5 m; cylinders have radius 0.5 m and height 1 m. Scale multiplies these dimensions. Assemblies contain child transforms.

Rendering is an adapter over the scene document. MuJoCo independently compiles it to MJCF, resolving all parent transforms and flattening individual bodies into world coordinates. Stable scene IDs map worker body names back to frontend objects. Worker quaternions are converted from MuJoCo `wxyz` into frontend `xyzw`. During preview the frontend uses full matrices relative to the parent's displayed world pose, so independently simulated children do not receive their parent's motion twice. Static objects retain their authored world pose.

### Data flow / security

```text
Inspector or gizmo → validated scene transaction → immutable document + history
                                           ├→ Three.js scene graph
                                           ├→ native project save → .comet JSON
                                           └→ compile IPC → private Python process
                                                                  ↓
Renderer pose overlay ← typed preload ← Electron ← JSON frame ← MuJoCo
```

The backend listens on **no network port**. Electron owns one long-lived child process and uses request IDs over stdin/stdout, with timeouts and error propagation. Python reserves stdout for protocol messages. Compilation commits only on success. Physics frames never mutate the authored document.

The renderer uses context isolation, sandboxing, disabled Node integration, a CSP, and a limited preload API. Only paths chosen by native file dialogs are writable. Project input is validated on load and before save/compile; invalid IDs, cycles, missing parents, invalid transforms and unsupported versions are rejected. Saves use a same-directory temporary file followed by rename.

Vite relaxes inline-script CSP **only in development** for React Fast Refresh; the packaged HTML retains the strict script policy. The Python worker explicitly disables MuJoCo rendering: all graphics belong to the frontend, so the worker does not need a GLFW display context.

### Remaining limitations

- Primitive visuals/colliders only: no mesh, texture or URDF import. Mesh references are reserved in the schema but explicitly rejected in this release.
- Legacy primitives remain independent free bodies unless physically joined. Modular robots support tree-structured fixed/revolute/prismatic/continuous joints, not loop closures or multi-DOF joint stacking.
- Joint/sensor/actuator/controller helpers are massless simulation components; structural mass accounts for enclosures. Hidden connected modules are rejected at compile time.
- MuJoCo ground planes are **infinite** collision surfaces although their viewport mesh is finite.
- Nonuniformly scaled spheres compile as ellipsoids. Cylinders require equal world X/Y scale. Sheared transforms (e.g. a rotated child beneath a nonuniformly scaled assembly) are rejected by physics with a useful error.
- If preserving an object's world shape during reparenting would require shear, the operation is rejected without changing the object or history. The current position/rotation/scale model cannot represent arbitrary shear; use uniform parent scale or aligned rotations for that case.
- The simulation is a functional preview, not a hard-real-time scheduler. It requests small batches at approximately 60 Hz; actual playback speed depends on IPC/rendering performance. Step advances exactly one configured timestep.
- No live physics-property editing, simulation-state persistence, baking, velocities/contact inspector, timeline, autosave/recovery or multi-document editing.
- Snapshot undo history and panel sizes are session-local. Assets include primitives, modules, robot-aware project prefabs and portable `.cometasset` files; instances are independent copies, not live-linked prefabs.
- The portable Windows package is unsigned. Cross-platform packaging, GPU compatibility and large-scene performance need further validation.
- The Three.js renderer bundle is currently relatively large; startup code splitting remains a performance task.
- AI training, hardware deployment, marketplace and transferable intelligence are deliberately absent.

## Next milestone

**Simulation fidelity and authoring polish**: independent joint frames/visual limits, closed-loop constraints, contact/solver diagnostics, real-time scheduling and recording/replay; then mesh/URDF import, noise models, migrations/autosave and signed installers. Keep actuator experimentation simulation-only.
