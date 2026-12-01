import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { createRoverProject } = require('../dist-electron/shared/robots.js');
const { parseScene } = require('../dist-electron/shared/scene.js');
const { createCarWorkshop, applyCarBuildStep } = require('../dist-electron/shared/carLesson.js');
mkdirSync('examples', { recursive: true });
writeFileSync(
  'examples/modular-rover.comet',
  JSON.stringify(parseScene(createRoverProject()), null, 2) + '\n',
);
console.log('Generated the modular rover example.');
const car = createCarWorkshop('car-lesson');
for (let step = 1; step <= 5; step++) applyCarBuildStep(car.scene, car.ids, step);
const chassis = car.scene.nodes.find((n) => n.id === car.ids.chassis);
chassis.module.values.mass = 4;
chassis.physics.mass = 4;
writeFileSync(
  'examples/primitive-car.comet',
  JSON.stringify(parseScene(car.scene), null, 2) + '\n',
);
console.log('Generated the completed car bot lesson example.');
