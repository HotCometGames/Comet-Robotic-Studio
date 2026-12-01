# Phase 2 development report — Core Modular Robotics Framework

Subsequent update: the [interactive car onboarding lesson](car-onboarding.md) raises the current passing totals to 47 TypeScript tests, 16 CPU MuJoCo tests and five desktop tests. The counts below record the original Phase 2 milestone.

## Outcome

Implemented reusable module definitions and independently configurable instances, robot assembly, explicit physical joints, typed logical wiring, attachment snapping, a schema-generated inspector, articulated MuJoCo simulation, live sensors/commands, and cross-project robot assets.

The rover uses **the same definitions, instance factories and compiler available to users**. It includes a chassis, four wheel bodies, four continuous joints, four velocity motors, a distance sensor, an IMU, joint position/velocity sensors and two controllers. A ground plane and three obstacles complete the example.

Before changes, all 26 TS tests, six Python tests and two desktop tests passed. See `phase2-baseline.md`. The original editor, dialogs, scene JSON, resizing, world-preserving reparenting, undo/redo, prefab workflow and primitive compiler were retained.

## Implemented systems

### Module definitions and instances

`ModuleDefinition` is plain JSON: unique ID, semantic version, name, description, category, primitive visual, physical metadata, configurable property schemas/defaults, local attachment frames, typed logical ports, simulation implementation metadata, optional scripting interface and capabilities.

`SceneNode.module` holds a definition ID/version and cloned instance values. Instances never mutate a definition or siblings. The optional versioned `SceneDocument.robotics` section contains project-local definitions, physical joint relationships, logical connections and attachment bindings.

The outer project format remains version 1, with an independently versioned robotics section. Older files without that section still load and use the Phase 1 primitive compiler. Older application builds should not open modular projects.

### Functional default library: 18 modules

| Category          | Modules                                          | Simulation behavior                                                                                  |
| ----------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Structural        | Cube, Cylinder, Sphere, Chassis, Structural beam | Rigid bodies, dimensions, mass, friction, static/dynamic motion, analytical collision geometry       |
| Joint             | Fixed, Revolute, Prismatic, Continuous           | Fixed body attachment, limited hinge, limited slide, unlimited hinge                                 |
| Actuator          | Rotational motor, Position-controlled servo      | MuJoCo velocity/position actuators with bounded control and force/torque                             |
| Actuator category | Wheel assembly                                   | Physical cylinder wheel; explicitly requires a separate rotational joint and motor for driven motion |
| Sensor            | Distance sensor                                  | Site rangefinder along local +X, clamped to configured range                                         |
| Sensor            | Joint position, Joint velocity                   | Actual MuJoCo joint coordinate/velocity readings                                                     |
| Sensor            | IMU                                              | Site acceleration, angular velocity and XYZW orientation                                             |
| Computing         | Generic computing controller                     | Sampled affine scalar/array processing; boolean passthrough                                          |
| Computing         | Script-based controller                          | Bounded scalar expression interpreter, not arbitrary user code                                       |

Non-body modules are massless simulation helpers. Their physical metadata says zero mass/no collision; enclosure mass belongs to structural bodies. The legacy node physics fields are not used to simulate these helpers.

### Separate relationship graphs

1. **Structural:** `SceneNode.parentId` controls editor organization and transform inheritance. Reparenting preserves world size/pose. It is not a weld.
2. **Physical:** `robotics.joints` independently connects body IDs. A joint module owns the type, child-local axis, damping and limits. One incoming physical joint per child; cycles are rejected.
3. **Logical:** `robotics.connections` connects output to input endpoints. Direction, type, shape and explicit units must match; outputs may fan out, inputs have one source.

Sensors reference their mounted body or physical joint independently of logical consumers. Actuators reference physical joints. Removing a body/joint cleans relationships and stale references. Surviving unconfigured modules report compile errors until configured or removed.

### Assembly and attachment snapping

Module cards drag into the viewport or hierarchy and can also be clicked. Assemblies organize complete robots, support duplication, and save as reusable assets.

Attachment points have IDs, local positions/orientations, types and accepted counterpart types. Positions adjust with module dimensions and transforms. Toggle **Attachments** to see mount frames. Gizmo release snaps to compatible points within 0.2 m; explicit source/target point selection is available in the inspector. Frames align facing each other. Manual positioning remains available.

The optional fixed-joint checkbox creates a real rigid connection between body modules. Disable it when preparing a wheel for a separate rotational joint. Structural/physical cycles and incompatible points are rejected. Unrepresentable shear is rejected atomically instead of distorting an object.

### Dynamic inspector, ports and live state

Controls are generated from property schemas: numbers, integers, text, booleans, enums, vectors, numeric arrays, and body/joint/asset references. Properties are validated before transactions commit. A generic joint-endpoint editor applies physical relationships transactionally; there is no separate inspector implementation for every module.

Ports include ID, display name, direction, data type, numeric tensor shape, unit, default, optional range and frequency. Supported types: boolean, integer, float, vector and numeric array. Connections persist in projects and assets. There is no implicit numeric promotion or unit conversion.

Sensors hold readings at configured sampling rates. Connections route at the slower endpoint frequency; controllers sample at their output port frequency. Controllers read staged signal snapshots, so feedback is delayed rather than recursively evaluated. Manual input commands apply immediately and hold until changed/reset. Connected inputs must be commanded upstream. MuJoCo control and force/torque limits also apply.

Run/Pause/Step/Reset/Stop are functional. Reset clears commands/sample clocks; Stop removes the runtime overlay and restores the original authored scene. Sensor, joint, controller and actuator readings are visible under **Logical ports**.

### MuJoCo compiler/runtime

The compiler validates schema/properties/graphs, resolves structural world transforms, bakes scale into collider dimensions, builds a separate articulated body tree, and adds actuators, sites and sensors. It creates MJCF and compiles via `mujoco.MjSpec.from_string(...).compile()`. The previous model is preserved if compilation fails.

Fixed relationships are nested bodies without a joint DOF. Moving physical children cannot be static. Root dynamic bodies get free joints. Hinge limits use radians, slide limits use metres; joint axes use child-local coordinates. Coordinates are right-handed, Z-up and SI.

Stable maps relate internal IDs to MuJoCo bodies/joints/actuators/sensors. Frames include authoritative body poses, mounted helper poses, joint coordinates/velocities, logical values and model-count diagnostics. Quaternions convert WXYZ to XYZW. The renderer uses matrices relative to the displayed parent pose, avoiding double-applied parent motion.

The Python process is still private JSON-lines IPC over stdio: no network server, cloud or hardware transport. Headless CPU physics explicitly disables MuJoCo rendering.

### Portable assets

`.cometasset` includes format/version, ID/version, name/description, kind, definition dependencies, root IDs and validated scene/configuration data.

- **Export definition:** import a reusable definition without inserting instances.
- **Export selection:** configured modules, assemblies or complete robots.
- External body/joint references are rejected with instructions to export a containing assembly.
- Import validates dependencies and remaps every node, joint and relationship endpoint transactionally.
- Identical definitions are reused; conflicting IDs/content are rejected, never overwritten.
- Robot-aware project prefabs retain internal relationships/dependencies while preserving the original browser workflow.
- Instances are independent snapshots, not live-linked prefabs.

## Architecture/files

### New files

- `shared/robotics.schema.json`: engine-neutral Draft 7 JSON Schema.
- `shared/robotics.ts`: typed definitions/instances, relationships, ports, property/graph validators.
- `shared/catalog.json`: generated default definitions.
- `shared/validators.ts`: generated static schema validators; no runtime `eval`.
- `shared/robots.ts`: ordinary module/project/rover factories.
- `shared/assets.ts`: asset validation, dependency capture, ID remapping and atomic import.
- `src/robotActions.ts`: module editing, physical/logical relationships, snapping, assets and commands.
- `src/components/ModuleInspector.tsx`: schema-generated editing and live controls.
- `src/components/RoboticsBar.tsx`: project/demo/assets/reset/manual-drive controls.
- `backend/robotics.py`: validation, articulated compiler, expression interpreter and runtime.
- `backend/data/*`: generated schema/catalog for Python and frozen builds.
- `scripts/generate-catalog.mjs`, `scripts/generate-examples.mjs`: shared data/example generation.
- `examples/modular-rover.comet`: openable demonstration project.
- `tests/robotics.test.ts`, `backend/tests/test_robotics.py`, `e2e/robotics.spec.ts`: Phase 2 coverage.

### Significantly extended files

- `shared/scene.ts`, `shared/api.ts`: additive robotics/prefab/live-state contracts.
- `src/store.ts`, `src/sceneTransforms.ts`: graph-aware history, duplication, prefabs, deletion and transform reuse.
- `src/simulation.ts`: reset lifecycle.
- `src/components/{Assets,Explorer,Viewport,Inspector}.tsx`, `src/App.tsx`, `src/styles.css`: module UI and rendering adapter.
- `electron/{main,preload}.ts`: control and native asset import/export IPC.
- `backend/server.py`: dispatch to modular runtime while retaining primitive simulation.
- `backend/requirements.txt`, `scripts/python.mjs`, `package.json`: schema dependency, packaged data, build generation.

Ajv is build-time only. The renderer uses generated validators, preserving Electron's strict CSP instead of enabling `unsafe-eval`. Python consumes the same schema with `jsonschema` plus semantic checks. New definitions must obey a supported implementation contract or deliberately extend compiler/runtime code. The expression controller is a bounded AST interpreter, never `eval`, imports or filesystem access.

## Tests/results

- Baseline before changes: 26 TypeScript, six Python and two Electron tests passed.
- `npm test`: **41 passed**.
- `npm run test:physics`: **15 passed** using real MuJoCo.
- Production Electron suite: **four passed**, including both original editor workflows.
- The same four desktop tests also passed against Vite development mode and the final frozen Windows distribution, including its bundled Python/schema/catalog data.
- Python covers all four joint types, position-servo motion, four-wheel driving, distance/IMU/encoder values, sampling hold, reset, authoritative pose synchronization, invalid graphs/properties/commands, safe expression rejection and all five port data types.
- TypeScript covers all 18 definitions, independent instances, serialization, ports, physical cycles, graph-aware duplication/prefabs, portable definitions/robots, import conflicts, attachment transforms and deletion cleanup.
- Desktop tests actually drag modules, edit mass, apply a joint, wire a controller/motor, send commands, drive the rover, inspect readings, reset and export/import through real IPC/filesystem operations. Only native OS dialogs are substituted for unattended execution.
- Physics tests run with `MUJOCO_GL=disable`; no CUDA or NVIDIA stack is required. The desktop viewport still needs WebGL-capable graphics or software rendering.
- `npm audit`: zero vulnerabilities in the installed dependency tree.

Screenshots: `test-results/rover.png`, `test-results/studio.png`, `test-results/prefabs.png`.

## Launch/demo instructions

```powershell
npm ci
npm run setup:physics
npm run dev
```

Production: `npm run build`, then `npm start`. Portable Windows build: `npm run package`, then launch `release/win-unpacked/Comet Robotic Studio.exe`; keep the whole folder together.

In the project hub, create **Modular rover**, then Run and drive forward. Select a sensor and scroll to Logical ports. Select Rover → Export selection; create an **Empty robotics project** and use Import asset to demonstrate cross-project reuse. The generated `.comet` example can also be opened directly from the hub.

`npm run build` regenerates shared catalog/schema validators and the rover example. Development requires Node 22.12+ and Python 3.12; packaged builds include the Python worker and data.

## Known limitations

- Primitive visuals and analytical colliders only; no mesh/texture/URDF import. Mesh metadata is reserved but rejected explicitly.
- Wheel assembly is a physical wheel component, not a hidden auto-generated joint/motor hierarchy.
- Physical graphs are trees with one joint per child. No loop closures, multi-axis joint stacking or general equality-constraint editor.
- Joint origin is the child body origin. Moving a joint helper does not relocate its pivot; independent joint frames are deferred.
- Sensor/actuator/controller helpers are massless; model enclosure mass/collision with structural bodies.
- Ideal sensors only. No bias/noise/calibration model, cameras, lidar point clouds or contact sensors. Distance uses local +X.
- Script controllers support scalar arithmetic using `input`, `gain`, `offset`, `time`, `pi`, `sin`, `cos`, `abs`, `min`, `max`, `clamp`. No stateful loops, imports, arbitrary Python/JS or full visual programming.
- Custom definitions must match implemented property/port contracts. Import/export works; a dedicated definition-authoring GUI/plugin loader does not exist yet.
- Explicit collision overrides may differ from visible shapes. Cylinders need equal X/Y collision dimensions.
- Sheared/singular/extreme transforms may be rejected. World-preserving reparenting remains intact when representable.
- Preview is not hard-real-time; IPC/rendering affects wall-clock speed. Step advances exactly one configured timestep.
- Asset instances are copies; external references require a containing assembly. No marketplace, registry, downloads or cloud.
- No autosave, full migration framework, signed installer, cross-platform certification, large-scene optimization or long-duration stability certification.
- Vite warns about a large renderer chunk. Ajv's generator warns about the legacy `unicode:false` option: TS metadata length checks count JS code units while Python counts Unicode characters; numeric robotics data is unaffected.

No training, reinforcement learning, physical deployment, online services or general-purpose intelligence was implemented.

## Next milestone

Independent joint frames/visual limits, loop constraints, contact/solver telemetry, real-time scheduling, recording/replay and sensor noise models. Follow with mesh/URDF import, richer definition tools, project migrations/autosave and signed distribution. Keep actuator experimentation simulation-only.

# Historical report

Controller behavior described below predates script-authored I/O. Current computing uses attached scripts and opt-in keyboard capture; see [controller scripting](controller-scripting.md).
