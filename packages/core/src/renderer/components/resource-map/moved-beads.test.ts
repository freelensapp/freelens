/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { type Layout, layoutView, nodeSizes } from "./layout";
import { type MovedBeads, moveBead, noMovedBeads, placeMovedBeads, scrollSpeedOf } from "./moved-beads";

import type { ResourceMapGroupBy } from "./grouping";
import type { GraphView, ViewNode } from "./select-view";

const nodesOf = (namespace: string, ...names: string[]) =>
  names.map(
    (name): ViewNode => ({
      id: `${namespace}/${name}`,
      type: "object",
      apiVersion: "v1",
      kind: "Service",
      label: name,
      namespace,
      health: "ok",
    }),
  );

/** Every node is connected with the first one of its namespace. */
const viewOf = (nodes: ViewNode[], isReversed = false): GraphView => {
  const edges = nodes.flatMap(({ id, namespace }) => {
    const source = nodes.find((node) => node.namespace === namespace)!.id;

    return source === id ? [] : [{ id: `${source} ${id}`, source, target: id, label: "owns" }];
  });

  return {
    nodes: isReversed ? nodes.toReversed() : nodes,
    edges: isReversed ? edges.toReversed() : edges,
    total: nodes.length,
    omitted: 0,
    omittedProblems: [],
    collapsed: false,
  };
};

const layoutOf = (nodes: ViewNode[], groupBy: ResourceMapGroupBy, pinned?: MovedBeads, previous?: Layout): Layout =>
  layoutView(viewOf(nodes), { style: "beads", groupBy, pinned, previous });

const { width, height } = nodeSizes.beads;
const map = { width: 1000, height: 500 };
const padding = 16;

describe("the moved beads of a resource map", () => {
  const nodes = [...nodesOf("blue", "a", "b", "c"), ...nodesOf("green", "d", "e")];
  const drag = (layout: Layout, id: string, x: number, y: number) =>
    moveBead(noMovedBeads, layout, { id, position: { x, y }, map });

  it("puts a bead where it was dragged to, and leaves the others", () => {
    const layout = layoutOf(nodes, "none");
    const placed = placeMovedBeads(layout, drag(layout, "blue/a", 800, 400));

    expect(placed.width).toBe(800 + width + padding);
    expect(placed.height).toBe(400 + height + padding);

    for (const [id, { x, y }] of placed.positions) {
      const expected = id === "blue/a" ? { x: 800, y: 400 } : layout.positions.get(id)!;

      expect(x).toBeCloseTo(expected.x);
      expect(y).toBeCloseTo(expected.y);
    }
  });

  it("keeps a bead on a map without frames", () => {
    const layout = layoutOf(nodes, "none");
    const place = (x: number, y: number) =>
      placeMovedBeads(layout, drag(layout, "blue/a", x, y)).positions.get("blue/a");

    expect(place(-50, -50)).toEqual({ x: padding, y: padding });
    expect(place(5000, 5000)).toEqual({ x: map.width - width - padding, y: map.height - height - padding });
  });

  it("keeps a bead in its frame, below the title", () => {
    const layout = layoutOf(nodes, "namespace");
    const frame = layout.groups.find(({ title }) => title === "blue")!;
    const place = (x: number, y: number) =>
      placeMovedBeads(layout, drag(layout, "blue/a", x, y)).positions.get("blue/a")!;

    expect(place(5000, 5000).x).toBeCloseTo(frame.x + frame.width - width - padding);
    expect(place(5000, 5000).y).toBeCloseTo(frame.y + frame.height - height - padding);
    expect(place(-50, -50).x).toBe(frame.x + padding);
    expect(place(-50, -50).y).toBeGreaterThan(frame.y + padding);
  });

  it.each(["none", "namespace"] as const)("keeps the places when the map changes, with groups by %s", (groupBy) => {
    const before = layoutOf(nodes, groupBy);
    const moved = drag(before, "blue/a", before.positions.get("blue/b")!.x, 5000);
    const more = [...nodes, ...nodesOf("blue", "new-1", "new-2")];
    const after = layoutOf(more, groupBy, moved);
    const placed = placeMovedBeads(after, moved);
    const areaOf = (id: string) => after.areas.get(id)!;

    for (const { id } of nodesOf("blue", "a", "b", "c")) {
      expect(after.positions.get(id)!.x - areaOf(id).x).toBeCloseTo(moved.get(id)!.x);
      expect(after.positions.get(id)!.y - areaOf(id).y).toBeCloseTo(moved.get(id)!.y);
      expect(placed.positions.get(id)!.x).toBeCloseTo(after.positions.get(id)!.x);
      expect(placed.positions.get(id)!.y).toBeCloseTo(after.positions.get(id)!.y);
    }

    // The new ones stand next to what they are connected with, and on no other bead.
    const hub = after.positions.get("blue/a")!;

    for (const { id } of nodesOf("blue", "new-1", "new-2")) {
      const point = after.positions.get(id)!;

      expect(Math.hypot(point.x - hub.x, point.y - hub.y)).toBeLessThan(250);

      for (const [other, { x, y }] of after.positions) {
        if (other !== id) expect(Math.hypot(point.x - x, point.y - y)).toBeGreaterThan(40);
      }
    }
  });

  it("keeps the places of the new beads with the next change", () => {
    const before = layoutOf(nodes, "namespace");
    const moved = drag(before, "blue/a", 5000, 5000);
    const more = [...nodes, ...nodesOf("blue", "new-1")];
    const after = layoutOf(more, "namespace", moved, before);
    const later = layoutOf([...more, ...nodesOf("blue", "new-2", "new-3")], "namespace", moved, after);
    const placeOf = (layout: Layout) => {
      const [point, area] = [layout.positions.get("blue/new-1")!, layout.areas.get("blue/new-1")!];

      return [point.x - area.x, point.y - area.y];
    };

    expect(moved.has("blue/new-1")).toBe(false);
    placeOf(later).forEach((value, index) => expect(value).toBeCloseTo(placeOf(after)[index]));
  });

  it("moves the beads with their frame", () => {
    const before = layoutOf(nodes, "namespace");
    const start = before.positions.get("green/d")!;
    const moved = drag(before, "green/d", start.x, start.y);
    const after = layoutOf([...nodes, ...nodesOf("blue", "f", "g", "h", "i")], "namespace", moved);
    const offset = after.areas.get("green/d")!.x - before.areas.get("green/d")!.x;

    expect(offset).not.toBe(0);
    expect(placeMovedBeads(after, moved).positions.get("green/d")!.x).toBeCloseTo(start.x + offset);
  });

  it("scrolls the canvas while the pointer and the bead are at its edge", () => {
    expect(scrollSpeedOf(600, 300, 280, 320)).toBe(0);
    expect(scrollSpeedOf(600, 10, 0, 40)).toBeLessThan(0);
    expect(scrollSpeedOf(600, 590, 560, 600)).toBeGreaterThan(0);
    expect(scrollSpeedOf(600, 599, 570, 610)).toBeGreaterThan(scrollSpeedOf(600, 570, 540, 580));
    expect(scrollSpeedOf(600, 5000, 560, 600)).toBe(scrollSpeedOf(600, 600, 560, 600));
  });

  it("does not scroll away from a bead that stopped at the end of its frame", () => {
    expect(scrollSpeedOf(600, 595, 400, 440)).toBe(0);
    expect(scrollSpeedOf(600, 5, 200, 240)).toBe(0);
  });

  it("leaves out a bead that is no longer on the map", () => {
    const layout = layoutOf(nodes, "none");
    const moved = drag(layout, "blue/b", 900, 400);
    const after = layoutOf(
      nodes.filter(({ id }) => id !== "blue/b"),
      "none",
      moved,
    );
    const placed = placeMovedBeads(after, moved);

    expect(placed.positions.has("blue/b")).toBe(false);
    expect(placed.width).toBeCloseTo(after.width);
  });
});

describe("the layout of a resource map after a change", () => {
  const nodes = [...nodesOf("blue", "a", "b", "c"), ...nodesOf("green", "d", "e")];
  const blocksOf = (layout: Layout) => [...layout.blocks.values()];

  it("takes over the blocks when only the labels or the health of the objects changed", () => {
    const before = layoutOf(nodes, "none");
    const after = layoutOf(
      nodes.map((node) => ({ ...node, labels: { check: "v2" }, health: "error" as const })),
      "none",
      undefined,
      before,
    );

    expect(blocksOf(after)).toHaveLength(2);
    blocksOf(after).forEach((block, index) => expect(block).toBe(blocksOf(before)[index]));
    expect(after.positions).toEqual(before.positions);
  });

  it("places only what is connected with a new object again, as without a layout before", () => {
    const before = layoutOf(nodes, "none");
    const more = [...nodes, ...nodesOf("green", "f")];
    const after = layoutOf(more, "none", undefined, before);

    expect(blocksOf(after)[0]).toBe(blocksOf(before)[0]);
    expect(blocksOf(before)).not.toContain(blocksOf(after)[1]);
    expect(after.positions).toEqual(layoutOf(more, "none").positions);
  });

  it("does not depend on the order of the objects", () => {
    expect(new Map([...layoutOf(nodes, "none").positions].sort())).toEqual(
      new Map([...layoutView(viewOf([...nodes], true), { style: "beads", groupBy: "none" }).positions].sort()),
    );
  });
});
