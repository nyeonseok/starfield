import { Vector3 } from "three";
import {
  CHILD_RING_BASE_RADIUS,
  CHILD_RING_RADIUS_PER_EXTRA_CHILD,
  NODE_VISUALS,
} from "./constants";
import type { TreeNode, TreeNodeInput } from "./types";

/** Deterministic 0..1 hash so each parent's ring gets a stable-but-varied rotation offset. */
function hash01(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return (h % 1000) / 1000;
}

function ringRadius(parentType: TreeNodeInput["type"], childCount: number): number {
  const parentSize = NODE_VISUALS[parentType].radius;
  const extra = Math.max(0, childCount - 3) * CHILD_RING_RADIUS_PER_EXTRA_CHILD;
  return CHILD_RING_BASE_RADIUS + parentSize + extra;
}

function place(
  input: TreeNodeInput,
  worldPos: Vector3,
  parentId: string | undefined,
  worldPositions: Map<string, Vector3>,
): TreeNode {
  worldPositions.set(input.id, worldPos);

  const children = input.children ?? [];
  const rotationOffset = hash01(input.id) * Math.PI * 2;
  const radius = ringRadius(input.type, children.length);

  const childNodes = children.map((child, index) => {
    const angle = rotationOffset + (Math.PI * 2 * index) / children.length;
    const zJitter = Math.sin(angle * 2 + hash01(child.id) * 10) * radius * 0.18;
    const childWorldPos = new Vector3(
      worldPos.x + Math.cos(angle) * radius,
      worldPos.y + Math.sin(angle) * radius,
      worldPos.z + zJitter,
    );
    return place(child, childWorldPos, input.id, worldPositions);
  });

  return {
    id: input.id,
    type: input.type,
    title: input.title,
    position: new Vector3(), // filled in below once all world positions are known
    parentId,
    children: childNodes,
  };
}

function applyLocalOffsets(node: TreeNode, worldPositions: Map<string, Vector3>) {
  const worldPos = worldPositions.get(node.id)!;
  const parentWorldPos = node.parentId ? worldPositions.get(node.parentId)! : worldPos;
  node.position.copy(worldPos).sub(parentWorldPos);
  node.children.forEach((child) => applyLocalOffsets(child, worldPositions));
}

/** Builds a radial ("mind-map") layout: each node's children are spread in a
 * full circle around it, with ring radius growing with the child count. */
export function layoutRadialTree(input: TreeNodeInput): TreeNode {
  const worldPositions = new Map<string, Vector3>();
  const tree = place(input, new Vector3(0, 0, 0), undefined, worldPositions);
  applyLocalOffsets(tree, worldPositions);
  return tree;
}
