/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { groupOf, nodeId } from "./build-graph";

import type { ResourceGraph, ResourceMapKindRef, ResourceMapObjectRef } from "./types";

/**
 * How far a map of given objects goes from them: `none` shows them alone, `owned` adds what they own, such as the
 * pods of a Deployment, and `related` adds everything connected with them.
 */
export type ResourceMapExpand = "none" | "owned" | "related";

const kindKeyOf = ({ kind, apiVersion }: ResourceMapKindRef) => `${groupOf(apiVersion)}/${kind}`;

const partOf = (graph: ResourceGraph, ids: ReadonlySet<string>): ResourceGraph => ({
  nodes: new Map([...graph.nodes].filter(([id]) => ids.has(id))),
  edges: graph.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target)),
});

/** The part of a graph around the given objects. */
export const reach = (
  graph: ResourceGraph,
  refs: readonly ResourceMapObjectRef[],
  expand: ResourceMapExpand,
): ResourceGraph => {
  const next = new Map<string, string[]>();
  const connect = (from: string, to: string) => {
    const list = next.get(from);

    if (list) list.push(to);
    else next.set(from, [to]);
  };

  for (const { source, target, label } of graph.edges) {
    if (expand === "owned" && label === "owns") connect(source, target);

    if (expand === "related") {
      connect(source, target);
      // Not back from a reference: every workload that mounts the same ConfigMap would come with it.
      if (label !== "uses") connect(target, source);
    }
  }

  const reached = new Set(refs.map(nodeId).filter((id) => graph.nodes.has(id)));

  // A set visits what is added to it while it is walked.
  for (const id of reached) {
    for (const other of next.get(id) ?? []) reached.add(other);
  }

  return partOf(graph, reached);
};

/**
 * The objects of the kinds and what leads to or from them. A way does not turn around: two claims of one storage class
 * are both reached from it, and would otherwise bring everything else that uses the class.
 */
export const reachFrom = (graph: ResourceGraph, kinds: readonly ResourceMapKindRef[]): ResourceGraph => {
  const main = new Set(kinds.map(kindKeyOf));
  const starts = [...graph.nodes.values()].filter((node) => main.has(kindKeyOf(node))).map((node) => node.id);
  const forward = new Map<string, string[]>();
  const backward = new Map<string, string[]>();
  const connect = (ways: Map<string, string[]>, from: string, to: string) => {
    const list = ways.get(from);

    if (list) list.push(to);
    else ways.set(from, [to]);
  };

  for (const { source, target, label } of graph.edges) {
    connect(forward, source, target);
    connect(backward, target, source);
    // A Service leads to pods, and those to the workload they belong to.
    if (label === "owns") connect(forward, target, source);
  }

  const reached = new Set(starts);

  for (const ways of [forward, backward]) {
    const visited = new Set(starts);

    for (const id of visited) {
      reached.add(id);
      for (const other of ways.get(id) ?? []) visited.add(other);
    }
  }

  return partOf(graph, reached);
};
