/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { renderHook } from "@testing-library/react";
import { noop } from "es-toolkit";
import { describe, expect, it } from "vitest";
import { type LedLines, noLedLines } from "./bead-lines";
import { layoutView } from "./layout";
import { selectView } from "./select-view";
import { type MapElementsParams, useMapElements } from "./use-map-elements";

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

const paramsOf = (params: Partial<MapElementsParams> = {}): MapElementsParams => ({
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
  ...params,
});
/** The lines that stand out on a map that is narrowed down to `a`. */
const litLines = (litId?: string) =>
  renderHook(() => useMapElements(paramsOf({ focusedId: "a", litId })))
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

describe("a line of a resource map that goes around beads", () => {
  const path = "M0,0L170,-20A40,40 0 0 1 230,-20L400,0";
  const ledLines: LedLines = new Map([["a b", { path, from: { x: 0, y: 0 }, to: { x: 400, y: 0 } }]]);
  const render = (params: Partial<MapElementsParams> = {}) =>
    renderHook((props: MapElementsParams) => useMapElements(props), { initialProps: paramsOf(params) });
  const edgeOf = ({ result }: ReturnType<typeof render>, id: string) =>
    result.current.edges.find((edge) => edge.id === id);

  it("takes its way, has no arrow, and leaves the others straight", () => {
    const rendered = render({ ledLines });

    expect(edgeOf(rendered, "a b")).toMatchObject({ type: "line", data: { path } });
    expect(edgeOf(rendered, "a b")).not.toHaveProperty("markerEnd");
    expect(edgeOf(rendered, "b c")).toMatchObject({ type: "straight" });
    expect(edgeOf(rendered, "b c")).not.toHaveProperty("data");
  });

  it("has the class of its relation, which the dashes come from, and its name, as a straight one has them", () => {
    const [led, straight] = [edgeOf(render({ ledLines }), "a b"), edgeOf(render(), "a b")];

    expect(led).toMatchObject({ className: "uses", ariaLabel: "Example a uses Example b" });
    expect(straight).toMatchObject({ type: "straight", className: led?.className, ariaLabel: led?.ariaLabel });
  });

  it("stands out with either of its beads, over the others, without another way", () => {
    for (const litId of ["a", "b"]) {
      const rendered = render({ ledLines, litId });

      expect(edgeOf(rendered, "a b")).toMatchObject({ className: "uses lit", type: "line", data: { path } });
    }

    expect(render({ ledLines, litId: "a" }).result.current.edges.map(({ id }) => id)).toEqual(["b c", "a b"]);
  });

  it("stays the same element, so that it is not drawn again, until it finds another way", () => {
    const rendered = render({ ledLines });
    const before = edgeOf(rendered, "a b");

    rendered.rerender(paramsOf({ ledLines: new Map(ledLines) }));
    expect(edgeOf(rendered, "a b")).toBe(before);

    rendered.rerender(paramsOf());
    expect(edgeOf(rendered, "a b")).toMatchObject({ type: "straight" });
  });
});
