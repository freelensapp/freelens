/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { ResourceGraph, ResourceMapKindRef } from "./types";

/**
 * How far a map of given objects goes from them: `none` shows them alone, `owned` adds what they own, such as the pods of
 * a Deployment, and `related` adds what leads to or from them, as far as the kinds on the map go.
 */
export type ResourceMapExpand = "none" | "owned" | "related";

type Ways = Map<string, string[]>;

/** The ways along the lines of a graph and those against them, and the lines from owners to what they own by themselves. */
const waysOf = ({ edges }: ResourceGraph) => {
  const ways = { forward: new Map(), backward: new Map(), owned: new Map(), owners: new Map(), others: new Map() };
  const connect = (ways: Ways, from: string, to: string) => {
    const list = ways.get(from);

    if (list) list.push(to);
    else ways.set(from, [to]);
  };

  for (const { source, target, label, isDescribed } of edges) {
    connect(ways.forward, source, target);
    connect(ways.backward, target, source);

    if (label === "owns" && !isDescribed) {
      connect(ways.owned, source, target);
      connect(ways.owners, target, source);
    } else {
      connect(ways.others, source, target);
    }
  }

  return ways as Record<keyof typeof ways, Ways>;
};

const walk = (starts: Iterable<string>, ways: Ways): Set<string> => {
  const visited = new Set(starts);

  // A set visits what is added to it while it is walked.
  for (const id of visited) {
    for (const other of ways.get(id) ?? []) visited.add(other);
  }

  return visited;
};

/**
 * What the objects lead to. A Service leads to pods, and those to the workload that they belong to and to what it uses,
 * but not to the other pods of it, as the way would turn around there.
 */
const walkForward = (starts: Iterable<string>, { forward, owners, others }: ReturnType<typeof waysOf>): Set<string> => {
  const reached = { directly: new Set<string>(), asOwner: new Set<string>() };
  const waiting = [...starts].map((id) => ({ id, how: "directly" as keyof typeof reached }));

  // An array visits what is added to it while it is walked.
  for (const { id, how } of waiting) {
    if (reached[how].has(id)) continue;

    reached[how].add(id);

    for (const other of (how === "directly" ? forward : others).get(id) ?? [])
      waiting.push({ id: other, how: "directly" });
    for (const owner of owners.get(id) ?? []) waiting.push({ id: owner, how: "asOwner" });
  }

  return reached.directly.union(reached.asOwner);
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

  const ways = waysOf(graph);

  return partOf(graph, walkForward(starts, ways).union(walk(starts, ways.backward)));
};

/** The part of a graph with the given objects, and with what `expand` adds to them. */
export const reachAround = (
  graph: ResourceGraph,
  ids: readonly string[],
  expand: ResourceMapExpand = "related",
): ResourceGraph => {
  if (expand === "none") return partOf(graph, new Set(ids));

  const ways = waysOf(graph);
  const own = walk(ids, ways.owned);

  // A Service leads to the pods of a workload, and not to the workload itself, so the ways start from the pods too.
  return partOf(graph, expand === "owned" ? own : walkForward(own, ways).union(walk(own, ways.backward)));
};
