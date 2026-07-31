# SpaceTree — 우주 씬 + 노드 트리 이식 가이드

이 파일 하나만 다른 프로젝트에 넣고 아래를 따라가면 동일한 화면이 그대로 재현된다.
**별이 반짝이는 3D 우주 배경 + 그 위에 떠 있는 젤리처럼 흔들리는 방사형 노드 트리.**

> AI 에이전트에게 시킬 때: "이 저장소에 `SPACE_TREE_SETUP.md`를 그대로 적용해줘" 라고만 하면 된다.
> 아래 3단계(설치 → 파일 생성 → 렌더)를 순서대로 수행하면 끝난다.

---

## 무엇이 만들어지는가

- **파일 1개** — `src/SpaceTree.tsx` (약 1,080줄). 씬, 별 필드, 레이아웃, 스프링 물리,
  셰이더, 노드 메시, 엣지, 라벨, 2D/3D 토글, 줌 슬라이더가 전부 이 안에 있다.
- 새 폴더도, 별도 CSS도, 전역 상태도 필요 없다.

### 기능

| 기능 | 설명 |
| --- | --- |
| 우주 배경 | 6,000개 별이 구면 셸 위에서 셰이더로 반짝인다 (JS 비용은 uniform 1개뿐) |
| 노드 트리 | 부모 주변에 자식을 원형으로 배치하는 방사형(마인드맵) 레이아웃 |
| 젤리 물리 | 루트를 드래그하면 하위 노드가 시차를 두고 줄줄이 따라온다 |
| 노드 외형 | 루트는 깜박이는 별(코로나), 나머지는 띠무늬 행성(프레넬 림) |
| 라벨 | 노드 아래 떠 있는 제목 태그. 줌아웃하면 깊은 타입부터 순서대로 사라진다 |
| 카메라 | OrbitControls — 좌클릭 회전, 우클릭/휠클릭 팬, 커서 기준 휠 줌 |
| 2D 모드 | 우상단 토글. 회전을 잠그고 정면 뷰로 스냅 (평면 노드 그래프처럼 보인다) |
| 줌 UI | 우하단 세로 슬라이더 + `+`/`−` 버튼. 휠 줌과 항상 동기화 |
| 블룸 | 후처리 블룸으로 별과 노드가 발광한다 |

### 성능 설계

- 타입별로 InstancedMesh 1개 → 노드 개수와 무관하게 드로우콜 3개
- 엣지 전체가 LineSegments 1개, 정점 버퍼를 매 프레임 제자리 갱신
- 위치/투명도는 전부 명령형으로 갱신 → 애니메이션 중 React 리렌더 0회

---

## 1단계 — 의존성 설치

```bash
npm install three @react-three/fiber @react-three/drei @react-three/postprocessing
npm install -D @types/three
```

React 18 / 19 둘 다 동작한다. 검증된 버전 조합:

```
react 19.2  three 0.185  @react-three/fiber 9.6
@react-three/drei 10.7   @react-three/postprocessing 3.0
```

> **React 18에서 타입 에러가 나면:** 파일 안의
> `type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;` 한 줄을
> `import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";` 로 바꾼다.
> (`ComponentRef`는 `@types/react` 18.3+ 에서 추가됨)

---

## 2단계 — `src/SpaceTree.tsx` 생성

아래 내용을 **그대로** `src/SpaceTree.tsx`에 저장한다. 수정할 곳은 없다.

```tsx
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
```

---

## 3단계 — 렌더

부모 요소에 **실제 높이가 있어야 한다.** 래퍼가 `width/height: 100%`이기 때문이다.

```tsx
// src/App.tsx
import { SpaceTree } from "./SpaceTree";

export default function App() {
  return <SpaceTree />;
}
```

```css
/* src/index.css — 전체 화면으로 쓸 때 */
html,
body,
#root {
  height: 100%;
  margin: 0;
}
```

전체 화면이 아니라 페이지 일부에만 넣을 거라면 높이를 직접 준다:

```tsx
<SpaceTree style={{ height: "70vh", borderRadius: 16, overflow: "hidden" }} />
```

여기까지 하면 원본과 동일한 화면이 나온다. **끝.**

---

## 내 데이터 넣기

`data` prop에 트리를 넘기면 된다. 안 넘기면 내장 데모 트리가 나온다.

```tsx
import { SpaceTree, type SpaceTreeNode } from "./SpaceTree";

const tree: SpaceTreeNode = {
  id: "root",
  type: "root",
  title: "프로젝트 이름",
  children: [
    {
      id: "d1",
      type: "decision",
      title: "결정 사항",
      children: [
        {
          id: "t1",
          type: "task",
          title: "할 일",
          children: [{ id: "i1", type: "issue", title: "이슈" }],
        },
      ],
    },
  ],
};

export default function App() {
  return <SpaceTree data={tree} />;
}
```

규칙:

- `id`는 트리 전체에서 유일해야 한다 (물리 상태의 키로 쓰인다).
- 타입은 `"root" | "decision" | "task" | "issue"` 4가지. 루트는 1개만.
- 깊이 제한은 없다. 자식이 많은 노드는 링 반지름이 자동으로 넓어진다.
- `data`는 `useMemo`로 감싸거나 모듈 상수로 두는 게 좋다. 매 렌더마다 새 객체를
  넘기면 레이아웃과 물리 상태가 다시 만들어지면서 노드가 초기 위치로 튄다.

### 서버 데이터로 만들 때

```tsx
const tree = useMemo(() => toSpaceTree(apiResponse), [apiResponse]);
return <SpaceTree data={tree} />;
```

---

## Props

| Prop | 타입 | 기본값 | 설명 |
| --- | --- | --- | --- |
| `data` | `SpaceTreeNode` | 내장 데모 | 렌더할 트리 |
| `style` | `CSSProperties` | — | 래퍼 div에 병합 |
| `className` | `string` | — | 래퍼 div |
| `hideZoomControl` | `boolean` | `false` | 우하단 줌 슬라이더 숨김 |
| `hideViewModeToggle` | `boolean` | `false` | 우상단 2D/3D 토글 숨김 |

---

## 커스터마이징

건드릴 값은 전부 파일 상단 **`2. Tuning`** 섹션 한 곳에 모여 있다. 그 아래는 손댈 필요 없다.

| 상수 | 하는 일 |
| --- | --- |
| `BACKGROUND_COLOR` | 배경 + 안개 색 |
| `EDGE_COLOR` | 연결선 색 |
| `FONT_STACK` | 라벨/버튼 폰트 |
| `CAMERA_START` | 초기 카메라 위치 `[x, y, z]` |
| `MIN_DISTANCE` / `MAX_DISTANCE` | 줌 한계 (슬라이더 범위와 공유) |
| `STAR_COUNT` | 별 개수. 저사양이면 2000까지 낮춰도 충분히 보인다 |
| `STAR_INNER_RADIUS` / `STAR_OUTER_RADIUS` | 별 셸 두께 |
| `NODE_VISUALS` | 타입별 반지름 + 3색 (표면 / 띠 / 발광) |
| `SPRING_BY_TYPE` | 타입별 `stiffness`(따라오는 속도) / `damping`(출렁임) |
| `CHILD_RING_BASE_RADIUS` | 자식 링 기본 반지름 — 노드 간격 |
| `CHILD_RING_RADIUS_PER_EXTRA_CHILD` | 자식 3개 초과분당 링 확장량 |
| `LABEL_FADE_DISTANCE` | 타입별 라벨 페이드 시작/종료 거리 |

### 자주 하는 조정

**색 테마 바꾸기** — `NODE_VISUALS`의 색상만 교체한다. 라벨 점/테두리/글로우도
`glowColor`를 따라가므로 한 곳만 고치면 전부 맞춰진다.

**노드 타입 추가/이름 변경** — `SpaceNodeType` 유니온을 고치고, 같은 키로
`NODE_VISUALS` / `SPRING_BY_TYPE` / `LABEL_FADE_DISTANCE` / `PLANET_TYPES`
네 곳을 채운다. `Record<SpaceNodeType, …>` 타입이라 하나라도 빠지면 컴파일 에러로 잡힌다.

**출렁임 줄이기 (더 단단하게)** — `SPRING_BY_TYPE`에서 `stiffness`를 올리고
`damping`도 함께 올린다. `damping`을 안 올리면 진동이 오래 남는다.

**라벨이 너무 빨리/늦게 사라짐** — `LABEL_FADE_DISTANCE`를 조정한다.
`issue.start`는 초기 카메라 거리(약 26)보다 커야 처음 화면에서 안 흐려지고,
`root.end`는 `MAX_DISTANCE`보다 충분히 작아야 완전 줌아웃 전에 확실히 사라진다.

**블룸 끄기** — `SpaceTree` 안의 `<EffectComposer>` 블록을 지우고
`@react-three/postprocessing` import를 제거한다. 발광이 크게 약해진다.

**2D를 기본으로** — `useState(false)` → `useState(true)`.

---

## 트러블슈팅

| 증상 | 원인 / 해결 |
| --- | --- |
| `R3F: Hooks can only be used within the Canvas component!` | `useFrame`/`useThree`를 쓰는 코드가 `<Canvas>` **바깥**에 있다. `<Canvas>`를 렌더하는 컴포넌트 자체는 Canvas 안이 아니다 — 그래서 물리 런타임이 `TreeContents`라는 별도 컴포넌트로 분리돼 있다. 파일을 재구성할 때 `useTreeRuntime` 호출을 `SpaceTree`로 끌어올리면 이 에러가 난다 |
| 캔버스가 안 보임 (높이 0) | 부모에 높이가 없다. `html, body, #root { height: 100% }` 추가하거나 `style={{ height: "100vh" }}` |
| 드래그 중 노드가 갑자기 튐 | 라벨 div가 pointermove를 가로챈 경우. `<Html>`의 `pointerEvents="none"`과 `style={{ pointerEvents: "none" }}` **둘 다** 있어야 한다 (drei의 prop은 `transform` 모드 밖에서 동작하지 않음) |
| 노드가 계속 초기 위치로 리셋 | `data`에 매 렌더 새 객체를 넘기고 있다. `useMemo`로 감싼다 |
| 아무것도 안 움직임 / 검은 화면 | 브라우저 콘솔에서 WebGL 컨텍스트 확인. 셰이더 컴파일 에러도 콘솔에 찍힌다 |
| `Cannot find module 'three-stdlib'` | 위 React 18 대체 방법을 썼는데 패키지가 없는 경우. 원래대로 `React.ComponentRef` 방식으로 되돌린다 |
| 타입 에러 `JSX.IntrinsicElements`에 `points`/`shaderMaterial` 없음 | `@react-three/fiber`가 설치·해석되지 않았다. R3F v9 이상 필요 |
| 빌드 청크가 1MB 초과 경고 | three.js 크기 때문에 정상. 필요하면 `SpaceTree`를 `React.lazy`로 분리 |

---

## 구조 요약 (수정할 때 참고)

파일 안의 섹션 번호와 동일하다.

1. **Public types** — `SpaceNodeType`, `SpaceTreeNode`, `SpaceTreeProps`
2. **Tuning** — 위 표의 상수 전부
3. **Layout** — 작성용 트리 → 평탄화된 위치 트리(`buildFlatTree`).
   각 노드는 **부모 기준 상대 offset**만 저장한다. 월드 좌표는 물리가 매 프레임 만든다
4. **Physics runtime** — `useTreeRuntime`. 모든 노드가 (부모의 현재 위치 + 고정 offset)을
   향해 스프링 이동한다. 각 레벨의 목표가 **이미 뒤처진** 상위 위치에 의존하므로
   젤리 체인 효과가 재귀에서 공짜로 나온다 — 레벨별 특수 처리가 없다
5. **Shaders** — 정점 셰이더 1개를 별/행성이 공유한다.
   `USE_INSTANCING`은 three.js가 InstancedMesh에만 정의해주므로 호출부에 분기가 필요 없다
6. **Scene pieces** — `Starfield`, `RootNode`(유일한 드래그 대상), `PlanetNodes`, `TreeEdges`, `NodeLabel`
7. **Camera / UI** — `ViewModeController`(2D 스냅), `ViewModeToggle`, `ZoomControl`
8. **`TreeContents` + `<SpaceTree />`** — 진입점
9. **Demo data**

`<Canvas>` 안 / 밖 경계가 중요하다:

- **안쪽** — `Starfield`, `TreeContents`(그 안의 엣지/노드/라벨 전부), `ViewModeController`.
  `useFrame`/`useThree`를 쓰는 컴포넌트는 반드시 여기 있어야 한다
- **밖쪽** — `ZoomControl`, `ViewModeToggle`. R3F 훅을 쓰지 않는다.
  그래서 `ZoomControl`은 R3F 루프가 아니라 자체 `requestAnimationFrame`으로 돈다
- `SpaceTree` 본문은 `<Canvas>`를 *렌더*할 뿐 Canvas 안이 아니다 →
  R3F 훅 호출 금지. 물리 런타임을 `TreeContents`로 뺀 이유가 이것이다

`useFrame` 우선순위: 물리가 `0`, 렌더링 계열이 `1`. 이 순서를 바꾸면 노드가
한 프레임 늦게 그려진다.

---

## 검증

원본 프로젝트에서 확인된 상태:

```
npx tsc -b     # 통과
npm run lint   # 통과 (에러 0)
npm run build  # 통과
```
