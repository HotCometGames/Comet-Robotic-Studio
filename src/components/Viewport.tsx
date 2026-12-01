import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Edges, GizmoHelper, GizmoViewport, Grid, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { TransformControls as ThreeTransformControls } from 'three/addons/controls/TransformControls.js';
import { useEditor } from '../store';
import type { SceneNode } from '../../shared/scene';
import { previewLocalMatrix } from '../sceneTransforms';
import { definitionFor } from '../../shared/robotics';
import { snapNearest, localAttachmentPosition } from '../robotActions';
import { requestAddModule as addModule } from '../moduleCreation';
import { draggedDefinition, finishNodeDrag } from '../drag';
import { CarTutorial } from './CarTutorial';
import { Focus, Globe2, Magnet } from 'lucide-react';

function SceneObject({
  node,
  register,
  guard,
}: {
  node: SceneNode;
  register: (id: string, object: THREE.Group | null) => void;
  guard: React.RefObject<() => boolean>;
}) {
  const scene = useEditor((s) => s.scene);
  const selected = useEditor((s) => s.selectedId === node.id);
  const frame = useEditor((s) => s.frame);
  const showAttachments = useEditor((s) => s.attachmentsVisible);
  const definition = definitionFor(scene, node);
  const dimensions = (node.module?.values.dimensions ??
    (node.module ? [0.12, 0.12, 0.12] : [1, 1, 1])) as [number, number, number];
  const ref = useRef<THREE.Group>(null);
  const matrix = useMemo(
    () => (frame ? previewLocalMatrix(node, scene, frame) : undefined),
    [frame, node, scene],
  );
  useEffect(() => {
    register(node.id, ref.current);
    return () => register(node.id, null);
  }, [node.id, register]);
  return (
    <group
      ref={ref}
      name={node.id}
      position={node.transform.position}
      rotation={node.transform.rotation}
      scale={node.transform.scale}
      matrix={matrix}
      matrixAutoUpdate={!frame}
      visible={node.visible}
    >
      {node.kind !== 'group' && (
        <mesh
          castShadow
          receiveShadow
          onClick={(event) => {
            event.stopPropagation();
            if (!guard.current()) useEditor.getState().select(node.id);
          }}
        >
          {node.kind === 'box' && <boxGeometry args={dimensions} />}
          {node.kind === 'sphere' && (
            <sphereGeometry
              key={dimensions.join(',')}
              args={[0.5, 32, 24]}
              onUpdate={(geometry) => {
                if (!geometry.userData.dimensions) {
                  geometry.scale(...dimensions);
                  geometry.userData.dimensions = true;
                }
              }}
            />
          )}
          {node.kind === 'cylinder' && (
            <cylinderGeometry
              args={[dimensions[0] / 2, dimensions[0] / 2, dimensions[2], 32]}
              onUpdate={(geometry) => {
                if (!geometry.userData.zUp) {
                  geometry.rotateX(Math.PI / 2);
                  geometry.userData.zUp = true;
                }
              }}
            />
          )}
          {node.kind === 'plane' && <planeGeometry args={[1, 1]} />}
          <meshStandardMaterial
            color={node.color}
            roughness={0.65}
            metalness={0.12}
            side={node.kind === 'plane' ? THREE.DoubleSide : THREE.FrontSide}
          />
          {selected && <Edges color="#72b8ff" threshold={25} />}
        </mesh>
      )}
      {showAttachments &&
        definition?.attachments.map((point) => (
          <group
            key={point.id}
            position={localAttachmentPosition(node, point, scene)}
            rotation={point.rotation}
          >
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                useEditor.getState().select(node.id);
              }}
            >
              <sphereGeometry args={[0.035, 10, 8]} />
              <meshBasicMaterial color={selected ? '#ffcf75' : '#63efd0'} depthTest={false} />
            </mesh>
            <axesHelper args={[0.12]} />
          </group>
        ))}
      {node.kind === 'group' && selected && <axesHelper args={[1.4]} />}
      {scene.nodes
        .filter((n) => n.parentId === node.id)
        .map((child) => (
          <SceneObject key={child.id} node={child} register={register} guard={guard} />
        ))}
    </group>
  );
}
function SelectionGizmo({
  target,
  snap,
  guard,
}: {
  target: THREE.Group;
  snap: boolean;
  guard: React.RefObject<() => boolean>;
}) {
  const mode = useEditor((s) => s.mode);
  const { camera, gl, controls: orbit, invalidate } = useThree();
  const gizmo = useMemo(() => new ThreeTransformControls(camera), [camera]);
  useEffect(() => {
    gizmo.connect(gl.domElement);
    let consumed = false;
    const beginPointer = () => {
      consumed = false;
    };
    const beginGizmo = () => {
      consumed = true;
    };
    gl.domElement.addEventListener('pointerdown', beginPointer, true);
    gizmo.addEventListener('mouseDown', beginGizmo);
    // Suppress the subsequent R3F click on geometry behind a gizmo drag.
    guard.current = () => consumed || gizmo.dragging || gizmo.axis !== null;
    const change = () => invalidate();
    const dragging = (event: { value: unknown }) => {
      if (orbit) (orbit as unknown as { enabled: boolean }).enabled = !event.value;
    };
    const commit = () => {
      const p = target.position,
        e = target.rotation,
        s = target.scale;
      useEditor.getState().update(target.name, {
        transform: {
          position: p.toArray(),
          rotation: [e.x, e.y, e.z],
          scale: [s.x, s.y, s.z].map((v) => Math.min(10000, Math.max(0.001, v))) as [
            number,
            number,
            number,
          ],
        },
      });
      if (
        useEditor.getState().attachmentsVisible &&
        useEditor.getState().scene.nodes.find((n) => n.id === target.name)?.module
      )
        snapNearest(target.name);
    };
    gizmo.addEventListener('change', change);
    gizmo.addEventListener('dragging-changed', dragging);
    gizmo.addEventListener('mouseUp', commit);
    return () => {
      guard.current = () => false;
      if (orbit) (orbit as unknown as { enabled: boolean }).enabled = true;
      gizmo.removeEventListener('change', change);
      gizmo.removeEventListener('dragging-changed', dragging);
      gizmo.removeEventListener('mouseUp', commit);
      gizmo.removeEventListener('mouseDown', beginGizmo);
      gl.domElement.removeEventListener('pointerdown', beginPointer, true);
      gizmo.disconnect();
    };
  }, [gizmo, gl, orbit, target, guard, invalidate]);
  useEffect(() => {
    gizmo.attach(target);
    return () => {
      gizmo.detach();
    };
  }, [gizmo, target]);
  useEffect(() => {
    gizmo.setMode(mode);
    gizmo.setSpace(mode === 'scale' ? 'local' : 'world');
    gizmo.setSize(0.85);
    gizmo.setTranslationSnap(snap ? 0.25 : null);
    gizmo.setRotationSnap(snap ? Math.PI / 12 : null);
    gizmo.setScaleSnap(snap ? 0.1 : null);
  }, [gizmo, mode, snap]);
  useEffect(() => () => gizmo.dispose(), [gizmo]);
  return <primitive object={gizmo.getHelper()} />;
}
function World({
  focus,
  snap,
  guard,
}: {
  focus: number;
  snap: boolean;
  guard: React.RefObject<() => boolean>;
}) {
  const scene = useEditor((s) => s.scene);
  const selected = useEditor((s) => s.selectedId);
  const status = useEditor((s) => s.status);
  const objects = useRef(new Map<string, THREE.Group>());
  const [target, setTarget] = useState<THREE.Group | null>(null);
  const controls = useRef<any>(null);
  const { camera } = useThree();
  useEffect(() => {
    const frameObject = (event: Event) => {
      const id = (event as CustomEvent<{ id: string }>).detail?.id;
      const object = objects.current.get(id);
      if (!object) return;
      object.updateWorldMatrix(true, true);
      const box = new THREE.Box3();
      // Meshes only: editor axes/gizmos must not inflate the teaching camera bounds.
      object.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.geometry.computeBoundingBox();
        if (child.geometry.boundingBox)
          box.union(child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld));
      });
      const center = box.isEmpty()
        ? new THREE.Vector3(0, 0, 0.35)
        : box.getCenter(new THREE.Vector3());
      const distance = box.isEmpty()
        ? 4
        : Math.max(3, box.getSize(new THREE.Vector3()).length() * 2.2);
      controls.current?.target.copy(center);
      camera.position
        .copy(center)
        .add(new THREE.Vector3(1, -1.4, 1.05).normalize().multiplyScalar(distance));
      controls.current?.update();
    };
    window.addEventListener('comet:frame-object', frameObject);
    return () => window.removeEventListener('comet:frame-object', frameObject);
  }, [camera]);
  const register = useMemo(
    () => (id: string, object: THREE.Group | null) => {
      if (object) objects.current.set(id, object);
      else objects.current.delete(id);
      if (id === useEditor.getState().selectedId) setTarget(object);
    },
    [],
  );
  useEffect(() => {
    setTarget(selected ? (objects.current.get(selected) ?? null) : null);
  }, [selected, scene.nodes]);
  useEffect(() => {
    const object = selected ? objects.current.get(selected) : null;
    const center = object
      ? new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3())
      : new THREE.Vector3(0, 0, 1);
    if (!Number.isFinite(center.x)) center.set(0, 0, 1);
    controls.current?.target.copy(center);
    camera.position.copy(center).add(new THREE.Vector3(6, -8, 6));
    controls.current?.update();
  }, [focus]); // Focus explicitly, not on every selection.
  return (
    <>
      <color attach="background" args={['#171d27']} />
      <ambientLight intensity={0.65} />
      <hemisphereLight args={['#c5dcff', '#39414d', 1.6]} />
      <directionalLight
        position={[5, -4, 10]}
        intensity={2.5}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={15}
        shadow-camera-bottom={-15}
        shadow-bias={-0.0005}
      />
      <Grid
        args={[100, 100]}
        rotation={[Math.PI / 2, 0, 0]}
        position={[0, 0, 0.002]}
        cellSize={1}
        sectionSize={5}
        cellColor="#48566b"
        sectionColor="#647894"
        fadeDistance={40}
        fadeStrength={1.5}
        infiniteGrid
      />
      {scene.nodes
        .filter((n) => !n.parentId)
        .map((node) => (
          <SceneObject key={node.id} node={node} register={register} guard={guard} />
        ))}
      <OrbitControls
        ref={controls}
        makeDefault
        minDistance={0.25}
        maxDistance={200}
        target={[0, 0, 1]}
      />
      {target && target.visible && status === 'editing' && (
        <SelectionGizmo target={target} snap={snap} guard={guard} />
      )}
      <GizmoHelper alignment="bottom-right" margin={[65, 65]}>
        <GizmoViewport axisColors={['#e57a82', '#8ecb9a', '#82b8f8']} labelColor="#111827" />
      </GizmoHelper>
    </>
  );
}
class ViewportBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    if (this.state.error)
      return (
        <div className="viewport-fallback">
          <h3>3D viewport unavailable</h3>
          <p>{this.state.error}</p>
          <p>Check GPU/WebGL support. Project editing and saving remain available.</p>
        </div>
      );
    return this.props.children;
  }
}
export function Viewport() {
  const [focus, setFocus] = useState(0);
  const [snap, setSnap] = useState(false);
  const guard = useRef<() => boolean>(() => false);
  const status = useEditor((s) => s.status);
  const dropCamera = useRef<THREE.Camera | null>(null);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLSelectElement ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      if (event.key.toLowerCase() === 'f') setFocus((n) => n + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <section
      className="viewport"
      aria-label="3D viewport"
      onDragOver={(e) => {
        if (status === 'editing' && draggedDefinition(e.dataTransfer)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDrop={(e) => {
        const definition = draggedDefinition(e.dataTransfer);
        if (status !== 'editing' || !definition || !dropCamera.current) return;
        e.preventDefault();
        const bounds = e.currentTarget.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(
          new THREE.Vector2(
            ((e.clientX - bounds.left) / bounds.width) * 2 - 1,
            (-(e.clientY - bounds.top) / bounds.height) * 2 + 1,
          ),
          dropCamera.current,
        );
        const point =
          ray.ray.intersectPlane(
            new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.5),
            new THREE.Vector3(),
          ) ?? new THREE.Vector3(0, 0, 0.5);
        addModule(definition, null, point.toArray());
        finishNodeDrag();
      }}
    >
      <div className="viewport-top">
        <span>
          <Globe2 size={14} /> Perspective <span className="muted">/</span> Lit
        </span>
        <div>
          <button
            title="Snap to grid (0.25 m / 15°)"
            aria-label="Toggle snapping"
            className={snap ? 'active icon-button' : 'icon-button'}
            onClick={() => setSnap(!snap)}
          >
            <Magnet size={15} />
          </button>
          <button
            title="Focus selection (F)"
            aria-label="Focus selection"
            className="icon-button"
            onClick={() => setFocus((n) => n + 1)}
          >
            <Focus size={16} />
          </button>
        </div>
      </div>
      <ViewportBoundary>
        <Canvas
          onCreated={(state) => {
            dropCamera.current = state.camera;
          }}
          shadows
          camera={{ position: [8, -11, 8], up: [0, 0, 1], fov: 45, near: 0.05, far: 500 }}
          onPointerMissed={() => {
            if (!guard.current()) useEditor.getState().select(null);
          }}
          gl={{ antialias: true }}
        >
          <World focus={focus} snap={snap} guard={guard} />
        </Canvas>
      </ViewportBoundary>
      <CarTutorial />
      <div className="viewport-caption">
        <span className={`dot ${status === 'running' ? 'green' : ''}`} />
        {status === 'editing' ? 'EDIT MODE' : 'PHYSICS PREVIEW'}
        <span className="muted">Z-up · meters</span>
      </div>
      <div className="viewport-help">
        Orbit <kbd>LMB</kbd> <span>·</span> Pan <kbd>RMB</kbd> <span>·</span> Zoom <kbd>Scroll</kbd>{' '}
        <span>·</span> Focus <kbd>F</kbd>
      </div>
    </section>
  );
}
