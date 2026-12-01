"""Headless MuJoCo worker. stdout is reserved exclusively for JSON-lines RPC."""
import json
import math
import os
import sys
import xml.etree.ElementTree as ET

# The worker never renders; do not import GLFW or require a display/GPU driver.
os.environ["MUJOCO_GL"] = "disable"
import mujoco
import numpy as np
from robotics import compile_robot, RobotRuntime


def vector(value, label, positive=False):
    if not isinstance(value, list) or len(value) != 3:
        raise ValueError(f"Invalid {label}")
    result = np.array(value, dtype=float)
    if not np.isfinite(result).all() or (positive and (result < 0.001).any()):
        raise ValueError(f"Invalid {label}")
    return result


def local_matrix(node):
    t = node["transform"]
    p = vector(t["position"], "position")
    x, y, z = vector(t["rotation"], "rotation")
    s = vector(t["scale"], "scale", True)
    # Three.js Euler XYZ: Rx * Ry * Rz, column-vector convention.
    cx, cy, cz = math.cos(x), math.cos(y), math.cos(z)
    sx, sy, sz = math.sin(x), math.sin(y), math.sin(z)
    rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    m = np.eye(4)
    m[:3, :3] = rx @ ry @ rz @ np.diag(s)
    m[:3, 3] = p
    return m


def numbers(values):
    return " ".join(f"{v:.12g}" for v in values)


def compile_xml(scene):
    if scene.get("version") != 1:
        raise ValueError("Unsupported scene version")
    nodes = scene.get("nodes")
    if not isinstance(nodes, list) or len(nodes) > 2000:
        raise ValueError("Invalid node list")
    by_id = {n["id"]: n for n in nodes}
    if len(by_id) != len(nodes):
        raise ValueError("Duplicate object ID")
    settings = scene["settings"]
    gravity = vector(settings["gravity"], "gravity")
    dt = float(settings["timestep"])
    if not math.isfinite(dt) or not 0.0001 <= dt <= 0.02:
        raise ValueError("Invalid timestep")
    root = ET.Element("mujoco", model="comet")
    ET.SubElement(root, "compiler", angle="radian")
    ET.SubElement(root, "option", gravity=numbers(gravity), timestep=str(dt), integrator="implicitfast")
    world = ET.SubElement(root, "worldbody")
    mapping = {}
    matrices = {}
    visibility = {}

    def world_matrix(node, ancestors=None):
        key = node["id"]
        if key in matrices:
            return matrices[key]
        ancestors = set() if ancestors is None else ancestors
        if key in ancestors:
            raise ValueError("Hierarchy cycle")
        parent = node.get("parentId")
        m = local_matrix(node)
        visible = node["visible"]
        if parent is not None:
            if parent not in by_id:
                raise ValueError("Parent must be an existing object")
            m = world_matrix(by_id[parent], ancestors | {key}) @ m
            visible = visible and visibility[parent]
        matrices[key] = m
        visibility[key] = visible
        return m

    for i, node in enumerate(nodes):
        m = world_matrix(node)
        kind = node["kind"]
        if kind not in ("group", "box", "sphere", "cylinder", "plane"):
            raise ValueError("Unsupported primitive")
        if kind == "group" or not visibility[node["id"]]:
            continue
        scale = np.linalg.norm(m[:3, :3], axis=0)
        rotation = m[:3, :3] / scale
        if not np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-6):
            raise ValueError(f'{node["name"]}: sheared transforms are not supported by physics. Use uniform assembly scale.')
        quat = np.zeros(4)
        mujoco.mju_mat2Quat(quat, rotation.flatten())
        motion = node["physics"]["motion"]
        if motion not in ("static", "dynamic"):
            raise ValueError("Invalid motion type")
        if kind == "plane" and motion != "static":
            raise ValueError("Ground planes must be static")
        mass = float(node["physics"]["mass"])
        friction = float(node["physics"]["friction"])
        if not math.isfinite(mass) or mass <= 0 or not math.isfinite(friction) or friction < 0:
            raise ValueError("Invalid mass or friction")
        body_name = f"object_{i}"
        body = ET.SubElement(world, "body", name=body_name, pos=numbers(m[:3, 3]), quat=numbers(quat))
        if motion == "dynamic":
            ET.SubElement(body, "freejoint")
            mapping[node["id"]] = body_name
        if kind == "box":
            geom_type, size = "box", scale * 0.5
        elif kind == "sphere":
            geom_type, size = "ellipsoid", scale * 0.5
        elif kind == "cylinder":
            if not np.isclose(scale[0], scale[1]):
                raise ValueError(f'{node["name"]}: cylinders require equal X/Y scale for physics.')
            geom_type, size = "cylinder", [scale[0] * 0.5, scale[2] * 0.5]
        else:
            # MuJoCo planes are infinite collision surfaces; size controls display only.
            geom_type, size = "plane", [scale[0] * 0.5, scale[1] * 0.5, 0.1]
        ET.SubElement(body, "geom", type=geom_type, size=numbers(size), mass=str(mass), friction=f"{friction} 0.005 0.0001")
    return ET.tostring(root, encoding="unicode"), mapping


class Simulation:
    def __init__(self):
        self.model = None
        self.data = None
        self.mapping = {}
        self.robot = None

    def compile(self, scene):
        if any(n.get("module") for n in scene.get("nodes", [])):
            model, metadata = compile_robot(scene, local_matrix, numbers)
            robot = RobotRuntime(model, metadata)
            self.model, self.data, self.robot = model, robot.data, robot
            return robot.frame()
        xml, names = compile_xml(scene)
        model = mujoco.MjModel.from_xml_string(xml)
        data = mujoco.MjData(model)
        mujoco.mj_forward(model, data)
        # Commit only after successful compilation.
        self.model, self.data = model, data
        self.robot = None
        self.mapping = {key: mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, name) for key, name in names.items()}
        return self.frame()

    def frame(self):
        if self.robot:
            return self.robot.frame()
        if self.model is None:
            raise ValueError("Compile a scene before stepping")
        return {
            "time": float(self.data.time),
            "transforms": [
                {"id": key, "position": self.data.xpos[idx].tolist(),
                 # MuJoCo wxyz -> frontend xyzw.
                 "quaternion": self.data.xquat[idx][[1, 2, 3, 0]].tolist()}
                for key, idx in self.mapping.items()
            ],
        }

    def step(self, count):
        if self.model is None:
            raise ValueError("Compile a scene before stepping")
        if not isinstance(count, int) or isinstance(count, bool) or not 1 <= count <= 1000:
            raise ValueError("Step count must be 1..1000")
        if self.robot:
            return self.robot.step(count)
        mujoco.mj_step(self.model, self.data, nstep=count)
        # Refresh xpos/xquat to match the final qpos (mj_step computes kinematics before integration).
        mujoco.mj_forward(self.model, self.data)
        return self.frame()

    def reset(self):
        if self.model is None:
            raise ValueError("Compile a scene before resetting")
        if self.robot:
            return self.robot.reset()
        mujoco.mj_resetData(self.model, self.data)
        mujoco.mj_forward(self.model, self.data)
        return self.frame()


def serve():
    simulation = Simulation()
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            method, params = request["method"], request.get("params", {})
            if method == "info":
                result = {"version": mujoco.__version__}
            elif method == "compile":
                result = simulation.compile(params["scene"])
            elif method == "step":
                result = simulation.step(params.get("count", 1))
            elif method == "reset":
                result = simulation.reset()
            elif method == "control":
                if simulation.robot is None:
                    raise ValueError("Compile a modular robot before sending commands")
                result = simulation.robot.commands(params["commands"])
            elif method == "keyboard":
                if simulation.robot is None:
                    raise ValueError("Compile a modular robot before sending keyboard state")
                result = simulation.robot.keyboard(params["codes"])
            else:
                raise ValueError("Unknown RPC method")
            response = {"id": request["id"], "result": result}
        except Exception as error:
            response = {"id": request.get("id"), "error": str(error)}
        print(json.dumps(response, allow_nan=False), flush=True)


if __name__ == "__main__":
    serve()
