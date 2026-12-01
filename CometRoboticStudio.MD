# Comet Robotic Studio — Project Vision and Development Instructions

## 1. Project Overview

I want to develop a standalone, downloadable desktop application that simplifies, accelerates, and unifies the development of robotics, particularly intelligent and AI-powered robotics.

Think of this application as Unity or Unreal Engine, but specifically designed for robotics development rather than video game development.

Robotics development currently involves many disconnected processes, including mechanical design, hardware configuration, embedded programming, physics simulation, machine learning, testing, and physical deployment. I want to combine these processes into one cohesive, extensible development environment.

The application should allow developers to:

- Assemble virtual robots using reusable modules.
- Import existing robot designs and 3D models.
- Create custom hardware and software modules.
- Program robotic behavior using scripts.
- Simulate robots in physically accurate environments.
- Train neural networks using reinforcement learning and other machine learning techniques.
- Evaluate and debug robot behavior.
- Export trained models and software for physical hardware.
- Save and reuse robot designs, modules, scripts, models, and training environments across projects.
- Eventually share these resources through a community asset marketplace.

The long-term goal is to establish a software ecosystem in which advancements made by one robotics developer can directly benefit other developers.

This project should be treated as the foundation of a potential future robotics software company, not merely a small demonstration application.

## 2. Fundamental Design Principles

The following principles should influence all architectural decisions:

- Modularity: Components should be independently developed, configured, replaced, and reused.
- Hardware independence: The software should not require an NVIDIA GPU or a specific hardware manufacturer.
- Local-first development: Core functionality should run locally without requiring cloud services.
- Extensibility: Developers should be able to introduce custom modules, controllers, training algorithms, and hardware integrations.
- Interoperability: Established robotics and machine learning standards should be supported wherever practical.
- Separation of concerns: Rendering, physics, scripting, training, hardware communication, and project management should remain separate systems.
- Portability: Robot definitions and training data should not be permanently tied to one simulation engine.
- Developer control: The application should provide a visual development environment with significant scripting capabilities, rather than being strictly no-code.
- Safety: Physical deployment must include compatibility validation, bounded commands, and independent safety controls.

Do not build a custom physics engine, rendering engine, or machine learning framework from scratch. Use established libraries for these functions.

Do not build this application as a Unity extension or require users to install Unity.

## 3. Proposed Technology Stack

Use the following technologies as the initial architectural direction, unless there is a compelling technical reason to choose an alternative.

### Desktop application and frontend

- Electron for the standalone desktop application.
- React for the user interface.
- TypeScript for frontend application logic.
- Three.js for interactive 3D visualization.
- React Three Fiber where useful.
- Monaco Editor for integrated script editing.
- A suitable state management library for editor and project state.

### Backend

- Python for the core robotics runtime.
- MuJoCo for robotics physics and simulation.
- MuJoCo's MjSpec API for programmatically constructing robot models.
- PyTorch for machine learning.
- Gymnasium for standardized reinforcement learning environments.
- Stable-Baselines3 or another compatible reinforcement learning library for initial training support.
- Local IPC or WebSocket communication between the frontend and backend.

### Data and interoperability

- JSON or YAML for project, robot, and module definitions.
- GLTF/GLB for visual 3D assets.
- URDF for importing existing robot descriptions.
- MJCF for MuJoCo simulation models.
- ONNX as a potential model interchange format.
- LeRobot-compatible dataset formats where appropriate.
- Potential ROS 2 integration in future versions.

The entire application should eventually be packaged into a downloadable installer containing the necessary frontend and backend dependencies.

The core physics simulation must work on a CPU without requiring CUDA or an NVIDIA GPU. Hardware acceleration should be optional.

## 4. Application Interface

The application should have a professional desktop interface inspired by development environments such as Unity, Unreal Engine, Blender, and Visual Studio Code.

It should not look like a generic website or dashboard.

The main editor should contain:

### Top toolbar

- Project name.
- File and editing menus.
- Save and load controls.
- Undo and redo.
- Play, pause, reset, and stop simulation controls.
- Workspace selection.
- Application settings.

### Hierarchy panel

A hierarchical tree representing the current scene and robot components.

Example:

    Scene
      Environment
        Ground
        Target
      Robot
        Chassis
          Left Wheel
          Right Wheel
          Distance Sensor
          Camera
        Controller

Users should be able to select, rename, duplicate, delete, reorder, and organize components.

### 3D viewport

An interactive Three.js viewport where users can:

- Orbit, pan, and zoom the camera.
- Select objects.
- Move, rotate, and scale visual components where appropriate.
- View a ground grid and coordinate axes.
- Assemble robots from modules.
- Inspect robots and environments.
- Observe running simulations.
- Toggle between perspective and orthographic views.
- Eventually visualize collision geometry, joint axes, sensor ranges, and debugging information.

### Inspector panel

Display editable properties of the selected object or module.

Properties may include:

- Name.
- Position.
- Rotation.
- Geometry.
- Mass.
- Friction.
- Joint configuration.
- Sensor configuration.
- Actuator configuration.
- Input and output ports.
- Attached scripts.
- Custom module parameters.

The inspector should be generated dynamically based on the selected module's property definitions.

### Asset and module browser

A searchable library containing:

- Hardware modules.
- Structural components.
- Sensors.
- Actuators.
- Computing modules.
- Robot assemblies.
- Complete robots.
- Scripts.
- AI models.
- Training environments.
- Materials and meshes.

Users should eventually be able to drag assets directly into the hierarchy or viewport.

### Console and diagnostics

Display:

- Application logs.
- Script output.
- Errors and warnings.
- Simulation status.
- Model compilation errors.
- Training progress.
- Runtime diagnostics.

The interface should eventually support resizable and dockable panels.

## 5. Application Workspaces

The studio should eventually contain the following workspaces.

### Build Workspace

Used to assemble robots, configure modules, edit environments, attach scripts, and define relationships between components.

### Programming Workspace

Used to write behavior scripts, configure computing modules, connect data inputs and outputs, and define robotic controllers.

### Simulation Workspace

Used to run robots in virtual environments, inspect physical behavior, manually test controllers, and debug problems.

### Training Workspace

Used to configure machine learning models, define observations and actions, create reward functions, run training, and evaluate performance.

### Deployment Workspace

Used to configure compatible physical hardware, validate connections, export controllers and models, and prepare software for deployment.

Not all of these workspaces need to be implemented in the initial version.

## 6. Core Robotics Framework

The most important part of the application is its underlying robotics framework.

The visual editor should be an interface for manipulating this framework, rather than being the framework itself.

Define the following fundamental entities:

### Module

An independently reusable hardware or software component.

Examples include a camera, distance sensor, servo motor, wheel, computing board, or object detection model.

### Assembly

A reusable collection of interconnected modules.

Examples include a robotic arm, drivetrain, gripper, or sensor array.

### Robot

A complete robotic system containing modules, assemblies, controllers, and configuration information.

### Controller

A program or model that processes observations and produces actions.

### Environment

A virtual scene containing robots, terrain, objects, lighting, and physics configuration.

### Task

An objective that defines what a robot is attempting to accomplish, including observations, rewards, termination conditions, and success criteria.

### Skill

A reusable implementation of a robotic capability.

A skill may consist of a traditional algorithm, a trained neural network, a collection of other skills, or a combination of these.

These entities should have persistent identifiers, version information, and serializable definitions.

## 7. Modular Component System

The module system is one of the primary features that differentiates this application.

Every module should have a standardized definition that may include:

- Unique identifier.
- Name and description.
- Version.
- Category.
- Author.
- Dependencies.
- Visual representation.
- Physical geometry.
- Collision geometry.
- Mass and inertia.
- Attachment points.
- Configurable properties.
- Input ports.
- Output ports.
- Simulation implementation.
- Hardware implementation.
- Capability metadata.

Modules should not be permanently tied to one simulation backend.

The same module should be able to have separate implementations for simulation and physical hardware while exposing a consistent interface to the developer.

For example, a virtual camera and a physical camera should provide data through a compatible camera interface.

An example conceptual module definition:

```json
{
  "id": "standard_servo",
  "name": "Servo Motor",
  "version": "1.0.0",
  "category": "actuator",
  "visual": {
    "mesh": "servo.glb"
  },
  "physics": {
    "mass": 0.05,
    "jointType": "hinge",
    "jointLimits": [-90, 90]
  },
  "inputs": [
    {
      "name": "target_angle",
      "type": "float",
      "unit": "degrees"
    }
  ],
  "outputs": [
    {
      "name": "current_angle",
      "type": "float",
      "unit": "degrees"
    }
  ],
  "implementations": {
    "simulation": "simulation.py",
    "hardware": "hardware.py"
  }
}
```

This is an illustrative schema, not a finalized specification.

The actual system should also support:

- Data types and tensor shapes.
- Units and coordinate frames.
- Update frequencies.
- Input validation.
- Compatible connections.
- Default parameter values.
- Module lifecycle management.
- Runtime errors.
- Version compatibility.

Module definitions and module instances must be separate. Multiple instances of the same module should be able to have different configurations.

## 8. Robot Assembly System

Users should be able to assemble robots visually using modules from the asset library.

A robot is represented internally as a structured graph containing components and their relationships.

Distinguish between:

- Structural parent-child relationships.
- Physical joints and constraints.
- Logical input/output connections.
- Controller assignments.
- Hardware communication relationships.

These relationships are not necessarily identical.

For example, a camera might be physically attached to a chassis but logically connected to a computer vision controller.

The assembly system should support reusable assemblies and eventually provide module attachment points and compatibility validation.

## 9. Physics Simulation System

Use MuJoCo as the initial physics backend.

MuJoCo should handle:

- Rigid-body dynamics.
- Gravity.
- Collisions.
- Friction.
- Joint constraints.
- Actuators.
- Physical sensors.
- Virtual camera observations.
- Simulation stepping.

Create a robot compiler that translates the application's internal robot and environment definitions into a MuJoCo-compatible model.

The intended pipeline is:

    User assembles robot
        ↓
    Internal robot definition
        ↓
    Robot compiler
        ↓
    MuJoCo model
        ↓
    Physics simulation
        ↓
    Simulation state
        ↓
    Three.js visualization

The application should maintain a stable mapping between internal object identifiers and their corresponding MuJoCo bodies, joints, sensors, and actuators.

The simulation backend should expose an abstraction similar to:

```python
class SimulationBackend:
    def compile(self, scene):
        pass

    def reset(self):
        pass

    def step(self, timestep):
        pass

    def get_observations(self):
        pass

    def apply_actions(self, actions):
        pass

    def get_transforms(self):
        pass

    def close(self):
        pass
```

This allows future support for alternative simulation engines.

MuJoCo should be the authoritative source of physical state during simulation. Three.js should visualize that state rather than run a separate competing physics simulation.

Explicitly account for differences in coordinate systems, units, rotation conventions, and object hierarchies.

## 10. Editor and Simulation Separation

The application should have distinct editing and simulation states.

In edit mode:

- Objects can be modified freely.
- Changes affect the saved project configuration.
- Physics does not need to run.
- Three.js displays the editable scene.

In simulation mode:

- The project configuration is compiled into a physics model.
- Physics is calculated by MuJoCo.
- Object transforms are synchronized with Three.js.
- Controllers and simulated sensors become active.
- Simulation state remains separate from the saved project state.

Stopping a simulation should restore the original editor configuration unless the user explicitly chooses to apply supported changes.

Physics stepping, rendering, sensor sampling, controller execution, and telemetry should have independently configurable update frequencies.

Training should be able to run without rendering a viewport.

## 11. Scripting and Computing Modules

Users should be able to attach scripts to modules and robots, similar to how components and scripts are attached to GameObjects in Unity.

Python should initially be the primary scripting language.

Scripts should support lifecycle events conceptually similar to:

```python
class RobotScript:
    def on_initialize(self):
        pass

    def on_start(self):
        pass

    def on_update(self, delta_time):
        pass

    def on_reset(self):
        pass

    def on_stop(self):
        pass
```

The runtime should provide controlled APIs for accessing:

- Robot modules.
- Sensor observations.
- Module properties.
- Actuator commands.
- Simulation information.
- Logging.
- Events.

Computing modules should act as logical processing units that receive information from input modules, perform computation, and communicate with output modules.

An example data flow:

    Camera ──────────┐
    Distance Sensor ─┼── Controller ── Left Motor
    Orientation ─────┘              └─ Right Motor

Controllers should support:

- Traditional programming.
- Neural networks.
- Computer vision algorithms.
- PID controllers.
- State machines.
- Behavior trees.
- Combinations of different approaches.

Do not require every robot to use a neural network.

The system should eventually provide a visual interface for configuring connections between module inputs and outputs.

## 12. Neural Network and AI Training System

The application should provide an integrated environment for training robotic AI models.

Users should be able to select the observations provided to a model, define the model's action space, configure the network architecture, and specify how the resulting actions are interpreted.

For reinforcement learning, the workflow should be:

    Robot and environment configuration
        ↓
    Observation processing
        ↓
    Neural network policy
        ↓
    Action processing
        ↓
    Simulation step
        ↓
    Reward and termination evaluation
        ↓
    Training algorithm updates model

Users should be able to define:

- Observation spaces.
- Action spaces.
- Observation normalization.
- Action translation.
- Reward functions.
- Episode reset behavior.
- Episode termination conditions.
- Success criteria.
- Neural network architectures.
- Learning algorithms.
- Hyperparameters.

Initially, support simple numeric observations and small neural networks. More advanced observations such as camera images, audio, and multimodal data can be introduced later.

The initial trainer should preferably integrate an established reinforcement learning library rather than implement a custom learning algorithm.

### Training configuration

The training system should eventually support:

- Parallel simulation environments.
- Adjustable simulation speed.
- CPU and optional GPU training.
- Headless training.
- Selective visualization.
- Model checkpoints.
- Saving and resuming training.
- Evaluation runs.
- Configurable training duration.
- Random seeds.
- Environment randomization.

### Training dashboard

Display metrics such as:

- Training steps.
- Episode rewards.
- Episode lengths.
- Success rates.
- Loss values where applicable.
- Simulation speed.
- Training duration.
- Resource utilization.

Users should be able to save trained models and associate them with the robot, task, and environment used during training.

## 13. Local Asset and Package Library

Modules, assemblies, robots, controllers, scripts, trained models, skills, and environments should be reusable across projects.

The application should initially implement a local asset library supporting:

- Importing and exporting asset packages.
- Searching and filtering assets.
- Asset metadata.
- Version information.
- Dependency tracking.
- Reusable project templates.
- Compatibility validation.

Asset definitions should be designed with future distribution in mind.

Eventually, this system could expand into an online community marketplace where developers can publish, download, purchase, and sell robotics assets.

Do not implement the online marketplace during the initial prototype.

Community scripts and packages must not be trusted automatically. The future package system will need permissions, dependency verification, and safe execution boundaries.

## 14. Physical Hardware Deployment

The long-term objective is to make transferring a simulated robot's software onto compatible physical hardware as straightforward as possible.

The application should eventually support:

- Mapping logical modules to physical devices.
- Configuring hardware drivers.
- Selecting computing hardware.
- Configuring communication interfaces.
- Mapping input and output ports.
- Exporting controller software.
- Exporting compatible trained models.
- Hardware calibration.
- Deployment validation.
- Runtime telemetry.

Hardware platforms may eventually include Arduino-compatible microcontrollers, ESP32, Raspberry Pi, embedded computers, and ROS 2 systems.

Do not assume that every computing platform can execute every model. Deployment must account for memory, processing requirements, supported operations, and runtime constraints.

Separate high-level AI inference from low-level hardware control where appropriate.

Physical deployment should require explicit validation and independent safety mechanisms. Unvalidated AI models or downloaded scripts should never have unrestricted access to physical actuators.

Physical deployment is not required for the initial simulation-focused prototype.

## 15. Long-Term Vision: Transferable Robotic Intelligence

A major long-term ambition of this project is to make robotic intelligence reusable across different physical robot designs.

Imagine an AI system that understands the world and has learned various skills but can be placed into a new robotic body with limited additional training.

The analogy is a person playing a new video game. The person already understands navigation, objects, objectives, and interactions. They primarily need to learn the controls of the new character.

I want to eventually investigate whether robotic intelligence can similarly separate general knowledge and capabilities from the physical embodiment of a robot.

A potential architecture could contain:

1. High-level reasoning and task planning.
2. General world understanding.
3. A searchable library of robotic skills.
4. Embodiment-specific adaptation.
5. Low-level hardware control.

For example, a high-level objective could be decomposed into reusable subtasks such as:

- Recognize an object.
- Locate an object.
- Navigate to a destination.
- Manipulate an object.
- Verify task completion.

The system could discover compatible skills based on the capabilities of the robot.

Possible future approaches include:

- Retrieving and composing independently trained skills.
- Training generalist models on datasets from different robots.
- Embodiment-specific adaptation layers.
- Transfer learning.
- Hierarchical reinforcement learning.
- Vision-language-action models.
- Hybrid systems combining planning, learned policies, and traditional controllers.

The exact architecture for transferable intelligence has not been decided.

Do not attempt to implement general-purpose transferable robotic intelligence now.

Instead, design the underlying module, task, skill, and data systems so that this research remains possible in the future.

## 16. Training Data and Experience Collection

The platform should eventually preserve more than trained model weights.

Training experiences should be recorded in standardized, reusable formats whenever practical and with user control over data collection.

Potential information includes:

- Robot morphology.
- Robot configuration.
- Sensor specifications.
- Actuator specifications.
- Observations.
- Actions.
- Resulting robot states.
- Timestamps.
- Task descriptions.
- Rewards.
- Success and failure labels.
- Environment configuration.
- Training parameters.
- Model architecture.
- Model checkpoints.
- Evaluation results.
- Human demonstrations.
- Data provenance and licensing.
- Whether data was collected in simulation or reality.

The long-term purpose is to create an ecosystem of robotics development data that could support future research into reusable skills and cross-embodiment learning.

Separate large datasets from lightweight project metadata. Data collection should be optional and configurable.

## 17. Software Architecture

Organize the codebase into clearly separated systems.

A proposed repository structure:

```text
robotics-studio/
  apps/
    desktop/
      electron/
      src/
        components/
        editor/
        viewport/
        hierarchy/
        inspector/
        assets/
        workspaces/
        services/
        state/

  backend/
    robotics/
      core/
      modules/
      assemblies/
      controllers/
      projects/
      simulation/
        backends/
        mujoco/
      training/
      datasets/
      deployment/
      scripting/
      communication/

  packages/
    schemas/
    module-specification/
    shared-types/

  assets/
    modules/
    robots/
    environments/
    meshes/

  examples/

  tests/

  docs/
```

This structure can be modified if there is a more maintainable approach.

The frontend should communicate with the backend through a documented API.

The internal project representation should be independent of Three.js and MuJoCo.

Use shared schemas to ensure that TypeScript and Python interpret project definitions consistently.

Do not use frontend scene objects as the sole source of truth for robot definitions.

Implement robust validation and error handling between subsystems.

## 18. Initial Minimum Viable Product

The initial objective is to create a functional foundation, not implement the entire long-term vision.

The first version should demonstrate the following complete workflow:

1. Launch the standalone desktop application.
2. Create or open a project.
3. View a 3D environment.
4. Add components from a predefined module library.
5. Assemble a simple robot.
6. Select and modify component properties.
7. Save and reload the project.
8. Compile the project into a MuJoCo simulation.
9. Start, pause, reset, and stop simulation.
10. Visualize the resulting physics state in the 3D viewport.
11. Read simulated sensor observations.
12. Execute a simple controller script.
13. Communicate controller outputs to simulated actuators.
14. Eventually train and evaluate a small reinforcement learning policy.

The first example robot should be a simple simulated wheeled rover.

The initial environment should contain a ground plane, simple obstacles, and a target.

Start with simple primitive geometry instead of complex custom 3D assets.

### Explicitly exclude from the initial version

- Online marketplace.
- Cloud training.
- General-purpose robotic intelligence.
- Universal hardware deployment.
- Advanced mechanical CAD.
- Custom physics engines.
- Custom rendering engines.
- Multiplayer collaboration.
- Large vision-language-action models.

These features should remain future possibilities rather than initial requirements.

## 19. Development Milestones

### Phase 1: Application foundation

- Set up the Electron, React, and TypeScript application.
- Create a professional editor layout.
- Implement a Three.js viewport.
- Implement object selection and transformation controls.
- Implement hierarchy and inspector panels.
- Establish project state management.
- Implement basic project saving and loading.

### Phase 2: Core robotics framework

- Establish project and module schemas.
- Implement module definitions and instances.
- Implement the local module registry.
- Implement robot assemblies.
- Create basic structural, sensor, joint, and actuator modules.
- Establish component relationships and unique identifiers.

### Phase 3: Physics integration

- Set up the Python backend.
- Establish frontend-backend communication.
- Integrate MuJoCo.
- Implement the initial robot compiler.
- Synchronize simulation transforms with Three.js.
- Implement simulation controls.
- Validate coordinate systems and physical properties.

### Phase 4: Scripting and control

- Implement standardized input/output interfaces.
- Implement controller execution.
- Integrate Python scripting.
- Implement module lifecycle events.
- Add runtime logging and sensor inspection.
- Demonstrate control of the simulated rover.

### Phase 5: AI training

- Implement Gymnasium-compatible environments.
- Integrate a reinforcement learning library.
- Implement configurable observations and actions.
- Implement reward and termination scripts.
- Add training metrics and model checkpoints.
- Demonstrate a trained rover reaching a target.

### Phase 6: Reusability and evaluation

- Implement reusable robot and module packages.
- Implement model metadata.
- Add evaluation tools.
- Record standardized training experiences.
- Experiment with transferring a trained behavior between related simulated robots.

### Future phases

- Hardware deployment.
- Alternative simulation backends.
- Advanced machine learning.
- Community package distribution.
- Cloud services.
- Transferable robotic intelligence.

## 20. Instructions for Development

When developing this application:

- Prioritize maintainability, extensibility, and clear architectural boundaries.
- Avoid prematurely implementing future features.
- Use established libraries instead of reinventing existing technology.
- Verify library APIs and compatibility against official documentation.
- Keep frontend and backend responsibilities separate.
- Make architecture decisions explicit and document their reasoning.
- Avoid unnecessary abstractions that do not serve an existing or foreseeable requirement.
- Implement working functionality instead of nonfunctional placeholder buttons.
- Maintain consistent naming conventions and strong typing.
- Include meaningful error messages.
- Add tests for important schemas, project serialization, module compilation, and runtime communication.
- Keep simulation and rendering independently testable.
- Document installation, development, and packaging procedures.
- Clearly distinguish implemented features from proposed future features.
- Do not assume that CPU simulation guarantees fast training for every workload.
- Do not introduce a mandatory NVIDIA dependency.

Before beginning implementation, examine the existing repository if one exists.

Identify technical risks, dependency requirements, and architectural decisions that should be established early.

Create a phased implementation plan, but do not attempt to generate the entire application in one implementation pass.

Begin by establishing the application foundation and a minimal end-to-end simulation integration.

The earliest technical proof of concept should verify that a simple internal scene definition can be compiled into MuJoCo, stepped through physics, and accurately visualized in Three.js.

Once that integration is working, expand the editor and modular robotics framework around it.

The ultimate objective is to build a professional, extensible robotics development platform that can grow from a small independent application into a comprehensive ecosystem for robotics engineering and artificial intelligence.
