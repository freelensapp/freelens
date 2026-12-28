/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { ResourceGraph, ResourceMapKindRef } from "./types";

type Ways = Map<string, string[]>;

/** The ways along the lines of a graph, and those against them. */
const waysOf = ({ edges }: ResourceGraph) => {
  const [forward, backward]: [Ways, Ways] = [new Map(), new Map()];
  const connect = (ways: Ways, from: string, to: string) => {
    const list = ways.get(from);

    if (list) list.push(to);
    else ways.set(from, [to]);
  };

  for (const { source, target, label } of edges) {
    connect(forward, source, target);
    connect(backward, target, source);

    // A Service leads to pods, and those to the workload they belong to.
    if (label === "owns") connect(forward, target, source);
  }

  return { forward, backward };
};

const walk = (starts: Iterable<string>, ways: Ways): Set<string> => {
  const visited = new Set(starts);

  // A set visits what is added to it while it is walked.
  for (const id of visited) {
    for (const other of ways.get(id) ?? []) visited.add(other);
  }

  return visited;
};

const partOf = (graph: ResourceGraph, ids: ReadonlySet<string>): ResourceGraph => ({
  nodes: new Map([...graph.nodes].filter(([id]) => ids.has(id))),
  edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
});

/**
 * The part of a graph with the objects of the kinds and the given ones, and what leads to or from them. A way does not
 * turn around: two claims of one storage class are both reached from it, and would otherwise bring everything else that
 * uses the class.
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
