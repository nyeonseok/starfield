import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { NODE_VISUALS } from "./constants";
import { nodeVertexShader, planetFragmentShader } from "./shaders/nodeMaterial";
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
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);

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
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value += delta;
    }
  }, 1);

  if (nodes.length === 0) return null;
  const visual = NODE_VISUALS[nodes[0].type];
  const uniforms = {
    uBaseColor: { value: new THREE.Color(visual.baseColor) },
    uBandColor: { value: new THREE.Color(visual.bandColor) },
    uGlowColor: { value: new THREE.Color(visual.glowColor) },
    uTime: { value: 0 },
  };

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
