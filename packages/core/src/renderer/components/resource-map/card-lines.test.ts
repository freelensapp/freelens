/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { routeLines } from "./card-lines";
import { cardSize, layoutView } from "./layout";

import type { LayoutOptions, Point } from "./layout";
import type { GraphView, ViewNode } from "./select-view";

const kinds = ["Ingress", "Service", "Deployment", "Pod", "ConfigMap"];
const lanes = kinds.map((kind) => ({ kinds: [{ kind, apiVersion: "v1" }] }));

/** A map of `Kind/name` nodes, from the lines between them. A namespace goes before the name, as in `Pod/shop:web`. */
const mapOf = (...pairs: [string, string][]): GraphView => {
  const nodes = [...new Set(pairs.flat())].map((id): ViewNode => {
    const [kind, name] = id.split("/");

    return {
      id,
      type: "object",
      kind,
      apiVersion: "v1",
      label: name,
      home: name.includes(":") ? name.split(":")[0] : "default",
      health: "ok",
    };
  });

  return {
    nodes,
    edges: pairs.map(([source, target]) => ({ id: `${source} ${target}`, source, target, label: "uses" })),
    total: nodes.length,
    omitted: 0,
    omittedProblems: [],
    collapsed: false,
    opened: new Set(),
  };
};

const segmentsOf = (points: readonly Point[]) => points.slice(1).map((to, index) => [points[index], to] as const);

const problemsOf = (view: GraphView, options?: LayoutOptions) => {
  const layout = layoutView(view, { lanes, ...options });
  const lines = routeLines(layout, view.edges);
  const { width, height } = cardSize;
  const segments = view.edges.flatMap(({ id, source, target }) =>
    segmentsOf(lines.get(id) as Point[]).map(([a, b]) => ({
      id,
      ends: [source, target],
      isLevel: a.y === b.y,
      left: Math.min(a.x, b.x),
      right: Math.max(a.x, b.x),
      top: Math.min(a.y, b.y),
      bottom: Math.max(a.y, b.y),
    })),
  );
  const underCards = segments.flatMap(({ id, left, right, top, bottom }) =>
    [...layout.positions]
      .filter(([, { x, y }]) => left < x + width && right > x && top < y + height && bottom > y)
      .map(([card]) => `${id} under ${card}`),
  );
  const shared = segments.flatMap((a, index) =>
    segments
      .slice(index + 1)
      .filter((b) => {
        if (a.isLevel !== b.isLevel || a.ends.some((end) => b.ends.includes(end))) return false;

        return a.isLevel
          ? Math.abs(a.top - b.top) < 1.5 && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
          : Math.abs(a.left - b.left) < 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      })
      .map((b) => `${a.id} on ${b.id}`),
  );

  return { underCards: [...new Set(underCards)], shared: [...new Set(shared)], lines, layout };
};

describe("the lines between the cards of a resource map", () => {
  it("goes around the card between an object and what it leads to two columns further", () => {
    const { underCards, shared, lines } = problemsOf(
      mapOf(["Ingress/admin", "Deployment/admin"], ["Service/other", "Deployment/admin"]),
    );

    expect(underCards).toEqual([]);
    expect(shared).toEqual([]);
    expect(lines.get("Service/other Deployment/admin")).toHaveLength(2);
  });

  it("does not let two gateways share a line when only one of them leads to a route", () => {
    expect(
      problemsOf(
        mapOf(
          ["Ingress/edge", "Service/both"],
          ["Ingress/edge", "Service/shop"],
          ["Ingress/internal", "Service/both"],
          ["Service/both", "Deployment/api"],
          ["Service/shop", "Deployment/api"],
          ["Service/shop", "Deployment/shop"],
        ),
      ),
    ).toMatchObject({ underCards: [], shared: [] });
  });

  it("goes straight over the columns between two objects at the same height", () => {
    const { lines } = problemsOf(
      mapOf(
        ["Ingress/a", "Service/a"],
        ["Service/a", "Deployment/a"],
        ["Deployment/a", "Pod/a"],
        ["Ingress/b", "ConfigMap/b"],
      ),
    );

    expect(lines.get("Ingress/b ConfigMap/b")).toHaveLength(2);
  });

  it("does not lead a line into the turn of another one that ends at the same card", () => {
    const { edges } = mapOf(
      ["Ingress/edge", "Service/both"],
      ["Ingress/edge", "Service/shop"],
      ["Ingress/internal", "Service/both"],
    );
    const positions = new Map([
      ["Ingress/edge", { x: 0, y: 0 }],
      ["Ingress/internal", { x: 0, y: 60 }],
      ["Service/both", { x: 266, y: 0 }],
      ["Service/shop", { x: 266, y: 60 }],
    ]);
    const lines = routeLines({ ...layoutView(mapOf(), { lanes }), width: 476, height: 108, positions }, edges);
    const [toShop, toBoth] = ["Ingress/edge Service/shop", "Ingress/internal Service/both"].map(
      (id) => lines.get(id) as Point[],
    );

    // Otherwise the line from `internal` would seem to lead to `shop`, too, from the right or from the left.
    expect(toShop[1].x).toBeLessThan(toBoth[1].x);
    expect(toShop.at(-1)?.y).not.toBe(toBoth[0].y);
  });

  it("draws lines against the direction of the columns, in one column and to other namespaces", () => {
    const view = mapOf(
      ["Pod/a:one", "Service/a:one"],
      ["Service/a:one", "Service/a:two"],
      ["Service/a:one", "Pod/a:two"],
      ["Service/a:two", "Pod/b:three"],
      ["Ingress/b:four", "Pod/a:two"],
    );
    const { underCards, shared, lines, layout } = problemsOf(view);

    expect(underCards).toEqual([]);
    expect(shared).toEqual([]);

    const backwards = lines.get("Pod/a:one Service/a:one") as Point[];

    // Its arrow is at the right side of the card on the left.
    expect(backwards[0].x).toBeLessThan(layout.positions.get("Pod/a:one")!.x);
    expect(backwards.at(-1)!.x).toBeGreaterThan(layout.positions.get("Service/a:one")!.x + cardSize.width);
  });

  it("keeps an object next to its own ones when it also uses a shared one", () => {
    const apps = Array.from({ length: 20 }, (_, index) => `app-${String(index).padStart(2, "0")}`);
    const { underCards, shared, layout } = problemsOf(
      mapOf(
        ...apps.flatMap((app): [string, string][] => [
          [`Deployment/${app}`, `Pod/${app}`],
          [`Deployment/${app}`, `ConfigMap/${app}`],
          [`Deployment/${app}`, "ConfigMap/shared"],
        ]),
      ),
    );
    const heightOf = (id: string) => layout.positions.get(id)!.y;

    expect(underCards).toEqual([]);
    expect(shared).toEqual([]);

    for (const app of apps) {
      expect(Math.abs(heightOf(`Deployment/${app}`) - heightOf(`ConfigMap/${app}`))).toBeLessThan(10);
    }
  });

  it("places the pods next to their workloads also when the column behind them is the longest one", () => {
    const apps = Array.from({ length: 20 }, (_, index) => `app-${String(index).padStart(2, "0")}`);
    const { layout } = problemsOf(
      mapOf(
        ...apps.flatMap((app): [string, string][] => [
          [`Deployment/${app}`, `Pod/${app}`],
          [`Deployment/${app}`, `ConfigMap/${app}`],
          [`Deployment/${app}`, `ConfigMap/${app}-extra`],
          [`Deployment/${app}`, "ConfigMap/shared"],
        ]),
      ),
    );

    for (const app of apps) {
      expect(layout.positions.get(`Pod/${app}`)?.y).toBeCloseTo(layout.positions.get(`Deployment/${app}`)!.y);
    }
  });

  it("leads the lines of a collapsed namespace around the others", () => {
    const view = mapOf(
      ...Array.from({ length: 20 }, (_, index): [string, string] => [`Namespace/${index}`, `Pod/${index % 3}`]),
      ["Service/a:one", "Pod/0"],
      ["Service/a:one", "Pod/a:one"],
      ["Ingress/a:one", "Pod/a:one"],
    );
    const nodes = view.nodes.map((node) => ({
      ...node,
      type: node.kind === "Namespace" ? ("namespace" as const) : node.type,
      home: node.label.startsWith("a:") ? "a" : undefined,
    }));
    const { underCards, shared, layout } = problemsOf({ ...view, nodes });

    expect(layout.groups.map(({ title }) => title)).toEqual(["Cluster", "a"]);
    expect(underCards).toEqual([]);
    expect(shared).toEqual([]);
  });

  it("keeps the lines away from the cards when frames of the same columns are next to each other", () => {
    const view = mapOf(
      ...Array.from({ length: 16 }, (_, index) => `ns${index}`).flatMap((namespace): [string, string][] => [
        [`Ingress/${namespace}:x`, `Service/${namespace}:x`],
        [`Ingress/${namespace}:x`, `Pod/${namespace}:x`],
        [`Service/${namespace}:x`, `ConfigMap/${namespace}:x`],
        [`Deployment/${namespace}:x`, `Pod/${namespace}:x`],
        [`Deployment/${namespace}:x`, `ConfigMap/${namespace}:x`],
      ]),
    );
    const { underCards, shared, layout } = problemsOf(view);

    expect(new Set(layout.groups.map(({ x }) => x)).size).toBe(2);
    expect(underCards).toEqual([]);
    expect(shared).toEqual([]);
  });

  it("keeps every line away from the cards on a crowded map", () => {
    const pairs = Array.from({ length: 200 }, (_, index): [string, string] => {
      const lane = index % 4;
      const next = lane + 1 + ((index * 7) % (4 - lane));

      return [`${kinds[lane]}/x${(index * 5) % 13}`, `${kinds[next]}/x${(index * 11) % 17}`];
    });
    const unique = [...new Map(pairs.map((pair) => [pair.join(" "), pair])).values()];

    expect(problemsOf(mapOf(...unique)).underCards).toEqual([]);
  });

  it("draws the same lines whatever the order of the edges is", () => {
    const view = mapOf(
      ["Ingress/a", "Pod/b"],
      ["Ingress/c", "Pod/a"],
      ["Service/a", "Pod/a"],
      ["Service/b", "Pod/b"],
      ["Service/c", "Deployment/c"],
      ["Deployment/c", "Pod/a"],
    );
    const turned = { ...view, edges: [...view.edges].reverse() };
    const layout = layoutView(view, { lanes });

    expect(new Map([...routeLines(layout, turned.edges)].sort())).toEqual(
      new Map([...routeLines(layout, view.edges)].sort()),
    );
  });
});
