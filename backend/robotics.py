"""Engine-neutral robotics document validation and MuJoCo tree compilation.

Definition JSON and JSON Schema are generated from the same sources the TS app uses.
No GPU or renderer is used. Controller expressions are a bounded AST interpreter.
"""
import ast
import copy
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

import jsonschema
import mujoco
import numpy as np
from controller_script import Script, ScriptVM, KEY_CODES

def ports_for(node, definition):
    attachment = node.get("module", {}).get("script")
    if not attachment: return definition["ports"]
    script = Script(attachment["source"])
    hz = node["module"]["values"].get("updateHz", 100)
    return [{**p, "updateHz": hz} for p in [*script.inputs.values(), *script.outputs.values()]]

def logical_connections(scene):
    connections = copy.deepcopy(scene.get("robotics", {}).get("connections", []))
    for node in scene["nodes"]:
        script = node.get("module", {}).get("script")
        if not script: continue
        for name, source in script["inputs"].items():
            if source: connections.append({"id": f'{node["id"]}:input:{name}', "from": source, "to": {"moduleId": node["id"], "portId": name}})
        for name, targets in script["outputs"].items():
            for target in targets: connections.append({"id": f'{node["id"]}:output:{name}:{target["moduleId"]}:{target["portId"]}', "from": {"moduleId": node["id"], "portId": name}, "to": target})
    return connections

DATA = Path(__file__).resolve().parent / "data"
CATALOG = json.loads((DATA / "catalog.json").read_text(encoding="utf-8"))
SCHEMA = json.loads((DATA / "robotics.schema.json").read_text(encoding="utf-8"))


def property_valid(prop, value):
    def numeric(x):
        return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and prop.get("min", -math.inf) <= x <= prop.get("max", math.inf)
    kind = prop["type"]
    if kind in ("number", "integer"):
        return numeric(value) and (kind != "integer" or int(value) == value)
    if kind == "boolean":
        return isinstance(value, bool)
    if kind in ("text", "reference", "enum"):
        return isinstance(value, str) and len(value) <= (4000 if kind == "text" else 200) and (kind != "enum" or value in prop.get("options", []))
    return isinstance(value, list) and len(value) <= 4096 and (kind != "vector" or len(value) == 3) and all(numeric(x) for x in value)


def port_valid(port, value):
    kind = port["dataType"]
    prop = {"type": {"float": "number", "integer": "integer", "boolean": "boolean", "vector": "array", "array": "array"}[kind],
            **{k: port[k] for k in ("min", "max") if k in port}}
    return property_valid(prop, value) and (kind not in ("vector", "array") or len(value) == math.prod(port["shape"]))


def validate(scene, compiling=True):
    r = scene.get("robotics", {"version": 1, "definitions": [], "joints": [], "connections": [], "attachments": []})
    jsonschema.Draft7Validator(SCHEMA).validate(r)
    for key in ("joints", "connections", "attachments"):
        if len({item["id"] for item in r[key]}) != len(r[key]):
            raise ValueError(f"Duplicate {key} identifier")
    definitions = {d["id"]: d for d in CATALOG}
    if len({d["id"] for d in r["definitions"]}) != len(r["definitions"]):
        raise ValueError("Duplicate module definition ID")
    definition_schema = {"definitions": SCHEMA["definitions"], "$ref": "#/definitions/module"}
    for definition in r["definitions"]:
        jsonschema.validate(definition, definition_schema)
        for key, prop in definition["properties"].items():
            if not property_valid(prop, prop["default"]):
                raise ValueError(f"Invalid default property: {key}")
        for port in definition["ports"]:
            if not port_valid(port, port["default"]):
                raise ValueError(f'Invalid default port: {port["id"]}')
        contract = next((d for d in CATALOG if d["simulation"]["kind"] == definition["simulation"]["kind"] and d["simulation"]["implementation"] == definition["simulation"]["implementation"]), None)
        if contract is None:
            raise ValueError("Unsupported simulation implementation")
        for key, prop in contract["properties"].items():
            actual = definition["properties"].get(key)
            if not actual or (actual["type"] != prop["type"] and not (prop["type"] == "number" and actual["type"] == "integer")):
                raise ValueError(f"Implementation requires property {key}")
        if len(definition["ports"]) != len(contract["ports"]):
            raise ValueError("Implementation port contract does not match")
        for required in contract["ports"]:
            actual = next((p for p in definition["ports"] if p["id"] == required["id"] and p["direction"] == required["direction"]), None)
            if not actual or (definition["simulation"]["implementation"] != "controller" and any(actual[k] != required[k] for k in ("dataType", "shape", "unit"))):
                raise ValueError("Implementation port type, shape or SI unit does not match")
        if definition["simulation"]["implementation"] == "controller":
            inputs = next(p for p in definition["ports"] if p["direction"] == "input")
            outputs = next(p for p in definition["ports"] if p["direction"] == "output")
            if any(inputs[k] != outputs[k] for k in ("dataType", "shape")):
                raise ValueError("Generic controller input/output types and shapes must match")
        if definition["visual"].get("meshAsset"):
            raise ValueError("Only primitive module visuals are supported in Phase 2")
        definitions[definition["id"]] = definition
    nodes = {n["id"]: n for n in scene["nodes"]}
    if len(nodes) != len(scene["nodes"]):
        raise ValueError("Duplicate scene ID")
    def definition(node):
        instance = node.get("module")
        return definitions.get(instance["definitionId"]) if instance else None
    def is_body(node):
        d = definition(node)
        return d["simulation"]["kind"] == "body" if d else node["kind"] != "group"
    for n in nodes.values():
        seen, parent = {n["id"]}, n.get("parentId")
        while parent is not None:
            if parent not in nodes or parent in seen:
                raise ValueError("Missing structural parent or circular hierarchy")
            seen.add(parent)
            parent = nodes[parent].get("parentId")
        if "module" not in n:
            continue
        d = definition(n)
        if not d or d["version"] != n["module"]["definitionVersion"] or n["kind"] != d["visual"]["primitive"]:
            raise ValueError(f'{n["name"]}: missing/incompatible definition')
        values = n["module"]["values"]
        if set(values) != set(d["properties"]) or any(not property_valid(p, values[k]) for k, p in d["properties"].items()):
            raise ValueError(f'{n["name"]}: invalid module properties')
        if n["module"].get("script"):
            attachment = n["module"]["script"]
            if d["simulation"]["kind"] != "controller" or attachment.get("language") != "comet-js-v1":
                raise ValueError("Only computing modules support controller scripts")
            compiled_script = Script(attachment["source"])
            ScriptVM(compiled_script, attachment)
            if set(attachment["inputs"]) != set(compiled_script.inputs) or set(attachment["outputs"]) != set(compiled_script.outputs) or any(not isinstance(v,list) for v in attachment["outputs"].values()):
                raise ValueError("Script reference declarations/configuration mismatch")
        for key, prop in d["properties"].items():
            value = values[key]
            if prop["type"] != "reference" or not value:
                continue
            if prop["reference"] == "body" and (value not in nodes or not is_body(nodes[value])):
                raise ValueError(f'{n["name"]}: missing body reference')
            if prop["reference"] == "joint" and not any(j["id"] == value for j in r["joints"]):
                raise ValueError(f'{n["name"]}: missing joint reference')
        if d["simulation"]["kind"] == "joint" and compiling and not any(j["moduleId"] == n["id"] for j in r["joints"]):
            raise ValueError(f'{n["name"]}: configure and apply its physical joint first')
    incoming, owners = {}, set()
    for joint in r["joints"]:
        a, b, owner = nodes.get(joint["parentBodyId"]), nodes.get(joint["childBodyId"]), nodes.get(joint["moduleId"])
        if not a or not b or a is b or not is_body(a) or not is_body(b) or not owner or definition(owner)["simulation"]["kind"] != "joint":
            raise ValueError("Invalid physical joint endpoints")
        if b["id"] in incoming or owner["id"] in owners:
            raise ValueError("A physical body can have only one incoming joint; a joint module can own only one joint")
        v = owner["module"]["values"]
        if v["parentBody"] != a["id"] or v["childBody"] != b["id"] or np.linalg.norm(v["axis"]) < 1e-8 or v["lower"] >= v["upper"]:
            raise ValueError("Invalid joint axis, limits or endpoint configuration")
        incoming[b["id"]], _ = a["id"], owners.add(owner["id"])
    for start in incoming:
        seen, current = set(), start
        while current in incoming:
            if current in seen:
                raise ValueError("Physical joint graph contains a cycle")
            seen.add(current)
            current = incoming[current]
    occupied = set()
    for connection in logical_connections(scene):
        ports = []
        for endpoint in (connection["from"], connection["to"]):
            n = nodes.get(endpoint["moduleId"])
            d = definition(n) if n else None
            p = next((p for p in ports_for(n,d) if p["id"] == endpoint["portId"]), None) if d else None
            if p is None:
                raise ValueError("Logical port does not exist")
            ports.append(p)
        a, b = ports
        key = (connection["to"]["moduleId"], b["id"])
        if a["direction"] != "output" or b["direction"] != "input" or a["dataType"] != b["dataType"] or a["shape"] != b["shape"] or (a["unit"] and b["unit"] and a["unit"] != b["unit"]) or key in occupied:
            raise ValueError("Incompatible logical ports or input already connected")
        occupied.add(key)
    for attachment in r["attachments"]:
        a, b = nodes.get(attachment["source"]["moduleId"]), nodes.get(attachment["target"]["moduleId"])
        ap = next((p for p in definition(a)["attachments"] if p["id"] == attachment["source"]["portId"]), None) if a and definition(a) else None
        bp = next((p for p in definition(b)["attachments"] if p["id"] == attachment["target"]["portId"]), None) if b and definition(b) else None
        if not ap or not bp or a is b or a["parentId"] != b["id"] or bp["type"] not in ap.get("accepts", [ap["type"]]) or ap["type"] not in bp.get("accepts", [bp["type"]]):
            raise ValueError("Invalid attachment binding")
    return r, definitions


FUNCTIONS = {"sin": math.sin, "cos": math.cos, "abs": abs, "min": min, "max": max,
             "clamp": lambda x, a, b: max(a, min(b, x))}


def expression(source):
    if len(source) > 4000:
        raise ValueError("Controller expression exceeds 4000 characters")
    tree = ast.parse(source, mode="eval")
    if sum(1 for _ in ast.walk(tree)) > 200:
        raise ValueError("Controller expression is too complex")
    allowed = (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Constant, ast.Name, ast.Load, ast.Call,
               ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Mod, ast.USub, ast.UAdd)
    for node in ast.walk(tree):
        if not isinstance(node, allowed):
            raise ValueError("Unsupported controller expression syntax; only scalar arithmetic is allowed")
        if isinstance(node, ast.Name) and node.id not in {*FUNCTIONS, "input", "gain", "offset", "time", "pi"}:
            raise ValueError(f"Unknown expression variable: {node.id}")
        if isinstance(node, ast.Call) and (not isinstance(node.func, ast.Name) or node.func.id not in FUNCTIONS or node.keywords or len(node.args) > 4):
            raise ValueError("Unsupported expression function")
        if isinstance(node, ast.Constant) and (not isinstance(node.value, (int, float)) or isinstance(node.value, bool)):
            raise ValueError("Only numeric constants are allowed")
    def evaluate(values):
        def visit(n):
            if isinstance(n, ast.Expression): return visit(n.body)
            if isinstance(n, ast.Constant): return n.value
            if isinstance(n, ast.Name): return values[n.id]
            if isinstance(n, ast.UnaryOp): return -visit(n.operand) if isinstance(n.op, ast.USub) else visit(n.operand)
            if isinstance(n, ast.Call): return FUNCTIONS[n.func.id](*(visit(a) for a in n.args))
            a, b = visit(n.left), visit(n.right)
            if isinstance(n.op, ast.Add): return a + b
            if isinstance(n.op, ast.Sub): return a - b
            if isinstance(n.op, ast.Mult): return a * b
            if isinstance(n.op, ast.Div): return a / b
            return a % b
        result = float(visit(tree))
        if not math.isfinite(result) or abs(result) > 1e6:
            raise ValueError("Controller expression output must be finite and within ±1000000")
        return result
    return evaluate


def compile_robot(scene, local_matrix, numbers):
    r, defs = validate(scene)
    r = copy.deepcopy(r)
    r["connections"] = logical_connections(scene)
    nodes = {n["id"]: n for n in scene["nodes"]}
    matrices, visible = {}, {}
    def world(n):
        if n["id"] not in matrices:
            parent = n.get("parentId")
            m = local_matrix(n)
            if parent: m = world(nodes[parent]) @ m
            matrices[n["id"]] = m
            visible[n["id"]] = n["visible"] and (visible[parent] if parent else True)
        return matrices[n["id"]]
    def definition(n):
        return defs[n["module"]["definitionId"]] if n.get("module") else None
    def is_body(n):
        d = definition(n)
        return d["simulation"]["kind"] == "body" if d else n["kind"] != "group"
    poses, scales = {}, {}
    for n in nodes.values():
        m = world(n)
        scale = np.linalg.norm(m[:3, :3], axis=0)
        rotation = m[:3, :3] / scale
        if not np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-6):
            raise ValueError(f'{n["name"]}: sheared transforms cannot be compiled')
        pose = m.copy()
        pose[:3, :3] = rotation
        poses[n["id"]], scales[n["id"]] = pose, scale
    bodies = {key: n for key, n in nodes.items() if is_body(n) and visible[key]}
    for connection in r["connections"]:
        if not visible[connection["from"]["moduleId"]] or not visible[connection["to"]["moduleId"]]:
            raise ValueError("Logical connection references a hidden module")
    incoming = {j["childBodyId"]: j for j in r["joints"]}
    for j in r["joints"]:
        if j["parentBodyId"] not in bodies or j["childBodyId"] not in bodies or not visible[j["moduleId"]]:
            raise ValueError("Joint body or joint module is hidden; show it or remove the physical relationship")
    root = ET.Element("mujoco", model="comet_robot")
    ET.SubElement(root, "compiler", angle="radian", autolimits="true")
    dt = float(scene["settings"]["timestep"])
    if not 0.0001 <= dt <= 0.02: raise ValueError("Invalid timestep")
    ET.SubElement(root, "option", gravity=numbers(scene["settings"]["gravity"]), timestep=str(dt), integrator="implicitfast")
    worldbody = ET.SubElement(root, "worldbody")
    names = {key: f"body_{i}" for i, key in enumerate(bodies)}
    joint_names, elements = {}, {}
    warnings = []
    def pose_attributes(pose):
        q = np.zeros(4)
        mujoco.mju_mat2Quat(q, pose[:3, :3].flatten())
        return {"pos": numbers(pose[:3, 3]), "quat": numbers(q)}
    def build(key):
        if key in elements: return elements[key]
        n, d = bodies[key], definition(bodies[key])
        j = incoming.get(key)
        parent = build(j["parentBodyId"]) if j else worldbody
        local = np.linalg.inv(poses[j["parentBodyId"]]) @ poses[key] if j else poses[key]
        body = ET.SubElement(parent, "body", name=names[key], **pose_attributes(local))
        elements[key] = body
        v = n.get("module", {}).get("values", {})
        if j:
            jnode = nodes[j["moduleId"]]
            jd, jv = definition(jnode), jnode["module"]["values"]
            impl = jd["simulation"]["implementation"]
            if impl != "fixed":
                if v.get("motion", n["physics"]["motion"]) == "static":
                    raise ValueError("A moving joint child cannot be static")
                name = f"joint_{len(joint_names)}"
                joint_names[j["id"]] = name
                attrs = {"name": name, "type": "slide" if impl == "prismatic" else "hinge",
                         "axis": numbers(np.array(jv["axis"]) / np.linalg.norm(jv["axis"])), "damping": str(jv["damping"])}
                if impl == "continuous": attrs["limited"] = "false"
                else: attrs.update(limited="true", range=f'{jv["lower"]} {jv["upper"]}')
                ET.SubElement(body, "joint", **attrs)
        elif v.get("motion", n["physics"]["motion"]) == "dynamic" and n["kind"] != "plane":
            ET.SubElement(body, "freejoint")
        dimensions = np.array(v.get("dimensions", [1, 1, 1])) * scales[key]
        collision = v.get("collision", d["physical"]["collision"] if d else "auto")
        kind = n["kind"] if collision in ("auto", "none") else collision
        if kind == "box": geom, size = "box", dimensions / 2
        elif kind == "sphere": geom, size = "ellipsoid", dimensions / 2
        elif kind == "cylinder":
            if not np.isclose(dimensions[0], dimensions[1]):
                raise ValueError(f'{n["name"]}: cylinder collision requires equal X/Y dimensions')
            geom, size = "cylinder", [dimensions[0] / 2, dimensions[2] / 2]
        elif kind == "plane": geom, size = "plane", [dimensions[0] / 2, dimensions[1] / 2, 0.1]
        else: raise ValueError("Unsupported collision geometry")
        mass, friction = float(v.get("mass", n["physics"]["mass"])), float(v.get("friction", n["physics"]["friction"]))
        if mass <= 0 or friction < 0: raise ValueError("Invalid physical properties")
        ET.SubElement(body, "geom", type=geom, size=numbers(size), mass=str(mass),
                      friction=f"{friction} 0.005 0.0001", contype="0" if collision == "none" else "1",
                      conaffinity="0" if collision == "none" else "1")
        return body
    for key in bodies: build(key)
    actuator_element, sensor_element = ET.SubElement(root, "actuator"), ET.SubElement(root, "sensor")
    actuator_names, sensor_names, decorations, expressions = {}, {}, {}, {}
    def mounted(n, body_id):
        if body_id not in bodies: raise ValueError(f'{n["name"]}: choose a visible mounted body')
        local = np.linalg.inv(poses[body_id]) @ poses[n["id"]]
        decorations[n["id"]] = (body_id, local)
        return elements[body_id], local
    for key, n in nodes.items():
        d = definition(n)
        if not d or not visible[key] or d["simulation"]["kind"] == "body": continue
        v, impl = n["module"]["values"], d["simulation"]["implementation"]
        if d["simulation"]["kind"] == "joint":
            j = next(j for j in r["joints"] if j["moduleId"] == key)
            mounted(n, j["childBodyId"])
        elif d["simulation"]["kind"] == "actuator":
            joint = next((j for j in r["joints"] if j["id"] == v["joint"]), None)
            if not joint or joint["id"] not in joint_names: raise ValueError(f'{n["name"]}: select a non-fixed physical joint')
            if impl == "motor" and definition(nodes[joint["moduleId"]])["simulation"]["implementation"] == "prismatic":
                raise ValueError("Rotational motors require rotational joints; use a position servo for a prismatic joint")
            name = f"actuator_{len(actuator_names)}"
            attrs = {"name": name, "joint": joint_names[joint["id"]], "ctrllimited": "true",
                     "ctrlrange": f'{-v["limit"]} {v["limit"]}', "forcelimited": "true", "forcerange": f'{-v["force"]} {v["force"]}'}
            attrs.update({"kv": str(v["gain"])} if impl == "motor" else {"kp": str(v["gain"]), "kv": "1"})
            ET.SubElement(actuator_element, "velocity" if impl == "motor" else "position", **attrs)
            actuator_names[key] = name
            mounted(n, joint["childBodyId"])
        elif d["simulation"]["kind"] == "sensor":
            sensor_names[key] = {}
            if impl.startswith("joint-"):
                if v["joint"] not in joint_names: raise ValueError(f'{n["name"]}: select a non-fixed joint')
                port = "position" if impl == "joint-position" else "velocity"
                name = f"sensor_{len(sensor_element)}"
                ET.SubElement(sensor_element, "jointpos" if port == "position" else "jointvel", name=name, joint=joint_names[v["joint"]])
                sensor_names[key][port] = name
                mounted(n, next(j["childBodyId"] for j in r["joints"] if j["id"] == v["joint"]))
            else:
                element, local = mounted(n, v["body"])
                if impl == "distance":
                    # MuJoCo rangefinders point along site +Z; module optics use +X.
                    align = np.array([[0, 0, 1], [0, 1, 0], [-1, 0, 0]])
                    local = local.copy()
                    local[:3, :3] = local[:3, :3] @ align
                site = f"site_{len(decorations)}"
                ET.SubElement(element, "site", name=site, size="0.008", **pose_attributes(local))
                sensor_types = [("distance", "rangefinder")] if impl == "distance" else [("acceleration", "accelerometer"), ("gyro", "gyro"), ("orientation", "framequat")]
                for port, sensor_type in sensor_types:
                    name = f"sensor_{len(sensor_element)}"
                    args = {"objtype": "site", "objname": site} if sensor_type == "framequat" else {"site": site}
                    ET.SubElement(sensor_element, sensor_type, name=name, **args)
                    sensor_names[key][port] = name
        elif d["simulation"]["kind"] == "controller":
            if impl == "expression": expressions[key] = expression(v["expression"])
            if n["module"].get("script"): expressions[key] = Script(n["module"]["script"]["source"])
            if v.get("body"): mounted(n, v["body"])
            warnings.extend(f'{n["name"]}: {text}' for text in d["simulation"]["limitations"])
        else: raise ValueError(f"Unsupported simulation implementation: {impl}")
    # MjSpec is used to build the actual MuJoCo model; no frontend renderer data.
    spec = mujoco.MjSpec.from_string(ET.tostring(root, encoding="unicode"))
    model = spec.compile()
    return model, {"names": names, "joints": joint_names, "actuators": actuator_names,
                   "sensors": sensor_names, "decorations": decorations, "expressions": expressions,
                   "nodes": nodes, "definitions": defs, "robotics": r, "warnings": warnings, "visible": visible}


class RobotRuntime:
    def __init__(self, model, metadata):
        self.model, self.meta = model, metadata
        self.data = mujoco.MjData(model)
        self.body_ids = {k: mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_BODY, v) for k, v in metadata["names"].items()}
        self.joint_ids = {k: mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, v) for k, v in metadata["joints"].items()}
        self.actuator_ids = {k: mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_ACTUATOR, v) for k, v in metadata["actuators"].items()}
        self.sensor_ids = {k: {p: mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_SENSOR, name) for p, name in v.items()} for k, v in metadata["sensors"].items()}
        self.reset()

    def definition(self, key):
        return self.meta["definitions"][self.meta["nodes"][key]["module"]["definitionId"]]
    def ports(self, key):
        return self.port_cache[key]

    def reset(self):
        mujoco.mj_resetData(self.model, self.data)
        self.signals, self.overrides, self.last_sample = {}, {}, {}
        self.last_route, self.last_controller = {}, {}
        self.down, self.presses, self.releases, self.vms, self.port_cache = set(), {}, {}, {}, {}
        for key, n in self.meta["nodes"].items():
            if "module" in n and self.meta["visible"][key]:
                self.port_cache[key] = ports_for(n,self.definition(key))
                self.signals[key] = {p["id"]: copy.deepcopy(p["default"]) for p in self.ports(key)}
                if n["module"].get("script"): self.vms[key] = ScriptVM(self.meta["expressions"][key], n["module"]["script"])
        mujoco.mj_forward(self.model, self.data)
        self.sample(True)
        for key, vm in self.vms.items():
            self.signals[key].update(vm.run("start",self.signals[key],0,0,self.down,self.presses,self.releases))
        return self.frame()
    def keyboard(self, codes):
        if not isinstance(codes,list) or len(codes)>64 or len(set(codes)) != len(codes) or any(code not in KEY_CODES for code in codes):
            raise ValueError("Invalid keyboard state")
        fresh=set(codes)
        for code in fresh-self.down: self.presses[code]=self.presses.get(code,0)+1
        for code in self.down-fresh: self.releases[code]=self.releases.get(code,0)+1
        self.down=fresh
        for key in self.vms: self.last_controller.pop(key,None)
        return {"keys":sorted(self.down)}

    def sample(self, force=False):
        for key, ports in self.sensor_ids.items():
            n = self.meta["nodes"][key]
            v = n["module"]["values"]
            if not force and self.data.time - self.last_sample.get(key, -math.inf) < 1 / v["samplingHz"] - 1e-10:
                continue
            for port, idx in ports.items():
                address, size = self.model.sensor_adr[idx], self.model.sensor_dim[idx]
                raw = self.data.sensordata[address:address + size].tolist()
                if port == "orientation": raw = [raw[1], raw[2], raw[3], raw[0]]
                value = raw[0] if size == 1 else raw
                if port == "distance": value = v["range"] if value < 0 else min(value, v["range"])
                self.signals[key][port] = value
            self.last_sample[key] = float(self.data.time)
        for key in self.actuator_ids:
            joint = self.meta["nodes"][key]["module"]["values"]["joint"]
            idx = self.joint_ids[joint]
            position = self.definition(key)["simulation"]["implementation"] == "servo"
            self.signals[key]["actual"] = float(self.data.qpos[self.model.jnt_qposadr[idx]] if position else self.data.qvel[self.model.jnt_dofadr[idx]])

    def commands(self, commands):
        if not isinstance(commands, list) or len(commands) > 1000: raise ValueError("Invalid control batch")
        pending = {}
        for command in commands:
            key, port_id, value = command["moduleId"], command["portId"], command["value"]
            if key not in self.signals: raise ValueError("Unknown live module")
            port = next((p for p in self.ports(key) if p["id"] == port_id and p["direction"] == "input"), None)
            if not port or not port_valid(port, value): raise ValueError("Invalid input command type, shape or range")
            if any(c["to"] == {"moduleId": key, "portId": port_id} for c in self.meta["robotics"]["connections"]):
                raise ValueError("Input is connected; command its upstream controller instead")
            pending[(key, port_id)] = copy.deepcopy(value)
        self.overrides.update(pending)
        self.controls(force=True)
        return self.frame()

    def route(self, actuator_phase=False, force=False):
        for c in self.meta["robotics"]["connections"]:
            source, target = c["from"], c["to"]
            if (self.definition(target["moduleId"])["simulation"]["kind"] == "actuator") != actuator_phase:
                continue
            if source["moduleId"] in self.signals and target["moduleId"] in self.signals:
                value = self.signals[source["moduleId"]][source["portId"]]
                port = next(p for p in self.ports(target["moduleId"]) if p["id"] == target["portId"])
                output = next(p for p in self.ports(source["moduleId"]) if p["id"] == source["portId"])
                period = max(1 / port["updateHz"], 1 / output["updateHz"])
                if not force and self.data.time - self.last_route.get(c["id"], -math.inf) < period - 1e-10:
                    continue
                if not port_valid(port, value): raise ValueError("Connected output exceeded input range")
                self.signals[target["moduleId"]][target["portId"]] = copy.deepcopy(value)
                self.last_route[c["id"]] = float(self.data.time)
        for (key, port), value in self.overrides.items():
            self.signals[key][port] = copy.deepcopy(value)

    def controls(self, force=False):
        self.route(force=force)
        # Controllers read a snapshot. Logical feedback loops have one-step latency.
        updates = {}
        for key in self.signals:
            definition = self.definition(key)
            if definition["simulation"]["kind"] != "controller": continue
            if key in self.vms:
                hz = self.meta["nodes"][key]["module"]["values"].get("updateHz",100)
                previous = self.last_controller.get(key, -math.inf)
                if not force and self.data.time-previous < 1/hz-1e-10: continue
                enabled = self.meta["nodes"][key]["module"]["values"].get("enabled",True)
                try:
                    changes = self.vms[key].run("update",self.signals[key],float(self.data.time),1/hz if not math.isfinite(previous) else max(0,float(self.data.time)-previous),self.down,self.presses,self.releases) if enabled else {p["id"]:copy.deepcopy(p["default"]) for p in self.ports(key) if p["direction"]=="output"}
                    # Validate receiver ranges before a physics step is allowed.
                    for c in self.meta["robotics"]["connections"]:
                        if c["from"]["moduleId"] == key and c["from"]["portId"] in changes:
                            p=next(p for p in self.ports(c["to"]["moduleId"]) if p["id"]==c["to"]["portId"])
                            if not port_valid(p,changes[c["from"]["portId"]]): raise ValueError("Output exceeded the receiving input range")
                    updates[key] = changes
                except Exception as error:
                    for module_id,vm in self.vms.items():
                        for name,p in vm.script.outputs.items(): self.signals[module_id][name]=copy.deepcopy(p["default"])
                    self.data.ctrl[:]=0
                    raise ValueError(f'{self.meta["nodes"][key]["name"]}: {error}') from None
                self.last_controller[key]=float(self.data.time)
                continue
            if definition["simulation"]["implementation"] == "script": continue
            output = next(p for p in definition["ports"] if p["id"] == "output")
            if not force and self.data.time - self.last_controller.get(key, -math.inf) < 1 / output["updateHz"] - 1e-10:
                continue
            v = self.meta["nodes"][key]["module"]["values"]
            input_value = self.signals[key].get("input", 0)
            if not v["enabled"]: result = 0
            elif key in self.meta["expressions"]:
                result = self.meta["expressions"][key]({"input": input_value, "gain": v["gain"], "offset": v["offset"], "time": float(self.data.time), "pi": math.pi})
            else:
                if isinstance(input_value, list):
                    result = [x * v["gain"] + v["offset"] for x in input_value]
                elif isinstance(input_value, bool):
                    result = input_value
                else:
                    result = input_value * v["gain"] + v["offset"]
            if not v["enabled"]: result = copy.deepcopy(output["default"])
            if not port_valid(output, result): raise ValueError("Controller output is incompatible with its port")
            updates[key] = result
            self.last_controller[key] = float(self.data.time)
        for key, result in updates.items():
            if key in self.vms: self.signals[key].update(result)
            else: self.signals[key]["output"] = result
        self.route(actuator_phase=True, force=force)
        for key, idx in self.actuator_ids.items():
            limit = self.meta["nodes"][key]["module"]["values"]["limit"]
            self.data.ctrl[idx] = np.clip(self.signals[key]["command"], -limit, limit)

    def step(self, count):
        for _ in range(count):
            self.controls()
            mujoco.mj_step(self.model, self.data)
            mujoco.mj_forward(self.model, self.data)
            if not np.isfinite(self.data.qpos).all() or not np.isfinite(self.data.qvel).all():
                raise ValueError("Simulation became non-finite")
            self.sample()
        return self.frame()

    def frame(self):
        transforms = []
        for key, idx in self.body_ids.items():
            transforms.append({"id": key, "position": self.data.xpos[idx].tolist(), "quaternion": self.data.xquat[idx][[1, 2, 3, 0]].tolist()})
        for key, (body_id, local) in self.meta["decorations"].items():
            idx = self.body_ids[body_id]
            world = np.eye(4)
            world[:3, :3] = self.data.xmat[idx].reshape(3, 3)
            world[:3, 3] = self.data.xpos[idx]
            pose = world @ local
            q = np.zeros(4)
            mujoco.mju_mat2Quat(q, pose[:3, :3].flatten())
            transforms.append({"id": key, "position": pose[:3, 3].tolist(), "quaternion": q[[1, 2, 3, 0]].tolist()})
        joints = {key: {"position": float(self.data.qpos[self.model.jnt_qposadr[idx]]), "velocity": float(self.data.qvel[self.model.jnt_dofadr[idx]])} for key, idx in self.joint_ids.items()}
        return {"time": float(self.data.time), "transforms": transforms, "readings": copy.deepcopy(self.signals), "joints": joints,
                "scriptState": {key:copy.deepcopy(vm.memory) for key,vm in self.vms.items()},
                "diagnostics": {"bodies": len(self.body_ids), "joints": len(self.joint_ids), "actuators": len(self.actuator_ids), "sensors": len(self.sensor_ids), "warnings": self.meta["warnings"]}}
