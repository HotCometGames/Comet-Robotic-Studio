"""A bounded JavaScript-style script interpreter. No eval/exec, host objects, loops or imports."""
import copy
import math
import re
import esprima

KEY_CODES = [f"Key{x}" for x in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"] + [f"Digit{x}" for x in "0123456789"] + [
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Enter",
    "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight"]
RESERVED = {"dt", "time", "Math", "variable", "state", "input", "output", "key", "start", "update", "constructor", "prototype", "__proto__"}
FUNCTIONS = {"min": min, "max": max, "abs": abs, "sin": math.sin, "cos": math.cos, "sqrt": math.sqrt,
             "clamp": lambda x, lo, hi: max(lo, min(hi, x)),
             "affine": lambda x, gain, offset: x if isinstance(x, bool) else [v * gain + offset for v in x] if isinstance(x, list) else x * gain + offset}

def fail(node, message):
    raise ValueError(f'Line {node.get("loc", {}).get("start", {}).get("line", 1)}: {message}')

def valid_property(prop, value):
    def numeric(x):
        return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and prop.get("min", -math.inf) <= x <= prop.get("max", math.inf)
    kind = prop["type"]
    if kind in ("number", "integer"): return numeric(value) and (kind != "integer" or int(value) == value)
    if kind == "boolean": return isinstance(value, bool)
    if kind == "text": return isinstance(value, str) and len(value) <= 4000
    return isinstance(value, list) and len(value) <= 4096 and (kind != "vector" or len(value) == 3) and all(numeric(v) for v in value)

def valid_port(port, value):
    return valid_property({"type": {"float": "number", "vector": "array"}.get(port["dataType"], port["dataType"]),
                           **{k: port[k] for k in ("min", "max") if k in port}}, value) and (
        port["dataType"] not in ("array", "vector") or len(value) == math.prod(port["shape"]))

def literal(node):
    if node["type"] == "Literal" and isinstance(node.get("value"), (bool, int, float, str)):
        return node["value"]
    if node["type"] == "UnaryExpression" and node["operator"] in ("-", "+"):
        value = literal(node["argument"])
        if isinstance(value, bool) or not isinstance(value, (int, float)): fail(node, "Expected a numeric literal")
        return -value if node["operator"] == "-" else value
    if node["type"] == "ArrayExpression": return [literal(v) for v in node["elements"]]
    if node["type"] == "ObjectExpression":
        result = {}
        for p in node["properties"]:
            key = p["key"].get("name", p["key"].get("value"))
            if p["type"] != "Property" or p.get("computed") or p["kind"] != "init" or not isinstance(key, str) or key in ("constructor", "prototype", "__proto__") or key in result:
                fail(p, "Invalid declaration options")
            result[key] = literal(p["value"])
        return result
    fail(node, "Defaults/options must be literal values")

class Script:
    def __init__(self, source):
        if not isinstance(source, str) or len(source) > 32000: raise ValueError("Script exceeds 32000 characters")
        try: self.ast = esprima.parseScript(source, {"loc": True}).toDict()
        except Exception as e: raise ValueError(f"Script syntax: {e}") from None
        self.symbols, self.variables, self.states, self.inputs, self.outputs, self.keys, self.callbacks = {}, {}, {}, {}, {}, {}, {}
        count = 0
        def budget(value, depth=0):
            nonlocal count
            count += 1
            if count > 1500 or depth > 40: raise ValueError("Script exceeds syntax/depth budget")
            if isinstance(value, dict):
                for key, child in value.items():
                    if key != "loc" and isinstance(child, (dict, list)): budget(child, depth + 1)
            elif isinstance(value, list):
                for child in value: budget(child, depth + 1)
        budget(self.ast)
        def identifier(name): return isinstance(name, str) and bool(re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,63}", name)) and name not in RESERVED
        for statement in self.ast["body"]:
            if statement["type"] == "FunctionDeclaration":
                name = statement.get("id", {}).get("name")
                params = statement["params"]
                if name not in ("start", "update") or name in self.callbacks or statement.get("async") or statement.get("generator") or len(params) != (1 if name == "update" else 0) or (name == "update" and params[0].get("name") != "dt"):
                    fail(statement, "Use function start() and function update(dt) only")
                self.callbacks[name] = statement
                continue
            if statement["type"] != "VariableDeclaration": fail(statement, "Only declarations are allowed at top level")
            for decl in statement["declarations"]:
                name, call = decl.get("id", {}).get("name"), decl.get("init") or {}
                kind, args = call.get("callee", {}).get("name"), call.get("arguments", [])
                if not identifier(name) or name in self.symbols or call.get("type") != "CallExpression" or kind not in ("variable", "state", "input", "output", "key") or not 1 <= len(args) <= 2:
                    fail(decl, "Invalid or duplicate declaration")
                value, options = literal(args[0]), literal(args[1]) if len(args) == 2 else {}
                allowed = {"label"} if kind == "key" else {"label", "min", "max", "type", "unit"} if kind in ("variable", "state") else {"label", "unit", "shape", "default", "min", "max"}
                if not isinstance(options, dict) or set(options) - allowed: fail(decl, "Invalid declaration options")
                if any(k in options and (not isinstance(options[k], str) or len(options[k]) > limit) for k, limit in (("label", 200), ("unit", 100))) or any(k in options and (isinstance(options[k], bool) or not isinstance(options[k], (int, float)) or not math.isfinite(options[k])) for k in ("min", "max")) or options.get("min", -math.inf) > options.get("max", math.inf):
                    fail(decl, "Invalid label, unit or numeric range")
                self.symbols[name] = kind
                if kind == "key":
                    if value not in KEY_CODES: fail(decl, "Unsupported keyboard code")
                    self.keys[name] = {"code": value, "label": options.get("label", name)}
                elif kind in ("variable", "state"):
                    prop = {"label": options.get("label", name), "type": options.get("type", "boolean" if isinstance(value, bool) else "number" if isinstance(value, (int, float)) else "text" if isinstance(value, str) else "array"), "default": value,
                            **{k: options[k] for k in ("min", "max", "unit") if k in options}}
                    if prop["type"] not in ("number", "integer", "boolean", "text", "vector", "array") or not valid_property(prop, value): fail(decl, "Invalid variable type/default/range")
                    (self.variables if kind == "variable" else self.states)[name] = prop
                else:
                    if value not in ("boolean", "integer", "float", "vector", "array"): fail(decl, "Unsupported port type")
                    shape = options.get("shape", [3] if value == "vector" else [])
                    if not isinstance(shape, list) or len(shape) > 4 or any(not isinstance(x, int) or isinstance(x, bool) or not 1 <= x <= 1024 for x in shape) or math.prod(shape) > 4096 or (not shape if value in ("array", "vector") else bool(shape)):
                        fail(decl, "Invalid port shape")
                    port = {"id": name, "name": options.get("label", name), "dataType": value, "shape": shape, "unit": options.get("unit", ""), "direction": kind,
                            "default": options.get("default", False if value == "boolean" else [0] * math.prod(shape) if shape else 0), "updateHz": 100,
                            **{k: options[k] for k in ("min", "max") if k in options}}
                    if not valid_port(port, port["default"]): fail(decl, "Invalid port default")
                    (self.inputs if kind == "input" else self.outputs)[name] = port
        if "update" not in self.callbacks: raise ValueError("Declare function update(dt)")
        if len(self.symbols) > 100: raise ValueError("At most 100 declarations are allowed")
        def expr(n, locals_):
            typ = n["type"]
            if typ == "Literal":
                v = literal(n)
                if isinstance(v, str) and len(v) > 4000: fail(n, "Text literal too long")
                return
            if typ == "ArrayExpression":
                for item in n["elements"]: expr(item, locals_)
                return
            if typ == "Identifier":
                if n["name"] not in locals_ | {"time", "dt"} and self.symbols.get(n["name"]) not in ("variable", "state"): fail(n, f'Unknown value {n["name"]}')
                return
            if typ in ("BinaryExpression", "LogicalExpression") and n["operator"] in ("+", "-", "*", "/", "%", "<", "<=", ">", ">=", "===", "!==", "==", "!=", "&&", "||"):
                expr(n["left"], locals_); expr(n["right"], locals_); return
            if typ == "UnaryExpression" and n["operator"] in ("+", "-", "!"): expr(n["argument"], locals_); return
            if typ == "ConditionalExpression":
                for k in ("test", "consequent", "alternate"): expr(n[k], locals_)
                return
            if typ == "MemberExpression" and n.get("computed"):
                expr(n["object"], locals_); expr(n["property"], locals_); return
            if typ == "CallExpression" and len(n["arguments"]) <= 4:
                for arg in n["arguments"]: expr(arg, locals_)
                c = n["callee"]
                if c["type"] == "Identifier" and c["name"] in FUNCTIONS: return
                if c["type"] == "MemberExpression" and not c.get("computed") and c["object"]["type"] == "Identifier":
                    name, method = c["object"]["name"], c["property"]["name"]
                    if name == "Math" and method in FUNCTIONS: return
                    kind, length = self.symbols.get(name), len(n["arguments"])
                    if (kind == "input" and method == "read" and length == 0) or (kind == "output" and method == "set" and length == 1) or (kind == "key" and method in ("held", "pressed", "released") and length == 0): return
            fail(n, "Unsupported expression or API access")
        def block(statements, locals_):
            for s in statements:
                typ = s["type"]
                if typ == "EmptyStatement": continue
                if typ == "BlockStatement": block(s["body"], set(locals_)); continue
                if typ == "VariableDeclaration":
                    for d in s["declarations"]:
                        name = d["id"].get("name")
                        if not identifier(name) or name in self.symbols or name in locals_ or not d.get("init"): fail(d, "Invalid local variable")
                        expr(d["init"], locals_); locals_.add(name)
                elif typ == "IfStatement":
                    expr(s["test"], locals_)
                    block([s["consequent"]], set(locals_))
                    if s.get("alternate"): block([s["alternate"]], set(locals_))
                elif typ == "ReturnStatement" and not s.get("argument"): continue
                elif typ == "ExpressionStatement":
                    a = s["expression"]
                    if a["type"] in ("AssignmentExpression", "UpdateExpression"):
                        target = a.get("left", a.get("argument", {}))
                        name = target.get("name")
                        if target.get("type") != "Identifier" or (name not in locals_ and self.symbols.get(name) not in ("variable", "state")): fail(a, "Assign only variables/state/locals")
                        if a["type"] == "AssignmentExpression":
                            if a["operator"] not in ("=", "+=", "-=", "*=", "/=", "%="): fail(a, "Unsupported assignment")
                            expr(a["right"], locals_)
                    else: expr(a, locals_)
                else: fail(s, "Unsupported statement; loops, imports and classes are not supported")
        for callback in self.callbacks.values(): block(callback["body"]["body"], set())

class ScriptVM:
    def __init__(self, script, attachment):
        self.script, self.attachment = script, attachment
        if set(attachment.get("values", {})) != set(script.variables): raise ValueError("Script variables do not match declarations")
        self.memory = {name: copy.deepcopy(attachment["values"][name]) for name in script.variables}
        self.memory.update({name: copy.deepcopy(p["default"]) for name, p in script.states.items()})
        for name, prop in script.variables.items():
            if not valid_property(prop, self.memory[name]): raise ValueError(f"Invalid script variable {name}")
        self.seen_presses, self.seen_releases = {}, {}
    def run(self, callback, signals, time, dt, down, presses, releases):
        fn = self.script.callbacks.get(callback)
        if not fn: return {}
        outputs, locals_ = {}, {"time": time, "dt": dt}
        remaining = 3000
        def bounded(value):
            if isinstance(value, (int, float)) and (not math.isfinite(value) or abs(value) > 1e9): raise ValueError("Non-finite or excessive numeric result")
            if isinstance(value, (list, str)) and len(value) > 4096: raise ValueError("Value exceeds size budget")
            if isinstance(value, list):
                for v in value: bounded(v)
            return value
        def spend():
            nonlocal remaining
            remaining -= 1
            if remaining < 0: raise ValueError("Script instruction budget exceeded")
        def binary(op, a, b):
            if op in ("==", "==="): return type(a) == type(b) and a == b if isinstance(a, bool) or isinstance(b, bool) else a == b
            if op in ("!=", "!=="): return not binary("===", a, b)
            if op == "<": return a < b
            if op == "<=": return a <= b
            if op == ">": return a > b
            if op == ">=": return a >= b
            if op == "+" and isinstance(a, str) and isinstance(b, str): return bounded(a + b)
            if isinstance(a, bool) or isinstance(b, bool) or not isinstance(a, (int,float)) or not isinstance(b, (int,float)): raise ValueError("Arithmetic requires numbers")
            if op == "+": return bounded(a + b)
            if op == "-": return bounded(a - b)
            if op == "*": return bounded(a * b)
            if op == "/": return bounded(a / b)
            return bounded(math.fmod(a, b))
        def value(n):
            spend(); typ = n["type"]
            if typ == "Literal": return bounded(n["value"])
            if typ == "ArrayExpression": return bounded([value(x) for x in n["elements"]])
            if typ == "Identifier": return locals_.get(n["name"], self.memory.get(n["name"]))
            if typ == "UnaryExpression":
                a = value(n["argument"])
                if n["operator"] == "!": return not a
                return binary("*", a, -1 if n["operator"] == "-" else 1)
            if typ == "LogicalExpression":
                a = value(n["left"])
                return value(n["right"]) if (bool(a) if n["operator"] == "&&" else not bool(a)) else a
            if typ == "BinaryExpression": return binary(n["operator"], value(n["left"]), value(n["right"]))
            if typ == "ConditionalExpression": return value(n["consequent"] if value(n["test"]) else n["alternate"])
            if typ == "MemberExpression":
                a, index = value(n["object"]), value(n["property"])
                if not isinstance(a, (list, str)) or isinstance(index, bool) or not isinstance(index, (int,float)) or int(index) != index or not 0 <= index < len(a): raise ValueError("Index out of bounds")
                return a[int(index)]
            c, args = n["callee"], [value(arg) for arg in n["arguments"]]
            if c["type"] == "Identifier": return bounded(FUNCTIONS[c["name"]](*args))
            name, method = c["object"]["name"], c["property"]["name"]
            if name == "Math": return bounded(FUNCTIONS[method](*args))
            kind = self.script.symbols[name]
            if kind == "input": return copy.deepcopy(signals[name])
            if kind == "output":
                if not valid_port(self.script.outputs[name], args[0]): raise ValueError(f"Invalid value for output {name}")
                outputs[name] = copy.deepcopy(args[0]); return None
            code = self.script.keys[name]["code"]
            if method == "held": return code in down
            return presses.get(code, 0) > self.seen_presses.get(code, 0) if method == "pressed" else releases.get(code, 0) > self.seen_releases.get(code, 0)
        def assign(name, result):
            bounded(result)
            if name in self.memory:
                prop = self.script.variables.get(name, self.script.states.get(name))
                if not valid_property(prop, result): raise ValueError(f"Invalid assignment to {name}")
                self.memory[name] = copy.deepcopy(result)
            else: locals_[name] = result
        def block(statements):
            declared = []
            for s in statements:
                spend()
                try:
                    typ = s["type"]
                    if typ == "EmptyStatement": continue
                    if typ == "BlockStatement":
                        if block(s["body"]): return True
                    elif typ == "VariableDeclaration":
                        for d in s["declarations"]:
                            name = d["id"]["name"]
                            declared.append(name)
                            assign(name, value(d["init"]))
                    elif typ == "ReturnStatement": return True
                    elif typ == "IfStatement":
                        branch = s["consequent"] if value(s["test"]) else s.get("alternate")
                        if branch and block([branch]): return True
                    else:
                        a = s["expression"]
                        if a["type"] in ("AssignmentExpression","UpdateExpression"):
                            name = a.get("left",a.get("argument"))["name"]
                            old = locals_.get(name,self.memory.get(name))
                            result = binary("+" if a["operator"] == "++" else "-",old,1) if a["type"] == "UpdateExpression" else value(a["right"]) if a["operator"] == "=" else binary(a["operator"][0],old,value(a["right"]))
                            assign(name,result)
                        else: value(a)
                except Exception as error:
                    fail(s, str(error))
            for name in declared: locals_.pop(name, None)
            return False
        block(fn["body"]["body"])
        self.seen_presses, self.seen_releases = dict(presses), dict(releases)
        return outputs
