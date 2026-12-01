import copy
import json
import math
import os
from pathlib import Path
import sys
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Simulation
from robotics import CATALOG, expression, validate

ROOT = Path(__file__).resolve().parents[2]


def rover():
    return json.loads((ROOT / "examples/modular-rover.comet").read_text(encoding="utf-8"))


def module(kind, key, position, values=None):
    d = next(d for d in CATALOG if d["id"] == f"comet.{kind}")
    configuration = {k: copy.deepcopy(p["default"]) for k, p in d["properties"].items()}
    configuration.update(values or {})
    return {"id": key, "name": key, "kind": d["visual"]["primitive"], "parentId": None,
            "visible": True, "color": d["visual"]["color"],
            "transform": {"position": position, "rotation": [0, 0, 0], "scale": [1, 1, 1]},
            "physics": {"motion": "dynamic", "mass": 1, "friction": 0.8},
            "module": {"definitionId": d["id"], "definitionVersion": d["version"], "values": configuration}}


def mechanism(kind):
    s = rover()
    s["nodes"] = [n for n in s["nodes"] if n["id"] == "ground"]
    s["robotics"].update(joints=[], connections=[], attachments=[])
    s["nodes"] += [
        module("cube", "base", [0, 0, 1], {"motion": "static", "dimensions": [0.1, 0.1, 0.1]}),
        module("cube", "link", [0.3, 0, 1], {"dimensions": [0.1, 0.1, 0.1]}),
        module(kind, "joint", [0.3, 0, 1], {"parentBody": "base", "childBody": "link", "axis": [1, 0, 0] if kind == "prismatic" else [0, 0, 1], "lower": -0.5, "upper": 0.5}),
    ]
    s["robotics"]["joints"] = [{"id": "joint", "moduleId": "joint", "parentBodyId": "base", "childBodyId": "link"}]
    return s


class RoboticsTests(unittest.TestCase):
    def test_script_start_state_reset_and_failure_stops_actuators(self):
        scene = rover()
        controller = next(n for n in scene["nodes"] if n["id"] == "left-controller")
        attachment = controller["module"]["script"]
        attachment["outputs"] = {"driveMotor": [e for targets in attachment["outputs"].values() for e in targets]}
        attachment["source"] = '''const ticks = state(0); const driveMotor = output("float", {unit: "rad/s"});
            function start() { ticks = 2; }
            function update(dt) { ticks += 1; if (ticks > 5) driveMotor.set(1 / 0); else driveMotor.set(4); }'''
        attachment["values"] = {}
        attachment["inputs"] = {}
        sim = Simulation()
        first = sim.compile(scene)
        self.assertEqual(first["scriptState"]["left-controller"]["ticks"], 2)
        sim.step(1)
        self.assertGreater(np.max(np.abs(sim.data.ctrl)), 0)
        with self.assertRaisesRegex(ValueError, "controller.*Line"):
            sim.step(100)
        self.assertTrue(np.all(sim.data.ctrl == 0))
        reset = sim.reset()
        self.assertEqual(reset["scriptState"]["left-controller"]["ticks"], 2)
        self.assertEqual(reset["readings"]["left-controller"]["driveMotor"], 0)

    def test_onboarding_car_recipe_actually_drives_and_turns(self):
        scene = json.loads((ROOT / "examples/primitive-car.comet").read_text(encoding="utf-8"))
        chassis = next(n for n in scene["nodes"] if n["name"] == "Car chassis")
        sim = Simulation()
        sim.compile(scene)
        sim.step(300)
        sim.robot.keyboard(["KeyW"])
        frame = sim.step(800)
        pose = next(t for t in frame["transforms"] if t["id"] == chassis["id"])
        self.assertGreater(pose["position"][0], 0.15)
        sim.robot.keyboard(["KeyA"])
        frame = sim.step(800)
        q = next(t["quaternion"] for t in frame["transforms"] if t["id"] == chassis["id"])
        yaw = math.atan2(2 * (q[3] * q[2] + q[0] * q[1]), 1 - 2 * (q[1] ** 2 + q[2] ** 2))
        self.assertGreater(abs(yaw), 0.08)
    def test_rover_compiles_and_drives_with_real_sensors_without_gpu(self):
        self.assertEqual(os.environ.get("MUJOCO_GL"), "disable")
        s = Simulation()
        source = rover()
        before = copy.deepcopy(source)
        initial = s.compile(source)
        self.assertEqual(initial["diagnostics"]["actuators"], 4)
        self.assertEqual(initial["diagnostics"]["joints"], 4)
        self.assertEqual(initial["diagnostics"]["sensors"], 4)
        self.assertAlmostEqual(initial["readings"]["range"]["distance"], 3.07, places=5)
        s.step(500)
        s.robot.keyboard(["KeyW"])
        frame = s.step(1000)
        chassis = next(t for t in frame["transforms"] if t["id"] == "chassis")
        self.assertGreater(chassis["position"][0], 1)
        self.assertLess(frame["readings"]["range"]["distance"], 3)
        self.assertGreater(frame["readings"]["tachometer"]["velocity"], 1)
        self.assertEqual(len(frame["readings"]["imu"]["acceleration"]), 3)
        self.assertAlmostEqual(np.linalg.norm(frame["readings"]["imu"]["orientation"]), 1)
        np.testing.assert_allclose(chassis["position"], s.data.xpos[s.robot.body_ids["chassis"]])
        self.assertEqual(source, before)

    def test_reset_clears_commands_state_and_sampling_clock(self):
        s = Simulation()
        first = s.compile(rover())
        s.robot.keyboard(["KeyW"])
        s.step(20)
        reset = s.reset()
        self.assertEqual(reset["time"], 0)
        self.assertEqual(reset["readings"]["left-controller"]["frontLeftMotor"], 0)
        self.assertEqual(s.robot.down, set())
        self.assertEqual(reset["transforms"], first["transforms"])

    def test_all_joint_types_and_position_servo(self):
        for kind in ("fixed", "revolute", "continuous", "prismatic"):
            with self.subTest(kind=kind):
                scene = mechanism(kind)
                if kind != "fixed":
                    scene["nodes"].append(module("servo", "servo", [0.3, 0, 1], {"joint": "joint", "gain": 100, "force": 100, "limit": 0.5}))
                s = Simulation()
                frame = s.compile(scene)
                self.assertEqual(frame["diagnostics"]["joints"], 0 if kind == "fixed" else 1)
                if kind != "fixed":
                    s.robot.commands([{"moduleId": "servo", "portId": "command", "value": 0.1}])
                    frame = s.step(1000)
                    self.assertAlmostEqual(frame["joints"]["joint"]["position"], 0.1, delta=0.02)
                else:
                    self.assertEqual(s.step(50)["joints"], {})

    def test_invalid_compilation_is_transactional(self):
        s = Simulation()
        s.compile(rover())
        old = s.model
        for change in ("cycle", "property", "reference", "script", "port"):
            bad = rover()
            if change == "cycle":
                bad["robotics"]["joints"][1].update(parentBodyId="wheel-0", childBodyId="chassis")
                node = next(n for n in bad["nodes"] if n["id"] == "axle-1")
                node["module"]["values"].update(parentBody="wheel-0", childBody="chassis")
            elif change == "property":
                next(n for n in bad["nodes"] if n["id"] == "chassis")["module"]["values"]["mass"] = -1
            elif change == "reference":
                next(n for n in bad["nodes"] if n["id"] == "motor-0")["module"]["values"]["joint"] = "missing"
            elif change == "script":
                next(n for n in bad["nodes"] if n["id"] == "right-controller")["module"]["values"]["expression"] = "__import__('os')"
            else:
                next(n for n in bad["nodes"] if n["id"] == "left-controller")["module"]["script"]["outputs"]["frontLeftMotor"][0]["portId"] = "missing"
            with self.assertRaises(Exception, msg=change):
                s.compile(bad)
            self.assertIs(s.model, old)
        self.assertGreater(s.step(1)["time"], 0)

    def test_commands_validate_type_range_shape_and_connected_input(self):
        s = Simulation()
        s.compile(rover())
        for command in [
            {"moduleId": "left-controller", "portId": "input", "value": [1, 2]},
            {"moduleId": "left-controller", "portId": "input", "value": 101},
            {"moduleId": "left-controller", "portId": "input", "value": True},
            {"moduleId": "motor-0", "portId": "command", "value": 1},
            {"moduleId": "missing", "portId": "input", "value": 1},
        ]:
            with self.assertRaises(ValueError):
                s.robot.commands([command])
        self.assertEqual(s.robot.signals["left-controller"]["frontLeftMotor"], 0)

    def test_sensor_sampling_is_held_between_configured_updates(self):
        scene = rover()
        next(n for n in scene["nodes"] if n["id"] == "range")["module"]["values"]["samplingHz"] = 1
        s = Simulation()
        original = s.compile(scene)["readings"]["range"]["distance"]
        s.robot.keyboard(["KeyW"])
        self.assertEqual(s.step(200)["readings"]["range"]["distance"], original)
        self.assertNotEqual(s.step(500)["readings"]["range"]["distance"], original)

    def test_bounded_expression_language_rejects_code_execution(self):
        calc = expression("clamp(input * gain + sin(time), -2, 2)")
        self.assertEqual(calc({"input": 5, "gain": 2, "offset": 0, "time": 0, "pi": np.pi}), 2)
        for text in ("__import__('os')", "input.__class__", "[x for x in input]", "2 ** 1000", "'text'", "unknown + 1"):
            with self.assertRaises((ValueError, SyntaxError)):
                expression(text)

    def test_generic_controller_supports_all_initial_port_data_types(self):
        variants = [("boolean", [], True, False), ("integer", [], 2, 0),
                    ("float", [], 2.5, 0), ("vector", [3], [1, 2, 3], [0, 0, 0]),
                    ("array", [2, 2], [1, 2, 3, 4], [0, 0, 0, 0])]
        for kind, shape, value, default in variants:
            with self.subTest(kind=kind):
                scene = rover()
                definition = copy.deepcopy(next(d for d in CATALOG if d["id"] == "comet.controller"))
                definition["id"] = f"test.{kind}"
                for port in definition["ports"]:
                    port.update(dataType=kind, shape=shape, default=default)
                n = module("controller", "controller", [0, 0, 1])
                n["module"]["definitionId"] = definition["id"]
                options = json.dumps({"shape": shape, "default": default})
                n["module"]["script"] = {"language": "comet-js-v1",
                    "source": f'const signal = input("{kind}", {options}); const result = output("{kind}", {options}); function update(dt) {{ result.set(signal.read()); }}',
                    "values": {}, "inputs": {"signal": None}, "outputs": {"result": []}}
                scene["nodes"] = [scene["nodes"][0], n]
                scene["robotics"].update(definitions=[definition], joints=[], connections=[], attachments=[])
                sim = Simulation()
                sim.compile(scene)
                frame = sim.robot.commands([{"moduleId": "controller", "portId": "signal", "value": value}])
                self.assertEqual(frame["readings"]["controller"]["result"], value)

    def test_hidden_connected_modules_are_rejected(self):
        scene = rover()
        next(n for n in scene["nodes"] if n["id"] == "left-controller")["visible"] = False
        with self.assertRaisesRegex(ValueError, "hidden module"):
            Simulation().compile(scene)


if __name__ == "__main__":
    unittest.main()
