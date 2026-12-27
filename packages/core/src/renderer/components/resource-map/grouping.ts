/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceGraph } from "./types";

/**
 * What the frames of the map hold together: the objects of a namespace, those of the same lane, such as all the
 * workloads, or those with the same value of a label. The cards stand in lanes anyway, so `kind` is for the beads.
 * With `none` there are no frames.
 */
export type ResourceMapGroupBy = "none" | "namespace" | "kind" | `label:${string}`;

/** Labels that a controller sets to tell its own objects apart, which say nothing to the user. */
const technicalLabels = new Set([
  "pod-template-hash",
  "controller-revision-hash",
  "pod-template-generation",
  "controller-uid",
  "batch.kubernetes.io/controller-uid",
  "statefulset.kubernetes.io/pod-name",
  "apps.kubernetes.io/pod-index",
]);

/** The labels worth grouping by, those that most objects have first: at least two objects share a value of each. */
export const sharedLabels = (graph: ResourceGraph, limit = 10): string[] => {
  const seen = new Map<string, { count: number; values: Set<string>; isShared: boolean }>();

  for (const { labels } of graph.nodes.values()) {
    for (const [name, value] of Object.entries(labels ?? {})) {
      if (value === undefined || technicalLabels.has(name)) continue;

      const entry = seen.get(name) ?? { count: 0, values: new Set(), isShared: false };

      entry.count += 1;
      entry.isShared ||= entry.values.has(value);
      entry.values.add(value);
      seen.set(name, entry);
    }
  }

  return [...seen]
    .filter(([, entry]) => entry.isShared)
    .sort(([a, one], [b, other]) => other.count - one.count || a.localeCompare(b))
    .slice(0, limit)
    .map(([name]) => name);
};
