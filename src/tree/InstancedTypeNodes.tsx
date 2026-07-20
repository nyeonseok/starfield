import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { NODE_VISUALS } from "./constants";
import type { FlatTreeNode } from "./types";
import type { TreeRuntime } from "./useTreeRuntime";

interface InstancedTypeNodesProps {
  nodes: FlatTreeNode[];
  runtime: TreeRuntime;
}

/** Renders every non-root node of one type as a single InstancedMesh, since
 * they share geometry/material and only differ by position — one draw call
 * instead of one mesh per node. */
export function InstancedTypeNodes({ nodes, runtime }: InstancedTypeNodesProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    for (let i = 0; i < nodes.length; i++) {
      const state = runtime.nodeStates.get(nodes[i].id);
      if (!state) continue;
      dummy.position.copy(state.current);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, 1);

  if (nodes.length === 0) return null;
  const visual = NODE_VISUALS[nodes[0].type];

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, nodes.length]}>
      <sphereGeometry args={[visual.radius, 24, 24]} />
      <meshStandardMaterial
        color={visual.color}
        emissive={visual.color}
        emissiveIntensity={visual.emissiveIntensity}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
