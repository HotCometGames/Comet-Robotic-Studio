/** Script declarations and portable, bounded interpreter IR. No renderer/physics types. */
import { parse } from 'acorn';
import type { Property, Value, Port, Endpoint, Connection } from './robotics';
import type { SceneDocument, SceneNode } from './scene';

export interface ControllerScript {
  assetId?: string;
  language: 'comet-js-v1';
  source: string;
  values: Record<string, Value>;
  inputs: Record<string, Endpoint | null>;
  outputs: Record<string, Endpoint[]>;
}
export interface ScriptVariable {
  name: string;
  property: Property;
}
export interface ScriptKey {
  name: string;
  code: string;
  label: string;
}
export type Expr = { op: string; [key: string]: unknown };
export interface ScriptProgram {
  variables: ScriptVariable[];
  states: ScriptVariable[];
  inputs: Port[];
  outputs: Port[];
  keys: ScriptKey[];
  start: Expr[];
  update: Expr[];
}
export const KEY_CODES = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
  .map((k) => `Key${k}`)
  .concat(
    [...'0123456789'].map((k) => `Digit${k}`),
    [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
      'Enter',
      'ShiftLeft',
      'ShiftRight',
      'ControlLeft',
      'ControlRight',
      'AltLeft',
      'AltRight',
    ],
  );
export const EMPTY_SCRIPT =
  '// Declare variables and references above the lifecycle functions.\nfunction update(dt) {\n  // Runs at the controller update frequency during simulation.\n}\n';
export const MOTOR_SCRIPT = `const speed = variable(4, { min: 0, max: 12, label: "Speed" });
const motor = output("float", { unit: "rad/s" });
const forward = key("KeyW", { label: "Forward" });

function update(dt) {
  if (forward.held()) {
    motor.set(speed);
  } else {
    motor.set(0);
  }
}
`;
export const SENSOR_SCRIPT = `const speed = variable(4, { min: 0, max: 12 });
const stopDistance = variable(0.5, { min: 0, max: 100 });
const distance = input("float", { unit: "m", default: 10 });
const motor = output("float", { unit: "rad/s" });

function update(dt) {
  if (distance.read() > stopDistance) {
    motor.set(speed);
  } else {
    motor.set(0);
  }
}
`;
/** Descriptive, per-wheel references used by both teaching robots. */
export function wheelDriveScript(side: 'left' | 'right') {
  const title = side === 'left' ? 'Left' : 'Right';
  const base = drivingScript(side).source;
  return createControllerScript(`// ${title} wheel drive. Robot forward = +X; left = +Y.
// Bind front${title}Motor and rear${title}Motor to the matching wheel motors.
// W/S drive; A/D turn. Releasing all keys commands zero wheel speed.
${base
  .replace(
    'const driveMotor = output("float", { unit: "rad/s" });',
    `const front${title}Motor = output("float", { unit: "rad/s", label: "Front ${side} motor" });\nconst rear${title}Motor = output("float", { unit: "rad/s", label: "Rear ${side} motor" });`,
  )
  .replace(
    /driveMotor\.set\((.*)\);/,
    `front${title}Motor.set($1);\n  rear${title}Motor.set($1);`,
  )}`);
}
const cache = new Map<string, ScriptProgram>();
const reserved = new Set([
  'dt',
  'time',
  'Math',
  'variable',
  'state',
  'input',
  'output',
  'key',
  'start',
  'update',
  'constructor',
  'prototype',
  '__proto__',
]);
const functions = new Set(['min', 'max', 'abs', 'sin', 'cos', 'sqrt', 'clamp', 'affine']);
const identifier = (name: unknown): name is string =>
  typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) && !reserved.has(name);
export function compileControllerScript(source: string): ScriptProgram {
  if (typeof source !== 'string' || source.length > 32000)
    throw new Error('Script source must be at most 32000 characters.');
  const hit = cache.get(source);
  if (hit) return hit;
  let ast: any;
  try {
    ast = parse(source, { ecmaVersion: 2017, locations: true });
  } catch (error) {
    throw new Error(`Script syntax: ${(error as Error).message}`);
  }
  let count = 0;
  const budget = (node: any, depth = 0) => {
    if (++count > 1500 || depth > 40) throw new Error('Script exceeds the syntax/depth budget.');
    if (node && typeof node === 'object')
      for (const [key, value] of Object.entries(node))
        if (!['loc', 'start', 'end'].includes(key)) {
          if (Array.isArray(value)) value.forEach((x) => budget(x, depth + 1));
          else if (value && typeof value === 'object') budget(value, depth + 1);
        }
  };
  budget(ast);
  const fail = (node: any, message: string): never => {
    throw new Error(`Line ${node.loc?.start.line ?? 1}: ${message}`);
  };
  const literal = (node: any): any => {
    if (!node) return undefined;
    if (
      node.type === 'Literal' &&
      (typeof node.value === 'string' ||
        typeof node.value === 'boolean' ||
        typeof node.value === 'number') &&
      (typeof node.value !== 'number' || Number.isFinite(node.value))
    )
      return node.value;
    if (
      node.type === 'UnaryExpression' &&
      ['-', '+'].includes(node.operator) &&
      typeof literal(node.argument) === 'number'
    )
      return node.operator === '-' ? -literal(node.argument) : literal(node.argument);
    if (node.type === 'ArrayExpression' && node.elements.length <= 4096)
      return node.elements.map(literal);
    if (node.type === 'ObjectExpression') {
      const result: Record<string, unknown> = {};
      for (const p of node.properties) {
        const key = p.key?.name ?? p.key?.value;
        if (
          p.type !== 'Property' ||
          p.computed ||
          p.kind !== 'init' ||
          typeof key !== 'string' ||
          ['__proto__', 'prototype', 'constructor'].includes(key) ||
          Object.hasOwn(result, key)
        )
          fail(p, 'Invalid declaration options.');
        result[key] = literal(p.value);
      }
      return result;
    }
    return fail(node, 'Declaration defaults/options must be literal values.');
  };
  const program: ScriptProgram = {
    variables: [],
    states: [],
    inputs: [],
    outputs: [],
    keys: [],
    start: [],
    update: [],
  };
  const symbols = new Map<string, string>(),
    callbacks = new Map<string, any>();
  for (const statement of ast.body) {
    if (statement.type === 'FunctionDeclaration') {
      const name = statement.id?.name;
      if (
        !['start', 'update'].includes(name) ||
        callbacks.has(name) ||
        statement.async ||
        statement.generator ||
        statement.params.length !== (name === 'update' ? 1 : 0) ||
        (name === 'update' && statement.params[0]?.name !== 'dt')
      )
        fail(statement, 'Use function start() and function update(dt) only.');
      callbacks.set(name, statement);
      continue;
    }
    if (statement.type !== 'VariableDeclaration')
      fail(
        statement,
        'Top-level code must declare variable(), state(), input(), output() or key().',
      );
    for (const decl of statement.declarations) {
      const name = decl.id?.name,
        call = decl.init,
        kind = call?.callee?.name;
      if (
        !identifier(name) ||
        symbols.has(name) ||
        call?.type !== 'CallExpression' ||
        !['variable', 'state', 'input', 'output', 'key'].includes(kind) ||
        call.arguments.length < 1 ||
        call.arguments.length > 2
      )
        fail(decl, 'Invalid or duplicate script declaration.');
      const value = literal(call.arguments[0]),
        options = call.arguments[1] ? literal(call.arguments[1]) : {};
      if (!options || typeof options !== 'object' || Array.isArray(options))
        fail(decl, 'Options must be an object.');
      if (
        (options.label !== undefined &&
          (typeof options.label !== 'string' || options.label.length > 200)) ||
        (options.unit !== undefined &&
          (typeof options.unit !== 'string' || options.unit.length > 100)) ||
        ['min', 'max'].some(
          (k) =>
            options[k] !== undefined &&
            (typeof options[k] !== 'number' || !Number.isFinite(options[k])),
        ) ||
        (options.min !== undefined && options.max !== undefined && options.min > options.max)
      )
        fail(decl, 'Invalid label, unit or numeric range.');
      const allowed =
        kind === 'key'
          ? ['label']
          : ['variable', 'state'].includes(kind)
            ? ['label', 'min', 'max', 'type', 'unit']
            : ['label', 'unit', 'shape', 'default', 'min', 'max'];
      if (Object.keys(options).some((k) => !allowed.includes(k)))
        fail(decl, 'Unknown declaration option.');
      symbols.set(name, kind);
      if (kind === 'key') {
        if (
          !KEY_CODES.includes(value) ||
          (options.label !== undefined && typeof options.label !== 'string')
        )
          fail(decl, 'Unsupported keyboard code.');
        program.keys.push({ name, code: value, label: options.label ?? name });
        continue;
      }
      if (kind === 'variable' || kind === 'state') {
        const type =
          options.type ??
          (typeof value === 'number'
            ? 'number'
            : typeof value === 'boolean'
              ? 'boolean'
              : typeof value === 'string'
                ? 'text'
                : 'array');
        const property: Property = {
          label: options.label ?? name,
          type,
          default: value,
          ...(options.min !== undefined ? { min: options.min } : {}),
          ...(options.max !== undefined ? { max: options.max } : {}),
          ...(options.unit ? { unit: options.unit } : {}),
        };
        if (
          !['number', 'integer', 'boolean', 'text', 'vector', 'array'].includes(type) ||
          !validProperty(property, value)
        )
          fail(decl, 'Invalid variable type, default or range.');
        (kind === 'variable' ? program.variables : program.states).push({ name, property });
        continue;
      }
      const shape = options.shape ?? (value === 'vector' ? [3] : []);
      const port: Port = {
        id: name,
        name: options.label ?? name,
        direction: kind === 'input' ? 'input' : 'output',
        dataType: value,
        shape,
        unit: options.unit ?? '',
        default:
          options.default ??
          (value === 'boolean'
            ? false
            : shape.length
              ? Array(shape.reduce((a: number, b: number) => a * b, 1)).fill(0)
              : 0),
        updateHz: 100,
        ...(options.min !== undefined ? { min: options.min } : {}),
        ...(options.max !== undefined ? { max: options.max } : {}),
      };
      if (
        !['boolean', 'integer', 'float', 'vector', 'array'].includes(value) ||
        !Array.isArray(shape) ||
        shape.length > 4 ||
        shape.some((x: any) => !Number.isInteger(x) || x < 1 || x > 1024) ||
        shape.reduce((a: number, b: number) => a * b, 1) > 4096 ||
        (['array', 'vector'].includes(value) ? !shape.length : shape.length !== 0) ||
        typeof port.unit !== 'string' ||
        !validPort(port, port.default)
      )
        fail(decl, 'Invalid port type, shape, default or range.');
      (kind === 'input' ? program.inputs : program.outputs).push(port);
    }
  }
  if (!callbacks.has('update')) throw new Error('Declare function update(dt) in the script.');
  const expr = (node: any, locals: Set<string>): Expr => {
    const line = node.loc?.start.line ?? 1;
    if (node.type === 'Literal' || node.type === 'ArrayExpression') {
      if (node.type === 'ArrayExpression')
        return { op: 'array', items: node.elements.map((x: any) => expr(x, locals)), line };
      const v = literal(node);
      if (typeof v === 'string' && v.length > 4000) fail(node, 'Text literal too long.');
      return { op: 'literal', value: v, line };
    }
    if (node.type === 'Identifier') {
      if (
        !locals.has(node.name) &&
        !['time', 'dt'].includes(node.name) &&
        !['variable', 'state'].includes(symbols.get(node.name) ?? '')
      )
        fail(node, `Unknown value ${node.name}. Read a reference with .read().`);
      return { op: 'name', name: node.name, line };
    }
    if (
      ['BinaryExpression', 'LogicalExpression'].includes(node.type) &&
      [
        '+',
        '-',
        '*',
        '/',
        '%',
        '<',
        '<=',
        '>',
        '>=',
        '===',
        '!==',
        '==',
        '!=',
        '&&',
        '||',
      ].includes(node.operator)
    )
      return {
        op: 'binary',
        operator: node.operator,
        left: expr(node.left, locals),
        right: expr(node.right, locals),
        line,
      };
    if (node.type === 'UnaryExpression' && ['-', '+', '!'].includes(node.operator))
      return { op: 'unary', operator: node.operator, value: expr(node.argument, locals), line };
    if (node.type === 'ConditionalExpression')
      return {
        op: 'conditional',
        test: expr(node.test, locals),
        yes: expr(node.consequent, locals),
        no: expr(node.alternate, locals),
        line,
      };
    if (node.type === 'MemberExpression' && node.computed)
      return {
        op: 'index',
        value: expr(node.object, locals),
        index: expr(node.property, locals),
        line,
      };
    if (node.type === 'CallExpression') {
      const call = node.callee;
      if (node.arguments.length > 4) fail(node, 'At most four arguments per call.');
      const args = node.arguments.map((x: any) => expr(x, locals));
      if (call.type === 'MemberExpression' && !call.computed && call.object.type === 'Identifier') {
        const name = call.object.name,
          method = call.property.name,
          kind = symbols.get(name);
        if (name === 'Math' && functions.has(method))
          return { op: 'call', name: method, args, line };
        if (
          (kind === 'input' && method === 'read' && args.length === 0) ||
          (kind === 'output' && method === 'set' && args.length === 1) ||
          (kind === 'key' && ['held', 'pressed', 'released'].includes(method) && args.length === 0)
        )
          return { op: 'reference', name, method, args, line };
      }
      if (call.type === 'Identifier' && functions.has(call.name))
        return { op: 'call', name: call.name, args, line };
    }
    return fail(
      node,
      'Unsupported expression. Use arithmetic, comparisons, conditions and declared references.',
    );
  };
  const block = (statements: any[], locals: Set<string>): Expr[] =>
    statements.flatMap((s: any): Expr[] => {
      const line = s.loc?.start.line ?? 1;
      if (s.type === 'EmptyStatement') return [];
      if (s.type === 'BlockStatement') return block(s.body, new Set(locals));
      if (s.type === 'VariableDeclaration')
        return s.declarations.map((decl: any) => {
          const name = decl.id?.name;
          if (!identifier(name) || symbols.has(name) || locals.has(name) || !decl.init)
            fail(decl, 'Invalid local variable.');
          const value = expr(decl.init, locals);
          locals.add(name);
          return { op: 'assign', name, value, line };
        });
      if (s.type === 'IfStatement')
        return [
          {
            op: 'if',
            test: expr(s.test, locals),
            yes: block(
              s.consequent.type === 'BlockStatement' ? s.consequent.body : [s.consequent],
              new Set(locals),
            ),
            no: s.alternate
              ? block(
                  s.alternate.type === 'BlockStatement' ? s.alternate.body : [s.alternate],
                  new Set(locals),
                )
              : [],
            line,
          },
        ];
      if (s.type === 'ReturnStatement' && !s.argument) return [{ op: 'return', line }];
      if (s.type === 'ExpressionStatement') {
        const a = s.expression;
        if (a.type === 'AssignmentExpression' || a.type === 'UpdateExpression') {
          const name = (a.left ?? a.argument)?.name;
          if (
            !identifier(name) ||
            (!locals.has(name) && !['variable', 'state'].includes(symbols.get(name) ?? ''))
          )
            fail(a, 'Assign only local, variable() or state() values.');
          if (
            a.type === 'AssignmentExpression' &&
            !['=', '+=', '-=', '*=', '/=', '%='].includes(a.operator)
          )
            fail(a, 'Unsupported assignment.');
          const value =
            a.type === 'UpdateExpression'
              ? {
                  op: 'binary',
                  operator: a.operator === '++' ? '+' : '-',
                  left: { op: 'name', name, line },
                  right: { op: 'literal', value: 1, line },
                  line,
                }
              : a.operator === '='
                ? expr(a.right, locals)
                : {
                    op: 'binary',
                    operator: a.operator[0],
                    left: { op: 'name', name, line },
                    right: expr(a.right, locals),
                    line,
                  };
          return [{ op: 'assign', name, value, line }];
        }
        return [{ op: 'expression', value: expr(a, locals), line }];
      }
      return fail(
        s,
        'Unsupported statement. Loops, imports, classes, eval and arbitrary API access are not supported.',
      );
    });
  for (const [name, fn] of callbacks)
    program[name as 'start' | 'update'] = block(fn.body.body, new Set());
  if (symbols.size > 100) throw new Error('A script can declare at most 100 variables/references.');
  if (cache.size > 200) cache.clear();
  cache.set(source, program);
  return program;
}
// Kept here to avoid circular runtime imports between scene/robotics/script validation.
export function validProperty(p: Property, value: unknown): boolean {
  const n = (x: unknown) =>
    typeof x === 'number' &&
    Number.isFinite(x) &&
    (p.min === undefined || (typeof p.min === 'number' && x >= p.min)) &&
    (p.max === undefined || (typeof p.max === 'number' && x <= p.max));
  if (p.type === 'number' || p.type === 'integer')
    return n(value) && (p.type !== 'integer' || Number.isInteger(value));
  if (p.type === 'boolean') return typeof value === 'boolean';
  if (p.type === 'text') return typeof value === 'string' && value.length <= 4000;
  return (
    Array.isArray(value) &&
    (p.type !== 'vector' || value.length === 3) &&
    value.length <= 4096 &&
    value.every(n)
  );
}
export function validPort(p: Port, value: unknown) {
  return (
    validProperty(
      {
        label: p.name,
        type:
          p.dataType === 'float'
            ? 'number'
            : p.dataType === 'vector' || p.dataType === 'array'
              ? 'array'
              : p.dataType,
        default: p.default,
        min: p.min,
        max: p.max,
      } as Property,
      value,
    ) &&
    (!['array', 'vector'].includes(p.dataType) ||
      (Array.isArray(value) && value.length === p.shape.reduce((a, b) => a * b, 1)))
  );
}
export function createControllerScript(source = EMPTY_SCRIPT): ControllerScript {
  const p = compileControllerScript(source);
  return {
    language: 'comet-js-v1',
    source,
    values: Object.fromEntries(
      p.variables.map((v) => [v.name, structuredClone(v.property.default)]),
    ),
    inputs: Object.fromEntries(p.inputs.map((v) => [v.id, null])),
    outputs: Object.fromEntries(p.outputs.map((v) => [v.id, []])),
  };
}
export function scriptPorts(node: SceneNode): Port[] | null {
  if (!node.module?.script) return null;
  const p = compileControllerScript(node.module.script.source);
  return [...p.inputs, ...p.outputs].map((port) => ({
    ...port,
    updateHz: Number(node.module!.values.updateHz ?? 100),
  }));
}
export function logicalConnections(scene: SceneDocument): Connection[] {
  const result = [...(scene.robotics?.connections ?? [])];
  for (const node of scene.nodes)
    if (node.module?.script) {
      const script = node.module.script;
      for (const [name, from] of Object.entries(script.inputs))
        if (from)
          result.push({
            id: `${node.id}:input:${name}`,
            from,
            to: { moduleId: node.id, portId: name },
          });
      for (const [name, targets] of Object.entries(script.outputs))
        for (const target of targets)
          result.push({
            id: `${node.id}:output:${name}:${target.moduleId}:${target.portId}`,
            from: { moduleId: node.id, portId: name },
            to: target,
          });
    }
  return result;
}
export function drivingScript(
  side: 'left' | 'right' | 'both' = 'both',
  names = { left: 'leftMotor', right: 'rightMotor' },
): ControllerScript {
  const declarations = `const ${names.left} = output("float", { unit: "rad/s" });\nconst ${names.right} = output("float", { unit: "rad/s" });`;
  const source = `const speed = variable(4, { min: 0, max: 12, label: "Speed" });
${side === 'both' ? declarations : 'const driveMotor = output("float", { unit: "rad/s" });'}
const forward = key("KeyW", { label: "Forward" });
const reverse = key("KeyS", { label: "Reverse" });
const turnLeft = key("KeyA", { label: "Turn left" });
const turnRight = key("KeyD", { label: "Turn right" });

function update(dt) {
  let drive = 0;
  if (forward.held()) drive = speed;
  if (reverse.held()) drive = -speed;
  let turn = 0;
  if (turnLeft.held()) turn = speed;
  if (turnRight.held()) turn = -speed;
  ${side === 'both' ? `${names.left}.set(drive - turn);\n  ${names.right}.set(drive + turn);` : `driveMotor.set(drive ${side === 'left' ? '-' : '+'} turn);`}
}
`;
  return createControllerScript(source);
}
