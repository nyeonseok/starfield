/**
 * SpaceTree — a 3D "space" canvas with a jelly-physics radial node tree on top.
 *
 * Everything lives in this one file on purpose: scene, starfield, layout,
 * spring physics, shaders, node meshes, edges, labels, and the 2D/zoom UI.
 * Drop it into any React + three.js project and render <SpaceTree />.
 *
 *   deps: three @react-three/fiber @react-three/drei @react-three/postprocessing
 *
 * The parent element must have a real height (the wrapper is 100%/100%).
 *
 * Sections:
 *   1. Public types
 *   2. Tuning — every knob worth touching lives here
 *   3. Layout (authoring tree -> flat positioned tree)
 *   4. Physics runtime (the spring "jelly chain")
 *   5. Shaders
 *   6. Scene pieces (starfield, nodes, edges, labels)
 *   7. Camera / UI (2D toggle, zoom slider)
 *   8. <SpaceTree /> — the exported entry point
 *   9. Demo data
 */

import { Html, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

/* ------------------------------------------------------------------ *
 * 1. Public types
 * ------------------------------------------------------------------ */

export type SpaceNodeType = "root" | "decision" | "task" | "issue";

/** Authoring shape — this is all you write to feed the tree. */
export interface SpaceTreeNode {
  id: string;
  type: SpaceNodeType;
  title: string;
  children?: SpaceTreeNode[];
}

export interface SpaceTreeProps {
  /** Tree to render. Defaults to the built-in demo tree. */
  data?: SpaceTreeNode;
  /** Extra styles merged onto the wrapper div. */
  style?: React.CSSProperties;
  className?: string;
  /** Hide the bottom-right zoom slider. */
  hideZoomControl?: boolean;
  /** Hide the top-right 2D/3D toggle. */
  hideViewModeToggle?: boolean;
}

/* ------------------------------------------------------------------ *
 * 2. Tuning
 * ------------------------------------------------------------------ */

const BACKGROUND_COLOR = "#000006";
const EDGE_COLOR = "#7fd8ff";
const FONT_STACK = "'Pretendard', 'Segoe UI', system-ui, -apple-system, sans-serif";

const CAMERA_START: [number, number, number] = [10, 8, 22];
const MIN_DISTANCE = 6;
const MAX_DISTANCE = 70;

/** Starfield shell around the origin. */
const STAR_COUNT = 6000;
const STAR_INNER_RADIUS = 60;
const STAR_OUTER_RADIUS = 400;

interface NodeVisual {
  radius: number;
  /** Base surface tone. */
  baseColor: string;
  /** Secondary tone: bands (planets) or core flicker mix (star). */
  bandColor: string;
  /** Fresnel rim / corona tint. */
  glowColor: string;
}

const NODE_VISUALS: Record<SpaceNodeType, NodeVisual> = {
  root: { radius: 1.2, baseColor: "#a855f7", bandColor: "#f5d0fe", glowColor: "#e879f9" },
  decision: { radius: 0.8, baseColor: "#3b6fdd", bandColor: "#8fd6ff", glowColor: "#4f8dff" },
  task: { radius: 0.6, baseColor: "#178f7c", bandColor: "#7dffe0", glowColor: "#2fe6c8" },
  issue: { radius: 0.4, baseColor: "#dc2626", bandColor: "#fee2e2", glowColor: "#f87171" },
};

/** Softer & wobblier further from the root, so the lag cascades down the tree. */
const SPRING_BY_TYPE: Record<SpaceNodeType, { stiffness: number; damping: number }> = {
  root: { stiffness: 130, damping: 16 },
  decision: { stiffness: 70, damping: 9 },
  task: { stiffness: 48, damping: 7 },
  issue: { stiffness: 34, damping: 5.5 },
};

/** Base radius of the circle a parent's children are placed on. */
const CHILD_RING_BASE_RADIUS = 2.4;
/** Extra radius per child beyond 3, so crowded parents spread wider. */
const CHILD_RING_RADIUS_PER_EXTRA_CHILD = 0.75;

/**
 * As the camera pulls back, deeper node types fade out first (issue -> task ->
 * decision -> root), so the tree declutters progressively instead of turning
 * into a wall of text. `issue.start` sits above the default camera distance
 * (~26) so nothing fades at the initial view, and `root.end` sits comfortably
 * below MAX_DISTANCE so the root label reliably disappears before full zoom-out.
 */
const LABEL_FADE_DISTANCE: Record<SpaceNodeType, { start: number; end: number }> = {
  issue: { start: 27, end: 36 },
  task: { start: 36, end: 45 },
  decision: { start: 46, end: 54 },
  root: { start: 55, end: 62 },
};

/** Node types rendered as instanced "planets" (everything except the root star). */
const PLANET_TYPES: SpaceNodeType[] = ["decision", "task", "issue"];

/* ------------------------------------------------------------------ *
 * 3. Layout
 * ------------------------------------------------------------------ */

interface FlatNode {
  id: string;
  type: SpaceNodeType;
  title: string;
  parentId?: string;
  /** Offset from the *parent*, not world space — the physics adds the parent's
   * live position each frame, so this only has to be computed once. */
  localOffset: THREE.Vector3;
}

interface FlatTree {
  rootId: string;
  /** Top-down order (parents always precede their children). */
  order: FlatNode[];
  byType: Record<SpaceNodeType, FlatNode[]>;
  edges: { parentId: string; childId: string }[];
}

/** Deterministic 0..1 hash, so each parent's ring gets a stable-but-varied rotation. */
function hash01(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return (h % 1000) / 1000;
}

/** Builds a radial ("mind-map") layout: each node's children are spread in a
 * full circle around it, with ring radius growing with the child count. */
function buildFlatTree(input: SpaceTreeNode): FlatTree {
  const order: FlatNode[] = [];
  const edges: FlatTree["edges"] = [];
  const byType: Record<SpaceNodeType, FlatNode[]> = {
    root: [],
    decision: [],
    task: [],
    issue: [],
  };

  const place = (
    node: SpaceTreeNode,
    worldPos: THREE.Vector3,
    parentWorld?: THREE.Vector3,
    parentId?: string,
  ) => {
    const flat: FlatNode = {
      id: node.id,
      type: node.type,
      title: node.title,
      parentId,
      localOffset: parentWorld ? worldPos.clone().sub(parentWorld) : worldPos.clone(),
    };
    order.push(flat);
    byType[node.type].push(flat);
    if (parentId) edges.push({ parentId, childId: node.id });

    const children = node.children ?? [];
    if (children.length === 0) return;

    const rotationOffset = hash01(node.id) * Math.PI * 2;
    const radius =
      CHILD_RING_BASE_RADIUS +
      NODE_VISUALS[node.type].radius +
      Math.max(0, children.length - 3) * CHILD_RING_RADIUS_PER_EXTRA_CHILD;

    children.forEach((child, index) => {
      const angle = rotationOffset + (Math.PI * 2 * index) / children.length;
      const zJitter = Math.sin(angle * 2 + hash01(child.id) * 10) * radius * 0.18;
      const childWorld = new THREE.Vector3(
        worldPos.x + Math.cos(angle) * radius,
        worldPos.y + Math.sin(angle) * radius,
        worldPos.z + zJitter,
      );
      place(child, childWorld, worldPos, node.id);
    });
  };

  place(input, new THREE.Vector3(0, 0, 0));
  return { rootId: input.id, order, byType, edges };
}

/* ------------------------------------------------------------------ *
 * 4. Physics runtime
 * ------------------------------------------------------------------ */

interface NodeRuntimeState {
  id: string;
  type: SpaceNodeType;
  parentId?: string;
  localOffset: THREE.Vector3;
  current: THREE.Vector3;
  velocity: THREE.Vector3;
}

interface TreeRuntime {
  nodeStates: Map<string, NodeRuntimeState>;
  order: string[];
  beginDrag: (id: string) => void;
  updateDragPoint: (point: THREE.Vector3) => void;
  endDrag: () => void;
}

const MAX_DELTA = 1 / 30;

/**
 * Owns the spring simulation for the whole tree. Every node springs toward
 * (parent's live position + its fixed local offset); the dragged node springs
 * toward the pointer instead. Because each level's target depends on the level
 * above's *already-lagging* position, the "jelly chain" follow effect falls out
 * of the recursion for free — no per-level special-casing.
 */
function useTreeRuntime(flat: FlatTree): TreeRuntime {
  const nodeStates = useMemo(() => {
    const states = new Map<string, NodeRuntimeState>();
    for (const node of flat.order) {
      const parentState = node.parentId ? states.get(node.parentId) : undefined;
      const worldPos = parentState
        ? parentState.current.clone().add(node.localOffset)
        : node.localOffset.clone();
      states.set(node.id, {
        id: node.id,
        type: node.type,
        parentId: node.parentId,
        localOffset: node.localOffset,
        current: worldPos,
        velocity: new THREE.Vector3(),
      });
    }
    return states;
  }, [flat]);

  const order = useMemo(() => flat.order.map((n) => n.id), [flat]);

  const draggingIdRef = useRef<string | null>(null);
  const dragTargetRef = useRef(new THREE.Vector3());
  const targetScratch = useRef(new THREE.Vector3()).current;
  const forceScratch = useRef(new THREE.Vector3()).current;

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, MAX_DELTA);
    for (const id of order) {
      const state = nodeStates.get(id)!;

      let target: THREE.Vector3;
      if (id === draggingIdRef.current) {
        target = dragTargetRef.current;
      } else if (state.parentId) {
        const parentState = nodeStates.get(state.parentId)!;
        target = targetScratch.copy(parentState.current).add(state.localOffset);
      } else {
        target = state.current;
      }

      const { stiffness, damping } = SPRING_BY_TYPE[state.type];
      forceScratch
        .copy(target)
        .sub(state.current)
        .multiplyScalar(stiffness)
        .addScaledVector(state.velocity, -damping);

      state.velocity.addScaledVector(forceScratch, dt);
      state.current.addScaledVector(state.velocity, dt);
    }
  }, 0);

  return {
    nodeStates,
    order,
    beginDrag: (id) => {
      draggingIdRef.current = id;
      const state = nodeStates.get(id);
      if (state) dragTargetRef.current.copy(state.current);
    },
    updateDragPoint: (point) => dragTargetRef.current.copy(point),
    endDrag: () => {
      draggingIdRef.current = null;
    },
  };
}

/* ------------------------------------------------------------------ *
 * 5. Shaders
 * ------------------------------------------------------------------ */

/** Shared by the root star (plain Mesh) and the planets (InstancedMesh).
 * three.js defines `USE_INSTANCING` only for InstancedMesh, so one source
 * serves both without a branch at the call site. */
const nodeVertexShader = /* glsl */ `
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  void main() {
    vLocalPos = position;

    #ifdef USE_INSTANCING
      vec4 worldPos = instanceMatrix * vec4(position, 1.0);
      vec3 worldNormal = normalize(mat3(instanceMatrix) * normal);
    #else
      vec4 worldPos = vec4(position, 1.0);
      vec3 worldNormal = normalize(normal);
    #endif

    vWorldNormal = worldNormal;
    vWorldPos = worldPos.xyz;

    vec4 mvPosition = modelViewMatrix * worldPos;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const noiseFn = /* glsl */ `
  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  }

  float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }
`;

/** Two-tone banded surface + fresnel atmosphere rim — a small glowing planet. */
const planetFragmentShader = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uBandColor;
  uniform vec3 uGlowColor;
  uniform float uTime;

  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  ${noiseFn}

  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    vec3 spinPos = vLocalPos;
    float angle = uTime * 0.15;
    spinPos.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * spinPos.xz;

    float bandNoise = noise(spinPos * 2.5);
    float bands = sin(spinPos.y * 4.0 + bandNoise * 2.2) * 0.5 + 0.5;
    vec3 surfaceColor = mix(uBaseColor, uBandColor, bands * 0.5 + bandNoise * 0.15);

    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.5);
    gl_FragColor = vec4(surfaceColor + uGlowColor * fresnel * 1.3, 1.0);
  }
`;

/** Bright flickering core + wide corona — a small star/sun. */
const starFragmentShader = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uBandColor;
  uniform vec3 uGlowColor;
  uniform float uTime;

  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;

  ${noiseFn}

  void main() {
    vec3 normal = normalize(vWorldNormal);
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    float flicker = noise(vLocalPos * 3.0 + vec3(0.0, 0.0, uTime * 0.7));
    vec3 core = mix(uBaseColor, uBandColor, flicker * 0.4) * (0.8 + 0.45 * flicker);

    float fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 1.8);
    gl_FragColor = vec4(core + uGlowColor * fresnel * 2.1, 1.0);
  }
`;

const starfieldVertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  varying float vPhase;
  varying float vSpeed;
  void main() {
    vPhase = aPhase;
    vSpeed = aSpeed;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * (300.0 / -mvPosition.z);
  }
`;

const starfieldFragmentShader = /* glsl */ `
  uniform float uTime;
  varying float vPhase;
  varying float vSpeed;
  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float dist = length(centered);
    if (dist > 0.5) discard;
    float circle = smoothstep(0.5, 0.0, dist);
    float twinkle = 0.5 + 0.5 * sin(uTime * vSpeed + vPhase);
    gl_FragColor = vec4(mix(vec3(0.75, 0.82, 1.0), vec3(1.0), twinkle), circle * mix(0.35, 1.0, twinkle));
  }
`;

/** Uniform block shared by the star and planet materials. */
function makeNodeUniforms(visual: NodeVisual) {
  return {
    uBaseColor: { value: new THREE.Color(visual.baseColor) },
    uBandColor: { value: new THREE.Color(visual.bandColor) },
    uGlowColor: { value: new THREE.Color(visual.glowColor) },
    uTime: { value: 0 },
  };
}

/* ------------------------------------------------------------------ *
 * 6. Scene pieces
 * ------------------------------------------------------------------ */

/** Built once per module load (not per render) and shared across every mount —
 * the positions are random but never change, so there's nothing to recompute. */
let starfieldGeometry: THREE.BufferGeometry | null = null;

function getStarfieldGeometry(): THREE.BufferGeometry {
  if (starfieldGeometry) return starfieldGeometry;

  const positions = new Float32Array(STAR_COUNT * 3);
  const sizes = new Float32Array(STAR_COUNT);
  const phases = new Float32Array(STAR_COUNT);
  const speeds = new Float32Array(STAR_COUNT);
  const rand = Math.random;

  for (let i = 0; i < STAR_COUNT; i++) {
    const radius = THREE.MathUtils.lerp(STAR_INNER_RADIUS, STAR_OUTER_RADIUS, Math.cbrt(rand()));
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(THREE.MathUtils.lerp(-1, 1, rand()));

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);

    sizes[i] = THREE.MathUtils.lerp(0.6, 2.2, rand());
    phases[i] = rand() * Math.PI * 2;
    speeds[i] = THREE.MathUtils.lerp(0.4, 1.6, rand());
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geo.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
  starfieldGeometry = geo;
  return geo;
}

/** Thousands of twinkling points on a spherical shell around the origin.
 * Twinkle and size falloff run entirely in the shader — the only per-frame JS
 * cost is bumping a single `uTime` uniform. */
function Starfield() {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const geometry = getStarfieldGeometry();
  const uniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  useFrame((_, delta) => {
    if (materialRef.current) materialRef.current.uniforms.uTime.value += delta;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={starfieldVertexShader}
        fragmentShader={starfieldFragmentShader}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

/** The only draggable node. Dragging moves it across a camera-facing plane;
 * every other node follows via the spring simulation in `runtime`. */
function RootNode({
  id,
  runtime,
  controlsRef,
}: {
  id: string;
  runtime: TreeRuntime;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  /** Non-null only while dragging; frozen at pointer-down so the plane doesn't
   * follow the node (which would feed its own motion back into the drag). */
  const [dragPlane, setDragPlane] = useState<{
    origin: THREE.Vector3;
    quaternion: THREE.Quaternion;
  } | null>(null);
  const { camera } = useThree();
  const visual = NODE_VISUALS.root;
  const uniforms = useMemo(() => makeNodeUniforms(visual), [visual]);

  useFrame((_, delta) => {
    const state = runtime.nodeStates.get(id);
    if (state && meshRef.current) meshRef.current.position.copy(state.current);
    if (materialRef.current) materialRef.current.uniforms.uTime.value += delta;
  }, 1);

  const endDrag = () => {
    runtime.endDrag();
    if (controlsRef.current) controlsRef.current.enabled = true;
    setDragPlane(null);
  };

  // Catches pointerup that lands outside the drag plane (or outside the window).
  useEffect(() => {
    if (!dragPlane) return;
    window.addEventListener("pointerup", endDrag);
    return () => window.removeEventListener("pointerup", endDrag);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragPlane]);

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const state = runtime.nodeStates.get(id);
    if (!state) return;
    setDragPlane({ origin: state.current.clone(), quaternion: camera.quaternion.clone() });
    runtime.beginDrag(id);
    if (controlsRef.current) controlsRef.current.enabled = false;
  };

  return (
    <>
      <mesh ref={meshRef} onPointerDown={handlePointerDown}>
        <sphereGeometry args={[visual.radius, 48, 48]} />
        <shaderMaterial
          ref={materialRef}
          uniforms={uniforms}
          vertexShader={nodeVertexShader}
          fragmentShader={starFragmentShader}
          toneMapped={false}
        />
      </mesh>
      {dragPlane && (
        // Invisible camera-facing plane that turns pointer moves into world points.
        <mesh
          position={dragPlane.origin}
          quaternion={dragPlane.quaternion}
          onPointerMove={(event) => runtime.updateDragPoint(event.point)}
          onPointerUp={endDrag}
          onPointerLeave={endDrag}
        >
          <planeGeometry args={[1000, 1000]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}
    </>
  );
}

/** Every non-root node of one type as a single InstancedMesh — they share
 * geometry/material and differ only by position, so it's one draw call per
 * type instead of one per node. */
function PlanetNodes({
  type,
  nodes,
  runtime,
}: {
  type: SpaceNodeType;
  nodes: FlatNode[];
  runtime: TreeRuntime;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const visual = NODE_VISUALS[type];
  const uniforms = useMemo(() => makeNodeUniforms(visual), [visual]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (mesh) {
      for (let i = 0; i < nodes.length; i++) {
        const state = runtime.nodeStates.get(nodes[i].id);
        if (!state) continue;
        dummy.position.copy(state.current);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (materialRef.current) materialRef.current.uniforms.uTime.value += delta;
  }, 1);

  if (nodes.length === 0) return null;

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, nodes.length]}>
      <sphereGeometry args={[visual.radius, 32, 32]} />
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={nodeVertexShader}
        fragmentShader={planetFragmentShader}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/** Every parent-child connection as one LineSegments draw call, with the
 * vertex buffer rewritten in place each frame from the live node positions. */
function TreeEdges({ edges, runtime }: { edges: FlatTree["edges"]; runtime: TreeRuntime }) {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(edges.length * 6), 3));
    return geo;
  }, [edges]);

  useFrame(() => {
    const attr = geometry.getAttribute("position") as THREE.BufferAttribute;
    const array = attr.array as Float32Array;

    for (let i = 0; i < edges.length; i++) {
      const parent = runtime.nodeStates.get(edges[i].parentId);
      const child = runtime.nodeStates.get(edges[i].childId);
      if (!parent || !child) continue;

      const o = i * 6;
      array[o] = parent.current.x;
      array[o + 1] = parent.current.y;
      array[o + 2] = parent.current.z;
      array[o + 3] = child.current.x;
      array[o + 4] = child.current.y;
      array[o + 5] = child.current.z;
    }
    attr.needsUpdate = true;
  }, 1);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial
        color={EDGE_COLOR}
        transparent
        opacity={0.55}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
        depthWrite={false}
      />
    </lineSegments>
  );
}

/** A title tag floating just under its node. Position and opacity are driven
 * imperatively from the shared physics state, same as the meshes and edges, so
 * it tracks drag/spring motion without triggering React re-renders. */
function NodeLabel({ node, runtime }: { node: FlatNode; runtime: TreeRuntime }) {
  const groupRef = useRef<THREE.Group>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const visual = NODE_VISUALS[node.type];
  const fadeRange = LABEL_FADE_DISTANCE[node.type];
  const { camera } = useThree();

  useFrame(() => {
    const state = runtime.nodeStates.get(node.id);
    if (!state || !groupRef.current) return;

    groupRef.current.position.copy(state.current);
    groupRef.current.position.y -= visual.radius + 0.35;

    const distance = camera.position.distanceTo(state.current);
    const opacity = 1 - THREE.MathUtils.smoothstep(distance, fadeRange.start, fadeRange.end);
    if (wrapperRef.current) {
      wrapperRef.current.style.opacity = opacity.toString();
      wrapperRef.current.style.display = opacity < 0.02 ? "none" : "block";
    }
  }, 1);

  return (
    <group ref={groupRef}>
      {/* drei's `pointerEvents` prop is a no-op outside `transform` mode — the
          wrapper div only picks up pointer-events via `style`. Without this the
          label div sits (invisibly) over the canvas and steals pointermove
          events whenever the cursor crosses it mid-drag, freezing the drag
          target until the cursor clears it, which reads as a sudden jump. */}
      <Html center pointerEvents="none" style={{ pointerEvents: "none" }} zIndexRange={[10, 0]}>
        <div
          ref={wrapperRef}
          style={{
            textAlign: "center",
            pointerEvents: "none",
            userSelect: "none",
            transition: "opacity 0.12s linear",
          }}
        >
          <div
            style={{
              width: 6,
              height: 6,
              margin: "0 auto 4px",
              borderRadius: "50%",
              background: visual.glowColor,
              boxShadow: `0 0 6px 1px ${visual.glowColor}`,
            }}
          />
          <div
            style={{
              display: "inline-block",
              width: "max-content",
              maxWidth: 160,
              padding: "3px 9px",
              borderRadius: 999,
              background: "rgba(6, 8, 20, 0.55)",
              border: `1px solid ${visual.glowColor}66`,
              backdropFilter: "blur(3px)",
              color: "#f2f4ff",
              fontSize: 11,
              fontFamily: FONT_STACK,
              letterSpacing: "0.01em",
              lineHeight: 1.35,
              whiteSpace: "normal",
              wordBreak: "keep-all",
              overflowWrap: "break-word",
              textShadow: `0 0 8px ${visual.glowColor}55`,
            }}
          >
            {node.title}
          </div>
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ *
 * 7. Camera / UI
 * ------------------------------------------------------------------ */

/** drei doesn't export the impl type usefully across versions, so derive it. */
type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;

/** Logic-only: on entering 2D, snaps the (still-perspective) camera to look
 * straight down the Z axis at whatever point/distance it was already at, and
 * disables rotation so it can only be panned/zoomed — reading as a flat
 * node-graph view without the cost/risk of swapping camera types. Leaving 2D
 * just re-enables rotation from wherever the view currently sits. */
function ViewModeController({
  is2D,
  controlsRef,
}: {
  is2D: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const { camera } = useThree();

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (is2D) {
      const distance = camera.position.distanceTo(controls.target);
      camera.up.set(0, 1, 0);
      camera.position.set(controls.target.x, controls.target.y, controls.target.z + distance);
      controls.enableRotate = false;
    } else {
      controls.enableRotate = true;
    }
    controls.update();
  }, [is2D, camera, controlsRef]);

  return null;
}

const pillStyle: React.CSSProperties = {
  border: "1px solid rgba(127, 216, 255, 0.4)",
  background: "rgba(6, 8, 20, 0.55)",
  backdropFilter: "blur(3px)",
  color: "#f2f4ff",
  cursor: "pointer",
};

/** Top-right pill that flips between free-orbiting 3D and a locked front-on 2D
 * view, for users who find tumbling 3D navigation uncomfortable. */
function ViewModeToggle({ is2D, onToggle }: { is2D: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      style={{
        ...pillStyle,
        position: "absolute",
        top: 24,
        right: 24,
        zIndex: 20,
        padding: "8px 18px",
        borderRadius: 999,
        fontSize: 13,
        fontFamily: FONT_STACK,
        letterSpacing: "0.02em",
        userSelect: "none",
      }}
    >
      {is2D ? "3D로 보기" : "2D로 보기"}
    </button>
  );
}

const ZOOM_STEP = 2;

/** A vertical zoom slider pinned bottom-right, so users can zoom without
 * reaching for the scroll wheel. It reads/writes the camera distance straight
 * off the OrbitControls instance each frame via a plain rAF loop (not R3F's,
 * since this lives outside the Canvas), so dragging it and wheel-zooming stay
 * in sync with no React re-renders. */
function ZoomControl({ controlsRef }: { controlsRef: React.RefObject<OrbitControlsImpl | null> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let rafId: number;
    const tick = () => {
      const controls = controlsRef.current;
      if (controls && inputRef.current && !draggingRef.current) {
        // Invert so sliding up (toward "+") zooms in, matching the button labels.
        inputRef.current.value = (MAX_DISTANCE + MIN_DISTANCE - controls.getDistance()).toString();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [controlsRef]);

  const setDistance = (distance: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const camera = controls.object;
    const clamped = THREE.MathUtils.clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
    const direction = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(direction, clamped);
    controls.update();
  };

  const step = (sign: 1 | -1) => {
    const controls = controlsRef.current;
    if (controls) setDistance(controls.getDistance() - sign * ZOOM_STEP);
  };

  return (
    <div
      style={{
        position: "absolute",
        right: 24,
        bottom: 28,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        zIndex: 20,
        fontFamily: FONT_STACK,
        userSelect: "none",
      }}
    >
      <button type="button" onClick={() => step(1)} style={zoomButtonStyle}>
        +
      </button>

      <div style={{ width: 32, height: 140, position: "relative" }}>
        <input
          ref={inputRef}
          type="range"
          min={MIN_DISTANCE}
          max={MAX_DISTANCE}
          step={0.1}
          defaultValue={(MIN_DISTANCE + MAX_DISTANCE) / 2}
          onPointerDown={() => (draggingRef.current = true)}
          onPointerUp={() => (draggingRef.current = false)}
          onChange={(event) => setDistance(MAX_DISTANCE + MIN_DISTANCE - Number(event.target.value))}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: 140,
            height: 24,
            margin: 0,
            transform: "translate(-50%, -50%) rotate(-90deg)",
            accentColor: "#7fd8ff",
            cursor: "pointer",
          }}
        />
      </div>

      <button type="button" onClick={() => step(-1)} style={zoomButtonStyle}>
        −
      </button>
    </div>
  );
}

const zoomButtonStyle: React.CSSProperties = {
  ...pillStyle,
  width: 26,
  height: 26,
  borderRadius: "50%",
  fontSize: 15,
  lineHeight: 1,
};

/* ------------------------------------------------------------------ *
 * 8. <SpaceTree />
 * ------------------------------------------------------------------ */

/** Owns the physics runtime and every node/edge/label. This has to be a
 * separate component rendered *inside* <Canvas>: `useTreeRuntime` calls
 * `useFrame`, and R3F hooks throw ("Hooks can only be used within the Canvas
 * component") if called from a component that merely renders <Canvas>. */
function TreeContents({
  flat,
  controlsRef,
}: {
  flat: FlatTree;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const runtime = useTreeRuntime(flat);

  return (
    <>
      <TreeEdges edges={flat.edges} runtime={runtime} />
      <RootNode id={flat.rootId} runtime={runtime} controlsRef={controlsRef} />
      {PLANET_TYPES.map((type) => (
        <PlanetNodes key={type} type={type} nodes={flat.byType[type]} runtime={runtime} />
      ))}
      {flat.order.map((node) => (
        <NodeLabel key={node.id} node={node} runtime={runtime} />
      ))}
    </>
  );
}

export function SpaceTree({
  data = demoTree,
  style,
  className,
  hideZoomControl = false,
  hideViewModeToggle = false,
}: SpaceTreeProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const [is2D, setIs2D] = useState(false);
  const flat = useMemo(() => buildFlatTree(data), [data]);

  return (
    <div
      className={className}
      style={{ position: "relative", width: "100%", height: "100%", ...style }}
    >
      <Canvas camera={{ position: CAMERA_START, fov: 50 }} gl={{ antialias: true }}>
        <color attach="background" args={[BACKGROUND_COLOR]} />
        <fogExp2 attach="fog" args={[BACKGROUND_COLOR, 0.006]} />

        <ambientLight intensity={0.25} />
        <pointLight position={[10, 12, 10]} intensity={40} distance={80} decay={2} />

        <Starfield />

        <TreeContents flat={flat} controlsRef={controlsRef} />

        <OrbitControls
          ref={controlsRef}
          enableDamping
          dampingFactor={0.08}
          minDistance={MIN_DISTANCE}
          maxDistance={MAX_DISTANCE}
          zoomToCursor
          mouseButtons={{
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.PAN,
            RIGHT: THREE.MOUSE.PAN,
          }}
        />
        <ViewModeController is2D={is2D} controlsRef={controlsRef} />

        <EffectComposer multisampling={4}>
          <Bloom
            mipmapBlur
            intensity={0.9}
            luminanceThreshold={0.25}
            luminanceSmoothing={0.9}
            radius={0.7}
          />
        </EffectComposer>
      </Canvas>

      {!hideZoomControl && <ZoomControl controlsRef={controlsRef} />}
      {!hideViewModeToggle && (
        <ViewModeToggle is2D={is2D} onToggle={() => setIs2D((prev) => !prev)} />
      )}
    </div>
  );
}

export default SpaceTree;

/* ------------------------------------------------------------------ *
 * 9. Demo data — replace with your own, or pass `data`
 * ------------------------------------------------------------------ */

const demoTree: SpaceTreeNode = {
  id: "root",
  type: "root",
  title: "프론트엔드",
  children: [
    {
      id: "decision-jwt",
      type: "decision",
      title: "JWT 사용",
      children: [
        {
          id: "task-interceptor",
          type: "task",
          title: "인터셉터 구현",
          children: [
            { id: "issue-httponly-cookie", type: "issue", title: "httpOnly 쿠키 처리 문제" },
            { id: "issue-token-refresh", type: "issue", title: "토큰 재발급 타이밍" },
          ],
        },
        {
          id: "task-login-persist",
          type: "task",
          title: "로그인 상태 유지",
          children: [{ id: "issue-refresh-flicker", type: "issue", title: "새로고침 시 깜빡임" }],
        },
      ],
    },
    {
      id: "decision-state-management",
      type: "decision",
      title: "상태 관리 전략",
      children: [
        {
          id: "task-global-store",
          type: "task",
          title: "전역 스토어 설계",
          children: [{ id: "issue-cache-sync", type: "issue", title: "서버 상태와 캐시 동기화" }],
        },
      ],
    },
  ],
};
