# Worker protocol

One JSON object per line on stdin and stdout. No HTTP endpoint, websocket, or shell execution. Electron spawns the worker directly.

```json
{"id":1,"method":"info","params":{}}
{"id":1,"result":{"version":"3.3.7"}}
```

Methods:

| Method    | Parameters                 | Result                                            |
| --------- | -------------------------- | ------------------------------------------------- |
| `info`    | `{}`                       | `{version}`                                       |
| `compile` | `{scene: SceneDocument}`   | `PhysicsFrame` at time zero                       |
| `step`    | `{count: integer 1..1000}` | `PhysicsFrame` after exactly count substeps       |
| `reset`   | `{}`                       | `PhysicsFrame` restored to compiled initial state |

`control` additionally accepts `{commands: [{moduleId, portId, value}]}` and returns a modular `PhysicsFrame`. Compile a robot first. Batches are limited to 1,000 validated input commands; output ports, invalid types/shapes/ranges and connected-input overrides are rejected. Command upstream controllers instead. Manual commands hold until changed/reset; actuator force/control limits also apply. No command reaches hardware.

`PhysicsFrame`:

```json
{
  "time": 0.2,
  "transforms": [
    {
      "id": "body",
      "position": [0, 0, 1.801838],
      "quaternion": [0, 0, 0, 1]
    }
  ]
}
```

Positions and orientations are **world-space**, with Z up and quaternion ordering **xyzw**. Frames include visible dynamic bodies only. Static bodies remain in the authored scene. Every response echoes the request ID; failures return `{"id":1,"error":"human-readable message"}`. A rejected request does not terminate the worker.

Modular frames additionally include static bodies, mounted helper transforms, `readings` (module ID → port ID → typed value), `joints` (joint ID → position/velocity) and `diagnostics` (counts/warnings). Legacy primitive frames retain the Phase 1 form. Sensor/controller/connection updates are sample-and-hold at configured frequencies, with staged feedback rather than recursive evaluation.

`compile` is transactional: on failure, the previous model/data remain available. `step`/`reset` before successful compilation return an error. Reset clears commands/sample clocks and restores the last compiled scene, not arbitrary frontend edits; frontend re-compiles each new simulation session. The desktop's Stop drops the runtime overlay; the next Run compiles the current authored scene.

Electron restricts calls to the typed preload methods, validates scene input and step bounds, and rejects requests after a 30-second timeout or worker failure. Project files and document history contain no worker state.
