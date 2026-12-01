# Phase 1 validation

This file records the Phase 1 regression baseline. Phase 2 results are in [phase2-report.md](phase2-report.md). With the [car onboarding update](car-onboarding.md), current totals are 47 TypeScript tests, 16 real MuJoCo tests and five desktop tests.

Validated locally on Windows 11 x64 with Node 24.16.0, Electron 45.5.0, Python 3.12.9 and MuJoCo 3.3.7.

## Automated checks

- `npm run build`: strict TypeScript checks, Electron main/preload compilation and Vite production build.
- `npm test`: **26** tests across scene/prefab validation, document history, drag-parenting operations, world-preserving reparenting, prefab snapshots/instantiation, moving-parent preview transforms and asynchronous simulation lifecycle.
- `npm run test:physics`: **6** real MuJoCo tests, including an actual stdio worker subprocess and primitive-object parenting.
- `npm run test:e2e`: **2** real Electron desktop tests against production assets.
- `COMET_DEV=1 npx playwright test`: same suite against Vite/React development assets.
- `COMET_APP_EXECUTABLE=<packaged exe> npx playwright test`: same suite using the frozen Python worker; the test verifies the worker path points to the bundled executable.
- `npm audit`: **0 vulnerabilities** in the installed dependency tree.

The desktop suite covers selection/property editing, one-transaction numeric undo/redo, assembly parenting, move and scale gizmo drags, degree-based rotation edits, panel resizing, disk persistence through real IPC, project creation, and a real simulation roundtrip. It also uses real HTML5 drag gestures to parent a sphere to a box, reject a descendant drop, unparent to the scene root, save a two-object prefab, undo/redo its creation, instantiate it, save/open the project and instantiate the persisted snapshot. Native file dialogs and discard prompts are replaced for unattended execution; the scene model, filesystem, Electron/preload IPC, Python worker and MuJoCo are not mocked.

## Physics expectations

The integration fixture is a 1 kg, 1 m box initially centered at `[0, 0, 2]`, above a ground plane at Z=0. It compiles with gravity `[0, 0, -9.81]` and a 0.002 s timestep. After 1,000 steps (2 s), its center settles within 0.02 m of Z=0.5. Reset returns the body to Z=2. The original document remains unchanged.

A second fixture validates an assembly translated to `[3, 4, 0]` and rotated 90° about Z: a child at local `[1, 0, 2]` compiles at world `[3, 5, 2]`, with the expected XYZW orientation.

## Issues caught and resolved

- Corrected TypeScript's inferred UUID-only factory parameter and the Electron compiled entry path.
- Made Python setup/test commands work without activating a virtual environment on Windows.
- Upgraded Electron and overrode vulnerable transitive minimatch versions; audit is clean.
- Removed inherited `ELECTRON_RUN_AS_NODE` from desktop test launches.
- Disabled MuJoCo backend rendering to avoid a frozen-worker GLFW DLL dependency.
- Restricted React Fast Refresh's inline-script CSP relaxation to Vite development only.
- Corrected a panel separator overlapping the asset browser.
- Prevented gizmo pointer-up events from selecting geometry behind the drag.
- Added generation-based cancellation so late physics frames cannot overwrite a stopped preview.
- Reparenting now compensates local scale/position/rotation using the inverse parent world transform. Regression tests cover nonuniform scale, nested rotated parents, entire subtrees, later parent scaling, unparenting and undo/redo. The desktop drag test verifies a unit child gets local `[0.5, 1/3, 0.25]` under a `[2, 3, 4]` parent and returns to `[1, 1, 1]` when unparented. Unrepresentable shear is rejected atomically rather than distorting geometry.

## Known non-blocking build observations

- Vite reports a renderer chunk-size warning; Three.js startup code splitting is deferred.
- PyInstaller's broad MuJoCo collection reports optional OpenGL/OSMesa/viewer dependency warnings. Runtime rendering is explicitly disabled in the worker; the tested physics path does not use them.
- Electron Builder reports the default icon and absent code signing. The output is an unsigned portable Phase 1 distribution.

Not validated: clean external Windows machines, macOS/Linux distributions, low-end/unsupported GPUs, very large scenes, long-duration stability and real-time guarantees.
