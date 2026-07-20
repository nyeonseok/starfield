import { useMemo } from "react";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { flattenTree } from "./flatten";
import { InstancedTypeNodes } from "./InstancedTypeNodes";
import { layoutRadialTree } from "./layout";
import { NodeLabel } from "./NodeLabel";
import { RootNode } from "./RootNode";
import { demoTree } from "./treeData";
import { TreeEdges } from "./TreeEdges";
import { useTreeRuntime } from "./useTreeRuntime";

interface TreeSceneProps {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}

export function TreeScene({ controlsRef }: TreeSceneProps) {
  const flat = useMemo(() => flattenTree(layoutRadialTree(demoTree)), []);
  const runtime = useTreeRuntime(flat);

  return (
    <>
      <TreeEdges edges={flat.edges} runtime={runtime} />
      <RootNode id={flat.rootId} runtime={runtime} controlsRef={controlsRef} />
      <InstancedTypeNodes nodes={flat.byType.decision} runtime={runtime} />
      <InstancedTypeNodes nodes={flat.byType.task} runtime={runtime} />
      <InstancedTypeNodes nodes={flat.byType.issue} runtime={runtime} />
      {flat.order.map((node) => (
        <NodeLabel key={node.id} id={node.id} type={node.type} title={node.title} runtime={runtime} />
      ))}
    </>
  );
}
