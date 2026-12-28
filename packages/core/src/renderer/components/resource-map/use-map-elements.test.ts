/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { renderHook } from "@testing-library/react";
import { noop } from "es-toolkit";
import { describe, expect, it } from "vitest";
import { noLedLines } from "./bead-lines";
import { layoutView } from "./layout";
import { selectView } from "./select-view";
import { useMapElements } from "./use-map-elements";

import type { GraphNode } from "./types";

const nodes = ["a", "b", "c", "alone"].map((id): [string, GraphNode] => [
  id,
  { id, kind: "Example", apiVersion: "example.com/v1", name: id, health: "ok" },
]);
const edges = [
  { source: "a", target: "b", label: "uses" },
  { source: "b", target: "c", label: "uses" },
];
const view = selectView(
  { nodes: new Map(nodes), edges },
  { hiddenKinds: new Set(), expanded: new Set(), maxNodes: 300 },
);
const layout = layoutView(view, { style: "beads" });

/** The lines that stand out on a map that is narrowed down to `a`. */
const litLines = (litId?: string) =>
  renderHook(() =>
    useMapElements({
      view,
      layout,
      placed: { positions: new Map(), width: 0, height: 0 },
      ledLines: noLedLines,
      style: "beads",
      shortNames: new Map(),
      openedNamespaces: new Set(),
      onCollapse: noop,
      onSelect: noop,
      onObjectClick: "narrow",
      focusedId: "a",
      litId,
    }),
  )
    .result.current.edges.filter(({ className }) => className?.includes("lit"))
    .map(({ id }) => id);

describe("the lines of a resource map that stand out", () => {
  it("are those of what has the attention, or else of the object that the map is narrowed down to", () => {
    expect(litLines()).toEqual(["a b"]);
    expect(litLines("c")).toEqual(["b c"]);
    expect(litLines("alone")).toEqual([]);
  });

  it("are not those of a node that had the focus and is gone from the map", () => {
    expect(litLines("namespace:shop")).toEqual(["a b"]);
  });
});
