# Interactive onboarding: primitive car bot

Launch the studio and click **Build a car bot**. The invitation explains that starting opens a new local project, asks users to save existing work, and honors the normal unsaved-change confirmation. Declining the confirmation preserves the workspace.

## Lesson

The guide is a non-blocking card over the viewport with progress indicators, target highlights, checkpoint feedback, Back/Next, minimize/resume, framing and close controls. Its invitation is a keyboard-accessible modal. No tutorial appears automatically over an existing project.

| Step | What it teaches                        | What actually happens / is checked                                                   |
| ---- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| 1    | Scene, ground, assembly, camera basics | New floor and empty car assembly; no complete robot is preloaded                     |
| 2    | Rigid chassis                          | Standard chassis module, 1.2 × 0.75 × 0.18 m, starting at 3 kg                       |
| 3    | Wheels and transforms                  | Four standard wheel modules with their axle directions rotated across the car        |
| 4    | Physical relationships                 | Four continuous joints, each connecting chassis and wheel                            |
| 5    | Actuators                              | Four motors associated with the actual joints; bounded speed/torque                  |
| 6    | Logical signals                        | Left/right computing controllers connected to the four motor inputs                  |
| 7    | Real property editing                  | User changes chassis mass to 4 kg using the normal module inspector                  |
| 8    | Compilation/runtime                    | Actual MuJoCo frame with four actuators and positive simulation time                 |
| 9    | Forward driving                        | Authoritative chassis translation of at least 0.15 m after entering the step         |
| 10   | Differential steering                  | Unequal drive signals plus an actual heading change of over 0.08 rad                 |
| 11   | Reusable robot asset                   | Simulation stopped; project prefab contains four joints and four logical connections |
| 12   | Persistence                            | Actual save path, current document matches saved state, and prefab exists            |

The completed car has 17 scene nodes (including floor and assembly), six physical bodies, four wheel joints and four actuators. It uses exactly the public module definitions/compiler/runtime, without special tutorial physics.

Guided build actions are ordinary validated editor transactions, one per step. They are idempotent: revisiting a step cannot duplicate its parts. Existing module values are not silently overwritten when a part already exists. The user performs the mass edit, driving, turning and disk save in the regular editor. Next remains unavailable until the checkpoint is met.

## Project behavior

- The invitation does not modify a project. Start is explicit and guarded by unsaved-change confirmation.
- Close/minimize does not delete parts, reset the car or discard user edits.
- Back changes the instruction page, not project history; use Undo for edits.
- Reopening resumes the lesson while that workshop remains open.
- Switching projects produces a “Workshop changed” message; it does not overwrite the new project.
- Undoing/removing prerequisites blocks later checkpoints. Back up to the relevant build step to restore missing parts.
- Progress is session-local, not serialized. The car and its prefab are normal serializable project data.
- Simulation and file-dialog errors use the studio's existing error reporting.

## Files

- `shared/carLesson.ts`: engine-neutral staged recipe, fresh instance IDs and build validators.
- `src/carTutorial.ts`: session/progress state, lifecycle guards and real runtime checkpoints.
- `src/components/CarTutorial.tsx`: invitation, tutorial card, highlights and editor-control guidance.
- `src/components/RoboticsBar.tsx`: lesson entry point.
- `src/components/Viewport.tsx`: lesson overlay and mesh-bounded framing adapter; normal F-focus behavior remains unchanged.
- `src/styles.css`: dark/gold lesson styling.
- `scripts/generate-examples.mjs`: generates `examples/primitive-car.comet` using the same recipe, with stable example IDs.
- `tests/carLesson.test.ts`, `e2e/carTutorial.spec.ts`, `backend/tests/test_robotics.py`: logic, desktop walkthrough and real CPU physics tests.

## Validation

- TypeScript suite: **47 tests passed**, including six onboarding tests covering staged/idempotent construction, independent workspaces, unsaved-work protection, actual mass/motion/turn checkpoints and project switching.
- Python suite: **16 real MuJoCo tests passed**, including driving and steering the exact onboarding recipe.
- Desktop suite: **five tests passed**, including the complete lesson: decline discard, start, build, edit mass, run, minimize, drive, turn, create prefab, save and finish.
- The same five desktop tests passed in development mode and against the rebuilt standalone Windows application.
- The other Phase 1/2 editor and robotics tests remain in the suites.

The guide is intentionally a first-run build demo, not a general lesson editor. It adds no arbitrary scripting, cloud service, training system or physical deployment. The inherited primitive-geometry/tree-joint and preview-timing limitations still apply.
