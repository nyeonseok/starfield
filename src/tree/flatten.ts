import type { FlatTreeNode, NodeType, TreeEdge, TreeNode } from "./types";

export interface FlatTree {
  rootId: string;
  /** Top-down order (parents always precede their children). */
  order: FlatTreeNode[];
  nodesById: Map<string, FlatTreeNode>;
  byType: Record<NodeType, FlatTreeNode[]>;
  edges: TreeEdge[];
}

export function flattenTree(root: TreeNode): FlatTree {
  const order: FlatTreeNode[] = [];
  const edges: TreeEdge[] = [];
  const byType: Record<NodeType, FlatTreeNode[]> = {
    root: [],
    decision: [],
    task: [],
    issue: [],
  };

  const depthById = new Map<string, number>();
  const queue: TreeNode[] = [root];
  while (queue.length > 0) {
    const node = queue.shift()!;
    const depth = node.parentId ? (depthById.get(node.parentId) ?? 0) + 1 : 0;
    depthById.set(node.id, depth);
    const flat: FlatTreeNode = {
      id: node.id,
      type: node.type,
      title: node.title,
      parentId: node.parentId,
      localOffset: node.position,
      depth,
    };
    order.push(flat);
    byType[node.type].push(flat);
    if (node.parentId) {
      edges.push({ parentId: node.parentId, childId: node.id });
    }
    queue.push(...node.children);
  }

  const nodesById = new Map(order.map((n) => [n.id, n]));

  return { rootId: root.id, order, nodesById, byType, edges };
}
