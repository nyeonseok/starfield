import type { NodeType } from "./types";

export interface NodeVisual {
  radius: number;
  /** Base surface tone. */
  baseColor: string;
  /** Secondary tone used for bands (planets) or core flicker mix (star). */
  bandColor: string;
  /** Fresnel rim / corona tint. */
  glowColor: string;
}

export const NODE_VISUALS: Record<NodeType, NodeVisual> = {
  root: { radius: 1.2, baseColor: "#a855f7", bandColor: "#f5d0fe", glowColor: "#e879f9" },
  decision: { radius: 0.8, baseColor: "#3b6fdd", bandColor: "#8fd6ff", glowColor: "#4f8dff" },
  task: { radius: 0.6, baseColor: "#178f7c", bandColor: "#7dffe0", glowColor: "#2fe6c8" },
  issue: { radius: 0.4, baseColor: "#dc2626", bandColor: "#fee2e2", glowColor: "#f87171" },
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

export interface LabelFadeRange {
  /** Camera distance at which the label starts fading out. */
  start: number;
  /** Camera distance at which the label is fully invisible. */
  end: number;
}

/** As the camera pulls back, deeper node types fade out first (issue → task
 * → decision → root), so the tree declutters progressively instead of
 * turning into a wall of text once it grows large. `issue.start` sits above
 * the default camera distance (~26) so nothing fades at the initial view,
 * and `root.end` sits comfortably *below* the OrbitControls `maxDistance`
 * (70) in SpaceScene — with real margin, not right at the cap — so the root
 * label reliably disappears well before you hit full zoom-out. */
export const LABEL_FADE_DISTANCE: Record<NodeType, LabelFadeRange> = {
  issue: { start: 27, end: 36 },
  task: { start: 36, end: 45 },
  decision: { start: 46, end: 54 },
  root: { start: 55, end: 62 },
};
