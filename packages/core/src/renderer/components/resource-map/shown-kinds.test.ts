/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { shownKindsOf } from "./shown-kinds";

import type { GraphNode, ResourceGraph } from "./types";

const graphOf = (...refs: [apiVersion: string, kind: string, name: string][]): ResourceGraph => ({
  nodes: new Map(
    refs.map(([apiVersion, kind, name]): [string, GraphNode] => {
      const id = `${apiVersion}/${kind}/${name}`;

      return [id, { id, apiVersion, kind, name, health: "ok" }];
    }),
  ),
  edges: [],
});

describe("the kinds to choose from on a resource map", () => {
  const graph = graphOf(
    ["v1", "Service", "web"],
    ["apps/v1", "ReplicaSet", "web-1"],
    ["v1", "ConfigMap", "a"],
    ["v1", "ConfigMap", "b"],
    ["serving.knative.dev/v1", "Service", "web"],
  );
  const hiddenKinds = new Set(["apps/ReplicaSet"]);

  it("lists each kind once with its objects, and not those the map never shows", () => {
    expect(
      shownKindsOf({ graph, part: graph, hiddenKinds }).map(({ kind, apiVersion, count }) => [kind, apiVersion, count]),
    ).toEqual([
      ["ConfigMap", "v1", 2],
      ["Service", "v1", 1],
      ["Service", "serving.knative.dev/v1", 1],
    ]);
  });

  it("keeps the kinds of a narrowed map, and counts what is left of them", () => {
    const part = graphOf(["v1", "Service", "web"], ["v1", "ConfigMap", "b"]);

    expect(shownKindsOf({ graph, part, hiddenKinds }).map(({ count }) => count)).toEqual([1, 1, 0]);
  });

  it("leaves out the excluded objects", () => {
    const excluded = new Set(["v1/ConfigMap/a", "v1/Service/web"]);

    expect(shownKindsOf({ graph, part: graph, hiddenKinds, excluded }).map(({ count }) => count)).toEqual([1, 1]);
  });
});
