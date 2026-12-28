/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useMemo } from "react";
import { reachAround } from "./reach";

import type { GraphNode, ResourceGraph } from "./types";

/** What a map is narrowed down to: an object, or those with a problem that the map had no room for. */
export type MapFocus = { readonly objectId: string } | { readonly problemIds: readonly string[] };

export interface NarrowedGraph {
  /** What leads to or from the focus, or the whole graph. */
  readonly graph: ResourceGraph;
  readonly isNarrowed: boolean;
  /** The object that the map is narrowed down to, when it is a single one. */
  readonly focused?: GraphNode;
}

/** The part of a graph around the focus. It is all of it once nothing of the focus is left in the cluster. */
export const useNarrowedGraph = (graph: ResourceGraph, focus: MapFocus | undefined): NarrowedGraph =>
  useMemo(() => {
    if (!focus) return { graph, isNarrowed: false };

    const ids = "objectId" in focus ? [focus.objectId] : focus.problemIds;
    const present = ids.filter((id) => graph.nodes.has(id));

    if (present.length === 0) return { graph, isNarrowed: false };

    return {
      graph: reachAround(graph, present),
      isNarrowed: true,
      focused: "objectId" in focus ? graph.nodes.get(focus.objectId) : undefined,
    };
  }, [graph, focus]);
