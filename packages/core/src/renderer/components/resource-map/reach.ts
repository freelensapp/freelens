/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { nodeId } from "./build-graph";

import type { ResourceGraph, ResourceMapObjectRef } from "./types";

/**
 * How far a map of given objects goes from them: `none` shows them alone, `owned` adds what they own, such as the
 * pods of a Deployment, and `related` adds everything connected with them.
 */
export type ResourceMapExpand = "none" | "owned" | "related";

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

  return {
    nodes: new Map([...graph.nodes].filter(([id]) => reached.has(id))),
    edges: graph.edges.filter((edge) => reached.has(edge.source) && reached.has(edge.target)),
  };
};
