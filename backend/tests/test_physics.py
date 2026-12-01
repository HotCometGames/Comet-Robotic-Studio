import copy
import json
import math
from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import Simulation


def scene():
    def node(key, kind, position, scale, motion):
        return {"id": key, "parentId": None, "name": key, "kind": kind, "visible": True,
                "transform": {"position": position, "rotation": [0, 0, 0], "scale": scale},
                "color": "#f0a45b", "physics": {"motion": motion, "mass": 1, "friction": 0.8}}
    return {"version": 1, "name": "Drop test", "settings": {"gravity": [0, 0, -9.81], "timestep": 0.002},
            "nodes": [node("ground", "plane", [0, 0, 0], [12, 12, 1], "static"),
                      node("body", "box", [0, 0, 2], [1, 1, 1], "dynamic")]}


class PhysicsTests(unittest.TestCase):
    def test_compiles_falls_contacts_and_resets(self):
        sim = Simulation()
        authored = scene()
        before = copy.deepcopy(authored)
        frame = sim.compile(authored)
        self.assertEqual(frame["transforms"][0]["position"], [0, 0, 2])
        sim.step(500)
        frame = sim.step(500)
        self.assertAlmostEqual(frame["time"], 2, places=8)
        self.assertAlmostEqual(frame["transforms"][0]["position"][2], 0.5, delta=0.02)
        self.assertEqual(authored, before)
        self.assertEqual(sim.reset()["transforms"][0]["position"], [0, 0, 2])

    def test_hierarchy_rotation_and_world_poses(self):
        s = scene()
        group = copy.deepcopy(s["nodes"][1])
        group.update(id="assembly", kind="group", physics={"motion": "static", "mass": 1, "friction": 0.8})
        group["transform"].update(position=[3, 4, 0], rotation=[0, 0, math.pi / 2])
        s["nodes"].append(group)
        s["nodes"][1]["parentId"] = "assembly"
        s["nodes"][1]["transform"]["position"] = [1, 0, 2]
        pose = Simulation().compile(s)["transforms"][0]
        for actual, expected in zip(pose["position"], [3, 5, 2]):
            self.assertAlmostEqual(actual, expected)
        self.assertAlmostEqual(abs(pose["quaternion"][2]), math.sqrt(0.5))

    def test_errors_do_not_destroy_previous_simulation(self):
        sim = Simulation()
        sim.compile(scene())
        invalid = scene()
        invalid["nodes"][1]["kind"] = "cylinder"
        invalid["nodes"][1]["transform"]["scale"] = [1, 2, 1]
        with self.assertRaisesRegex(ValueError, "equal X/Y"):
            sim.compile(invalid)
        self.assertGreater(sim.step(1)["time"], 0)
        with self.assertRaises(ValueError):
            sim.step(1001)

    def test_rigid_body_can_parent_another_body_without_welding_it(self):
        s = scene()
        child = copy.deepcopy(s["nodes"][1])
        child.update(id="child", parentId="body", kind="sphere")
        s["nodes"].append(child)
        sim = Simulation()
        poses = {pose["id"]: pose for pose in sim.compile(s)["transforms"]}
        self.assertEqual(poses["body"]["position"], [0, 0, 2])
        self.assertEqual(poses["child"]["position"], [0, 0, 4])
        stepped = {pose["id"]: pose for pose in sim.step(100)["transforms"]}
        self.assertLess(stepped["body"]["position"][2], 2)
        self.assertLess(stepped["child"]["position"][2], 4)

    def test_hidden_assembly_excludes_descendants(self):
        s = scene()
        group = copy.deepcopy(s["nodes"][1])
        group.update(id="assembly", kind="group", visible=False)
        group["physics"]["motion"] = "static"
        s["nodes"].append(group)
        s["nodes"][1]["parentId"] = "assembly"
        self.assertEqual(Simulation().compile(s)["transforms"], [])

    def test_stdio_rpc_integration(self):
        worker = subprocess.Popen([sys.executable, "-u", str(Path(__file__).resolve().parents[1] / "server.py")],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        def rpc(key, method, params):
            worker.stdin.write(json.dumps({"id": key, "method": method, "params": params}) + "\n")
            worker.stdin.flush()
            response = json.loads(worker.stdout.readline())
            self.assertEqual(response["id"], key)
            return response
        try:
            self.assertIn("version", rpc(1, "info", {})["result"])
            self.assertEqual(rpc(2, "compile", {"scene": scene()})["result"]["time"], 0)
            frame = rpc(3, "step", {"count": 100})["result"]
            self.assertLess(frame["transforms"][0]["position"][2], 2)
            self.assertEqual(frame["transforms"][0]["id"], "body")
            self.assertEqual(len(frame["transforms"][0]["quaternion"]), 4)
            self.assertIn("error", rpc(4, "unknown", {}))
            self.assertEqual(rpc(5, "reset", {})["result"]["time"], 0)
        finally:
            worker.stdin.close()
            worker.wait(timeout=10)
            worker.stdout.close()
            worker.stderr.close()


if __name__ == "__main__":
    unittest.main()
