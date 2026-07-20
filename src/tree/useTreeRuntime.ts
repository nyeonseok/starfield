import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Vector3 } from "three";
import { SPRING_BY_TYPE } from "./constants";
import type { FlatTree } from "./flatten";
import type { NodeType } from "./types";

export interface NodeRuntimeState {
  id: string;
  type: NodeType;
  parentId?: string;
  localOffset: Vector3;
  current: Vector3;
  velocity: Vector3;
}

export interface TreeRuntime {
  nodeStates: Map<string, NodeRuntimeState>;
  order: string[];
  beginDrag: (id: string) => void;
  updateDragPoint: (point: Vector3) => void;
  endDrag: () => void;
}

const MAX_DELTA = 1 / 30;

/**
 * Owns the spring-physics simulation for the whole tree. Every node springs
 * toward (parent's live position + its fixed local offset); the dragged node
 * springs toward the pointer instead. Because each level's target depends on
 * the level above's *already-lagging* position, the "jelly chain" follow
 * effect falls out of the recursion for free — no per-level special-casing.
 */
export function useTreeRuntime(flat: FlatTree): TreeRuntime {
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
        velocity: new Vector3(),
      });
    }
    return states;
  }, [flat]);

  const order = useMemo(() => flat.order.map((n) => n.id), [flat]);

  const draggingIdRef = useRef<string | null>(null);
  const dragTargetRef = useRef(new Vector3());

  const beginDrag = (id: string) => {
    draggingIdRef.current = id;
    const state = nodeStates.get(id);
    if (state) dragTargetRef.current.copy(state.current);
  };
  const updateDragPoint = (point: Vector3) => {
    dragTargetRef.current.copy(point);
  };
  const endDrag = () => {
    draggingIdRef.current = null;
  };

  const targetScratch = useRef(new Vector3()).current;
  const forceScratch = useRef(new Vector3()).current;

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, MAX_DELTA);
    for (const id of order) {
      const state = nodeStates.get(id)!;

      let target: Vector3;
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

  return { nodeStates, order, beginDrag, updateDragPoint, endDrag };
}
