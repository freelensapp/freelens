/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isProblem, worstHealth } from "./health";
import { kindKeyOf } from "./kind-key";
import { limitNodes } from "./limit-nodes";
import { servedNamespacesOf } from "./served-namespaces";

import type { GraphEdge, GraphNode, Health, ResourceGraph } from "./types";

export interface ViewOptions {
  /**
   * The keys of kinds that are in the graph only to connect others, such as the ReplicaSets between Deployments and
   * pods.
   */
  readonly hiddenKinds: ReadonlySet<string>;
  /** The ids of the objects to leave out. */
  readonly excluded?: ReadonlySet<string>;
  /** Shows the pods of an owner as one node, which it does above `maxNodes` in any case. True by default. */
  readonly collapsePods?: boolean;
  /** Ids of the view nodes the user opened: pods of an owner, or a namespace. */
  readonly expanded: ReadonlySet<string>;
  /**
   * The most nodes to show. Above it the namespaces are collapsed first, and then the healthiest groups of
   * connected nodes left out.
   */
  readonly maxNodes: number;
  /**
   * The id of the object that the map is narrowed down to. It has a node of its own on the map, whatever is hidden,
   * collapsed or left out around it.
   */
  readonly focusedId?: string;
}

export interface ViewNode {
  readonly id: string;
  readonly type: "object" | "pods" | "namespace";
  /** The kind of the node, or of its members. */
  readonly kind: string;
  readonly apiVersion: string;
  readonly label: string;
  readonly health: Health;
  readonly status?: string;
  readonly shortStatus?: string;
  readonly detail?: string;
  readonly namespace?: string;
  /** The namespace that the node stands with: its own, or the only one that an object in none serves. */
  readonly home?: string;
  readonly labels?: GraphNode["labels"];
  readonly selfLink?: string;
  readonly placeholder?: GraphNode["placeholder"];
  readonly gaps?: GraphNode["gaps"];
}

export interface ViewEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly label: string;
  readonly isDescribed?: boolean;
}

export interface GraphView {
  readonly nodes: readonly ViewNode[];
  readonly edges: readonly ViewEdge[];
  /** How many objects the map stands for, those in collapsed nodes included. */
  readonly total: number;
  /** How many objects are left out to stay below the limit. */
  readonly omitted: number;
  /** The ids of the objects with a problem among those that are left out. */
  readonly omittedProblems: readonly string[];
  /** The namespaces are collapsed, because their nodes would exceed the limit. */
  readonly collapsed: boolean;
  /**
   * The ids of `expanded` that would be collapsed otherwise. The others stand for what is gone, or for what the map
   * has room for in any case.
   */
  readonly opened: ReadonlySet<string>;
}

interface Draft extends ViewNode {
  readonly size: number;
}

const countHealthy = (members: readonly GraphNode[]) => members.filter((member) => member.health === "ok").length;

const isNamespace = (draft: Draft) => draft.type === "namespace";

const problemsOf = (members: readonly Draft[]) => {
  const count = members.filter((member) => isProblem(member.health)).length;

  return count === 0 ? undefined : count === 1 ? "1 problem" : `${count} problems`;
};

/** Chooses what the map shows of a graph: hides, collapses and limits. The graph is not changed. */
export const selectView = (graph: ResourceGraph, options: ViewOptions): GraphView => {
  const { hiddenKinds, excluded, expanded, maxNodes, focusedId } = options;
  const servedNamespaces = servedNamespacesOf(graph);
  const ownerOf = new Map<string, string>();

  for (const edge of graph.edges) {
    if (edge.label === "owns" && !edge.isDescribed) ownerOf.set(edge.target, edge.source);
  }

  const isHidden = (node: GraphNode) =>
    node.id !== focusedId && (hiddenKinds.has(kindKeyOf(node)) || excluded?.has(node.id));

  /** The nearest owner that is shown. The set ends a chain that owns itself, which the API does not rule out. */
  const visibleOwnerOf = (id: string): string | undefined => {
    const seen = new Set<string>();
    let owner = ownerOf.get(id);

    while (owner !== undefined && !seen.has(owner)) {
      const node = graph.nodes.get(owner);

      if (node && !isHidden(node)) return owner;
      seen.add(owner);
      owner = ownerOf.get(owner);
    }

    return undefined;
  };

  const drafts = new Map<string, Draft>();
  /** The view node that stands for a graph node. */
  const shownAs = new Map<string, string>();
  const podsByOwner = new Map<string, GraphNode[]>();
  const bridges: { source: string; target: string }[] = [];
  const opened = new Set<string>();

  for (const node of graph.nodes.values()) {
    if (isHidden(node)) continue;

    const owner = visibleOwnerOf(node.id);

    if (owner !== undefined && owner !== ownerOf.get(node.id)) bridges.push({ source: owner, target: node.id });

    if (kindKeyOf(node) === "/Pod" && owner !== undefined && node.id !== focusedId) {
      const pods = podsByOwner.get(owner);

      if (pods) pods.push(node);
      else podsByOwner.set(owner, [node]);
    }

    drafts.set(node.id, {
      ...node,
      type: "object",
      label: node.name,
      home: node.namespace ?? servedNamespaces.get(node.id),
      size: 1,
    });
    shownAs.set(node.id, node.id);
  }

  const collapsePods = options.collapsePods !== false || drafts.size > maxNodes;

  for (const [owner, pods] of collapsePods ? podsByOwner : []) {
    const id = `pods:${owner}`;

    if (pods.length < 2) continue;

    if (expanded.has(id)) {
      opened.add(id);
      continue;
    }

    for (const pod of pods) {
      drafts.delete(pod.id);
      shownAs.set(pod.id, id);
    }

    const [healthy, count] = [countHealthy(pods), pods.length];

    drafts.set(id, {
      id,
      type: "pods",
      kind: "Pod",
      apiVersion: "v1",
      label: `${count} pods`,
      health: worstHealth(pods.map((pod) => pod.health)),
      status: `${healthy}/${count} ready`,
      shortStatus: healthy < count ? `${healthy}/${count}` : undefined,
      namespace: pods[0].namespace,
      home: pods[0].namespace,
      labels: pods[0].labels,
      size: count,
    });
  }

  const total = drafts.values().reduce((sum, draft) => sum + draft.size, 0);
  const collapsed = drafts.size > maxNodes;

  if (collapsed) {
    /** The collapsed namespace of each view node, so that the graph nodes are walked once and not per namespace. */
    const collapsedInto = new Map<string, string>();
    const focused = focusedId === undefined ? undefined : drafts.get(focusedId);

    for (const [namespace, members] of Map.groupBy(drafts.values(), (draft) => draft.home)) {
      const id = `namespace:${namespace}`;

      if (namespace === undefined || members.length < 2 || namespace === focused?.home) continue;

      if (expanded.has(id)) {
        opened.add(id);
        continue;
      }

      for (const member of members) {
        drafts.delete(member.id);
        collapsedInto.set(member.id, id);
      }

      const size = members.reduce((sum, member) => sum + member.size, 0);

      drafts.set(id, {
        id,
        type: "namespace",
        kind: "Namespace",
        apiVersion: "v1",
        label: namespace,
        health: worstHealth(members.map((member) => member.health)),
        status: [`${size} objects`, problemsOf(members)].filter(Boolean).join(", "),
        size,
      });
    }

    for (const [graphId, viewId] of shownAs) {
      const namespaceId = collapsedInto.get(viewId);

      if (namespaceId !== undefined) shownAs.set(graphId, namespaceId);
    }
  }

  const edges = new Map<string, ViewEdge>();

  for (const edge of [...graph.edges, ...bridges.map((bridge): GraphEdge => ({ ...bridge, label: "owns" }))]) {
    const source = shownAs.get(edge.source);
    const isPod = edge.label === "selects" && !edge.isDescribed && graph.nodes.get(edge.target)?.kind === "Pod";
    // A Service selects pods, and points to their owner here: the way of a request then reads from left to right.
    const target = shownAs.get((isPod && visibleOwnerOf(edge.target)) || edge.target);

    if (source === undefined || target === undefined || source === target) continue;

    const id = `${source} ${target}`;

    if (!edges.has(id)) edges.set(id, { id, source, target, label: edge.label, isDescribed: edge.isDescribed });
  }

  const nodes = [...drafts.values()];

  if (nodes.length <= maxNodes) {
    return { nodes, edges: [...edges.values()], total, omitted: 0, omittedProblems: [], collapsed, opened };
  }

  // A collapsed namespace stands for many objects, so it stays, and it does not make one group of all that it is
  // connected with.
  const [namespaces, others] = [nodes.filter(isNamespace), nodes.filter((node) => !isNamespace(node))];
  const shown = new Set(
    namespaces
      .map(({ id }) => id)
      .sort((a, b) => a.localeCompare(b))
      // The object that the map is narrowed down to has its place besides them.
      .slice(0, focusedId !== undefined && drafts.has(focusedId) ? Math.max(0, maxNodes - 1) : maxNodes),
  );

  for (const id of limitNodes(others, edges.values(), maxNodes - shown.size, focusedId)) shown.add(id);

  return {
    nodes: nodes.filter(({ id }) => shown.has(id)),
    edges: [...edges.values()].filter(({ source, target }) => shown.has(source) && shown.has(target)),
    total,
    omitted: nodes.reduce((sum, { id, size }) => sum + (shown.has(id) ? 0 : size), 0),
    omittedProblems: [...shownAs]
      .filter(([id, viewId]) => !shown.has(viewId) && isProblem((graph.nodes.get(id) as GraphNode).health))
      .map(([id]) => id),
    collapsed,
    opened,
  };
};
