import type { Vector3 } from "three";

export type NodeType = "root" | "decision" | "task" | "issue";

/** Raw authoring data — no layout information yet. */
export interface TreeNodeInput {
  id: string;
  type: NodeType;
  title: string;
  children?: TreeNodeInput[];
}

/**
 * Layout output. `position` is relative to the parent node (a local offset),
 * not a world-space coordinate — the root's position is always (0, 0, 0).
 * The physics runtime adds each node's position to its parent's live world
 * position every frame, so this offset only needs to be computed once.
 */
export interface TreeNode {
  id: string;
  type: NodeType;
  title: string;
  position: Vector3;
  parentId?: string;
  children: TreeNode[];
}

export interface FlatTreeNode {
  id: string;
  type: NodeType;
  title: string;
  parentId?: string;
  localOffset: Vector3;
  depth: number;
}

export interface TreeEdge {
  parentId: string;
  childId: string;
}
