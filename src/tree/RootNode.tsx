import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { NODE_VISUALS } from "./constants";
import type { TreeRuntime } from "./useTreeRuntime";

interface RootNodeProps {
  id: string;
  runtime: TreeRuntime;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}

/** The only draggable node. Dragging moves it across a camera-facing plane;
 * every other node in the tree follows via the spring simulation in `runtime`. */
export function RootNode({ id, runtime, controlsRef }: RootNodeProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const [dragging, setDragging] = useState(false);
  const dragPlaneOrigin = useRef(new THREE.Vector3());
  const dragPlaneQuaternion = useRef(new THREE.Quaternion());
  const { camera } = useThree();
  const visual = NODE_VISUALS.root;

  useFrame(() => {
    const state = runtime.nodeStates.get(id);
    if (state && meshRef.current) {
      meshRef.current.position.copy(state.current);
    }
  }, 1);

  const endDrag = () => {
    runtime.endDrag();
    if (controlsRef.current) controlsRef.current.enabled = true;
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener("pointerup", endDrag);
    return () => window.removeEventListener("pointerup", endDrag);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const state = runtime.nodeStates.get(id);
    if (!state) return;
    dragPlaneOrigin.current.copy(state.current);
    dragPlaneQuaternion.current.copy(camera.quaternion);
    runtime.beginDrag(id);
    if (controlsRef.current) controlsRef.current.enabled = false;
    setDragging(true);
  };

  const handlePlanePointerMove = (event: ThreeEvent<PointerEvent>) => {
    runtime.updateDragPoint(event.point);
  };

  return (
    <>
      <mesh ref={meshRef} onPointerDown={handlePointerDown}>
        <sphereGeometry args={[visual.radius, 32, 32]} />
        <meshStandardMaterial
          color={visual.color}
          emissive={visual.color}
          emissiveIntensity={visual.emissiveIntensity}
          toneMapped={false}
        />
      </mesh>
      {dragging && (
        <mesh
          position={dragPlaneOrigin.current}
          quaternion={dragPlaneQuaternion.current}
          onPointerMove={handlePlanePointerMove}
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
