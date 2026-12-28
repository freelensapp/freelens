/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { nodeId, refOf } from "./build-graph";
import { kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type {
  ResourceGraph,
  ResourceMapKindRef,
  ResourceMapObjectRef,
  ResourceMapScope,
  ResourceMapScopeReader,
} from "./types";

/**
 * How far a map of given objects goes from them: `none` shows them alone, `owned` adds what they own, such as the
 * pods of a Deployment, and `related` adds what leads to or from them, as far as the kinds on the map go.
 */
export type ResourceMapExpand = "none" | "owned" | "related";

const partOf = (graph: ResourceGraph, ids: ReadonlySet<string>): ResourceGraph => ({
  nodes: new Map([...graph.nodes].filter(([id]) => ids.has(id))),
  edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
});

type Ways = ReadonlyMap<string, readonly string[]>;

/** The ways along the lines of a graph, those against them, and those from an owner to what it owns. */
const waysOf = ({ edges }: ResourceGraph): Record<"forward" | "backward" | "owned", Ways> => {
  const [forward, backward, owned] = [new Map(), new Map(), new Map()] as Map<string, string[]>[];
  const connect = (ways: Map<string, string[]>, from: string, to: string) => {
    const list = ways.get(from);

    if (list) list.push(to);
    else ways.set(from, [to]);
  };

  for (const { source, target, label } of edges) {
    connect(forward, source, target);
    connect(backward, target, source);

    if (label === "owns") {
      connect(owned, source, target);
      // A Service leads to pods, and those to the workload they belong to.
      connect(forward, target, source);
    }
  }

  return { forward, backward, owned };
};

const walk = (starts: Iterable<string>, ways: Ways): Set<string> => {
  const visited = new Set(starts);

  // A set visits what is added to it while it is walked.
  for (const id of visited) {
    for (const other of ways.get(id) ?? []) visited.add(other);
  }

  return visited;
};

/** The part of a graph around the given objects. */
export const reach = (
  graph: ResourceGraph,
  refs: readonly ResourceMapObjectRef[],
  expand: ResourceMapExpand,
): ResourceGraph => {
  const starts = refs.map(nodeId).filter((id) => graph.nodes.has(id));

  if (expand === "none") return partOf(graph, new Set(starts));

  const { forward, backward, owned } = waysOf(graph);
  const own = walk(starts, owned);

  // A Service leads to the pods of a workload, and not to the workload itself, so the ways start from the pods too.
  return partOf(graph, expand === "owned" ? own : walk(own, forward).union(walk(own, backward)));
};

/** The ids of the objects that are shown without a connection, although others of their kinds are not. */
export const shownAlone = (
  objects: readonly KubeObject[],
  scopes: readonly ResourceMapScopeReader[],
  scope: ResourceMapScope,
): string[] => {
  const readers = Map.groupBy(scopes, kindKeyOf);

  return objects
    .filter((object) => readers.get(kindKeyOf(object))?.some(({ isOnlyConnected }) => !isOnlyConnected(object, scope)))
    .map((object) => nodeId(refOf(object)));
};

/**
 * The objects of the kinds and the given ones, and what leads to or from them. A way does not turn around: two claims of one storage class
 * are both reached from it, and would otherwise bring everything else that uses the class.
 */
export const reachFrom = (
  graph: ResourceGraph,
  kinds: readonly ResourceMapKindRef[],
  ids: readonly string[] = [],
): ResourceGraph => {
  const main = new Set(kinds.map(kindKeyOf));
  const starts = [...graph.nodes.values()].filter((node) => main.has(kindKeyOf(node))).map((node) => node.id);

  starts.push(...ids.filter((id) => graph.nodes.has(id)));

  const { forward, backward } = waysOf(graph);

  return partOf(graph, walk(starts, forward).union(walk(starts, backward)));
};
