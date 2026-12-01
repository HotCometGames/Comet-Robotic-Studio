import unittest
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from controller_script import Script, ScriptVM


class ControllerScriptTests(unittest.TestCase):
    def vm(self, source, values=None):
        return ScriptVM(Script(source), {"values": values or {}})

    def run_vm(self, vm, callback="update", signals=None, down=None, presses=None, releases=None):
        return vm.run(callback, signals or {}, 0.2, 0.01, down or set(), presses or {}, releases or {})

    def test_state_conditions_and_keyboard_edges(self):
        vm = self.vm('''const ticks = state(0); const sensor = input("float");
            const motor = output("float"); const button = key("Space");
            function start() { ticks = 10; }
            function update(dt) {
                if (button.pressed()) ticks += 1;
                if (button.released()) ticks += 2;
                if (sensor.read() > 1 && button.held()) motor.set(ticks);
                else motor.set(0);
            }''')
        self.run_vm(vm, "start")
        self.assertEqual(self.run_vm(vm, signals={"sensor": 2}, down={"Space"}, presses={"Space": 1}), {"motor": 11})
        self.assertEqual(self.run_vm(vm, signals={"sensor": 2}, down={"Space"}, presses={"Space": 1}), {"motor": 11})
        self.assertEqual(self.run_vm(vm, signals={"sensor": 2}, presses={"Space": 1}, releases={"Space": 1}), {"motor": 0})
        self.assertEqual(vm.memory["ticks"], 13)

    def test_rejects_unbounded_and_host_code(self):
        for source in (
            'function update(dt) { while(true) {} }',
            'function update(dt) { window.alert(1); }',
            'function update(dt) { eval("1"); }',
            'function update(dt) { let x = 1; x.constructor(); }',
            'const x = variable(1, {min: 2}); function update(dt) {}',
        ):
            with self.subTest(source=source), self.assertRaises(ValueError):
                Script(source)

    def test_runtime_errors_are_reported_and_output_values_validated(self):
        for expression in ('1 / 0', 'sqrt(-1)', '100', 'true'):
            vm = self.vm(f'const motor = output("float", {{min: -10, max: 10}}); function update(dt) {{ motor.set({expression}); }}')
            with self.subTest(expression=expression), self.assertRaises(ValueError):
                self.run_vm(vm)

    def test_local_block_scope(self):
        vm = self.vm('''const motor = output("float"); function update(dt) {
            let x = 1;
            if (true) { x = 3; let inner = 9; }
            { let inner = 4; x += inner; }
            motor.set(x);
        }''')
        self.assertEqual(self.run_vm(vm), {"motor": 7})
