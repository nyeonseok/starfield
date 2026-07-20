import type { NodeType } from "./types";

export interface NodeVisual {
  radius: number;
  color: string;
  emissiveIntensity: number;
}

export const NODE_VISUALS: Record<NodeType, NodeVisual> = {
  root: { radius: 1.2, color: "#a855f7", emissiveIntensity: 3.2 },
  decision: { radius: 0.8, color: "#4f8dff", emissiveIntensity: 2.6 },
  task: { radius: 0.6, color: "#2fe6c8", emissiveIntensity: 2.2 },
  issue: { radius: 0.4, color: "#ff6a3d", emissiveIntensity: 2.0 },
};

export interface SpringConfig {
  stiffness: number;
  damping: number;
}

/** Softer & wobblier further from the root, so the lag cascades down the tree. */
export const SPRING_BY_TYPE: Record<NodeType, SpringConfig> = {
  root: { stiffness: 130, damping: 16 },
  decision: { stiffness: 70, damping: 9 },
  task: { stiffness: 48, damping: 7 },
  issue: { stiffness: 34, damping: 5.5 },
};

/** Base radius of the circle a parent's children are placed on. */
export const CHILD_RING_BASE_RADIUS = 2.4;
/** Extra radius added per child beyond 3, so crowded parents spread wider. */
export const CHILD_RING_RADIUS_PER_EXTRA_CHILD = 0.75;

export const EDGE_COLOR = "#7fd8ff";
