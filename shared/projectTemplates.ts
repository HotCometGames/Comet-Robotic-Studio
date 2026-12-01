import { createScene, parseScene } from './scene';
import { createRoboticsProject, createRoverProject } from './robots';
import { createCarWorkshop, applyCarBuildStep } from './carLesson';

export const PROJECT_TEMPLATES = [
  {
    id: 'blank',
    name: 'Blank project',
    description: 'A ground plane and a rigid body. Build your own scene.',
    tag: 'START FROM SCRATCH',
  },
  {
    id: 'robotics',
    name: 'Empty robotics project',
    description: 'An empty workshop with ground, ready for modules and scripts.',
    tag: 'START FROM SCRATCH',
  },
  {
    id: 'rover',
    name: 'Modular rover',
    description: 'A four-wheel rover with keyboard drive scripts and simulated sensors.',
    tag: 'TEMPLATE',
  },
  {
    id: 'car',
    name: 'Car bot',
    description: 'A complete car assembly with four wheel motors and drive scripts.',
    tag: 'TEMPLATE',
  },
] as const;
export type ProjectTemplate = (typeof PROJECT_TEMPLATES)[number]['id'];
export function validProjectName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value === value.trim() &&
    value.length > 0 &&
    value.length <= 80 &&
    !/[<>:"/\\|?*\u0000-\u001f]/.test(value) &&
    !/[. ]$/.test(value) &&
    value !== '.' &&
    value !== '..' &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value)
  );
}
export function createProjectTemplate(template: ProjectTemplate, name: string) {
  if (!validProjectName(name))
    throw new Error(
      'Choose a valid project name (up to 80 characters, without path separators or reserved filenames).',
    );
  let scene;
  switch (template) {
    case 'blank':
      scene = createScene(name);
      break;
    case 'robotics':
      scene = createRoboticsProject(name);
      break;
    case 'rover':
      scene = createRoverProject();
      break;
    case 'car': {
      const workshop = createCarWorkshop();
      for (let step = 1; step <= 5; step++) applyCarBuildStep(workshop.scene, workshop.ids, step);
      scene = workshop.scene;
      break;
    }
    default:
      throw new Error('Unknown project template.');
  }
  scene.name = name;
  return parseScene(scene);
}
