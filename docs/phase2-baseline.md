# Phase 2 baseline inspection

Before changes: `npm test` passed 26 tests, Python passed six real MuJoCo tests, and both production Electron tests passed.

Working systems retained: the versioned plain-JSON scene document, world-preserving hierarchy drag/reparenting, resizable editor, gizmos, project dialogs/atomic writes, snapshot undo/redo, project prefab browser, private JSON-lines Python process, GPU-independent headless physics and production Electron tests.

Architectural gaps identified:

- Every non-group primitive was an independent free body; explorer parenting was not a physical relationship.
- Prefabs copied nodes only, losing external configuration/relationship dependencies.
- Scene properties could not express reusable definitions, joint graphs, typed ports or sensor state.
- The compiler had no articulated-body tree, actuator commands, live readings or meaningful reset UI.

Phase 2 extends these systems rather than replacing them. Plain JSON remains authoritative; robotics definitions/relationships are additive, and primitive-only projects keep the original compiler path.
