# Controller scripting

Drag a computing module into the hierarchy (or click its library entry) to open **Create script file**. Enter its filename, optionally choose a starter, and confirm **Create**. The object, its attached script, and the named file asset are created together. **Cancel** creates nothing. This prompt is a modal at creation time, not a form inside the inspector or asset space. In a saved project the `.js` file is written immediately; for an unsaved project it is written on first save.

**Project assets** contains both scripts and reusable prefab assemblies. A script appears only as a script icon with its filename underneath. Click it to open the project and that file in your code editor. Right-click the icon to rename it through a popup. **New script…** opens the same creation popup for standalone files, which can be attached to one or more computing modules with independent bindings.

The first time you open a script or project, an **Open with** popup shows detected installed editors with their application icons—such as VS Code, Visual Studio, Notepad and Notepad++. Select an app and click **Use this app**; no executable search is needed. Studio remembers the choice across sessions. This is a Studio app chooser, not a change to Windows’ system-wide file associations. **Choose another app…** is an optional fallback for editors not detected automatically. Use **File → Choose code editor…** to change the default later.

Project-capable editors such as VS Code receive the project folder and selected script together. Basic text editors such as Notepad open only the selected script; they cannot open an entire project folder.

Create the project from the Phase 3 hub first. Studio immediately writes `MyRobot/MyRobot.comet` and `MyRobot/Scripts/`, before the editor opens. Use **File → Open project in code editor**, the matching toolbar button, or click a script icon. The code editor opens only `MyRobot/`, never all of Documents. Move the whole folder when relocating a project. Legacy loose `.comet` documents can still be opened; **Save as…** makes a new project-folder copy without deleting the original.

Legacy `<project-name>.assets` folders are renamed automatically when the new folder does not exist. If it already exists, only missing known scripts are copied across; existing scripts and the old folder are retained to avoid overwriting work. Portable source snapshots remain inside the project document for export and recovery.

Save the file in VS Code, then return to Studio. Edits reload while in edit mode and before compiling, or click **Reload script files**. Stop a running simulation before reloading; there is no live code replacement during simulation. Invalid syntax or incompatible references leave the working scene intact and report an error. Renaming an asset creates its new filename on the next save/open; the old file is retained rather than deleted.

Bind output targets and input sources in the controller inspector; source code is no longer edited there. One output can drive multiple compatible targets; each input has at most one source. Motors show their source read-only with a link to the controller. Rover/car demos group each corner’s wheel, axle and motor into a named wheel assembly, with separate control and sensor groups. Their scripts declare `frontLeftMotor`, `rearLeftMotor`, `frontRightMotor` and `rearRightMotor`, and document the robot’s +X forward / +Y left convention.

```js
const speed = variable(4, { min: 0, max: 12, label: 'Speed' });
const elapsed = state(0);
const distance = input('float', { unit: 'm', default: 10 });
const motor = output('float', { unit: 'rad/s' });
const forward = key('KeyW', { label: 'Forward' });

function start() {
  elapsed = 0;
}

function update(dt) {
  elapsed += dt;
  if (forward.held() && distance.read() > 0.5) {
    motor.set(speed);
  } else {
    motor.set(0);
  }
}
```

- `variable(default, options)` creates an inspector value. `state(default, options)` creates private persistent state. Reset restores defaults/inspector values.
- `input(type, options)` declares a source reference; `.read()` reads its current value or unbound default.
- `output(type, options)` declares targets; `.set(value)` writes an output. Outputs hold their last value until changed, disabled, or reset—write zero explicitly when a motor should stop.
- Port types: `boolean`, `integer`, `float`, `vector`, `array`. Options: `label`, `unit`, `default`, `shape`, `min`, `max`. Vectors default to shape `[3]`; arrays need a shape. Wiring checks type, direction, shape and unit.
- `key("KeyW", { label: "Forward" })` declares a physical keyboard code. `.held()`, `.pressed()` and `.released()` are supported. Codes include letters, digits, arrows, Space, Enter, and left/right Shift, Control and Alt.
- Click **Enable keyboard controls** while running. Only declared keys are captured. Pause, reset, stop, window blur, hidden document and text-field focus release all held keys. Resume requires enabling capture again.
- `start()` is optional; `update(dt)` is required. `dt` and `time` are seconds. Script update frequency is set on the computing module. Signals propagate with bounded, deterministic staged updates.
- Supported syntax: local declarations, assignment, arithmetic, array indexing, comparisons, `if`/`else`, conditional expressions, and early `return`. Helpers: `min`, `max`, `abs`, `sin`, `cos`, `sqrt`, `clamp`, `affine` (also available through `Math`).
- This is a bounded JavaScript-style interpreter, **not full JavaScript or Unity C#**. No loops, classes, imports, arbitrary object methods, browser/system access, `eval`, or hardware deployment. Syntax/instruction/value budgets bound execution.
- Invalid scripts fail validation; runtime errors pause simulation and clear actuator control. References are saved by module/port ID and remapped with duplicated or imported robots.

Existing built-in channel/gain/expression controllers upgrade to explicit scripts when their project is opened. Projects and assets remain local and simulation-only.
