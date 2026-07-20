import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { LABEL_FADE_DISTANCE, NODE_VISUALS } from "./constants";
import type { NodeType } from "./types";
import type { TreeRuntime } from "./useTreeRuntime";

interface NodeLabelProps {
  id: string;
  type: NodeType;
  title: string;
  runtime: TreeRuntime;
}

/** A title tag that floats just under its node. Position is driven
 * imperatively from the shared physics state, same as the meshes/edges, so
 * it tracks drag and spring motion without triggering React re-renders.
 * Opacity likewise fades with camera distance, tiered by node type, so
 * zooming out declutters the tree instead of leaving a wall of text. */
export function NodeLabel({ id, type, title, runtime }: NodeLabelProps) {
  const groupRef = useRef<THREE.Group>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const visual = NODE_VISUALS[type];
  const fadeRange = LABEL_FADE_DISTANCE[type];
  const { camera } = useThree();

  useFrame(() => {
    const state = runtime.nodeStates.get(id);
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
          wrapper div only picks up pointer-events via the `style` prop. Without
          this, the label div sits (invisibly) on top of the canvas and steals
          pointermove events whenever the cursor crosses it mid-drag, freezing
          the drag target until the cursor clears it — which reads as a sudden
          jump. */}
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
              fontFamily:
                "'Pretendard', 'Segoe UI', system-ui, -apple-system, sans-serif",
              letterSpacing: "0.01em",
              lineHeight: 1.35,
              textAlign: "center",
              whiteSpace: "normal",
              wordBreak: "keep-all",
              overflowWrap: "break-word",
              textShadow: `0 0 8px ${visual.glowColor}55`,
            }}
          >
            {title}
          </div>
        </div>
      </Html>
    </group>
  );
}
