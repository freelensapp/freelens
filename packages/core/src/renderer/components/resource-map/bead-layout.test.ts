/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { isQuickToPlace, placeBeadGroup } from "./bead-layout";
import { leadLines } from "./bead-lines";
import { type Layout, type LayoutOptions, layoutView, prepareLayout } from "./layout";

import type { GraphView, ViewNode } from "./select-view";

const node = (home: string | undefined, name: string, kind = "Service"): ViewNode => ({
  id: `${home}/${name}`,
  type: "object",
  apiVersion: "v1",
  kind,
  label: name,
  namespace: home,
  home,
  health: "ok",
});
const nodesOf = (namespace: string, ...names: string[]) => names.map((name) => node(namespace, name));

const viewOf = (nodes: ViewNode[], links: [ViewNode, ViewNode][]): GraphView => ({
  nodes,
  edges: links.map(([{ id: source }, { id: target }]) => ({
    id: `${source} ${target}`,
    source,
    target,
    label: "owns",
  })),
  total: nodes.length,
  omitted: 0,
  omittedProblems: [],
  collapsed: false,
  opened: new Set(),
});
/** Every node is connected with the first one of its namespace. */
const starsOf = (nodes: ViewNode[]) =>
  viewOf(
    nodes,
    [...Map.groupBy(nodes, ({ home }) => home).values()].flatMap(([hub, ...others]) =>
      others.map((other): [ViewNode, ViewNode] => [hub, other]),
    ),
  );
const layoutOf = (view: GraphView, options: LayoutOptions = {}) =>
  layoutView(view, { style: "beads", groupBy: "none", ...options });

describe("the beads of a resource map", () => {
  it("lie on no other one, and always in the same places", () => {
    const names = Array.from({ length: 20 }, (_, index) => `${index}`);
    const view = starsOf([...nodesOf("blue", ...names), ...nodesOf("green", ...names), node("red", "alone")]);
    const { positions } = layoutOf(view);
    const points = [...positions.values()];

    expect(positions.size).toBe(41);
    points.forEach((a, index) => {
      for (const b of points.slice(index + 1)) {
        // The names of two beads may touch, the beads may not.
        expect(Math.abs(a.x - b.x) >= 32 || Math.abs(a.y - b.y) >= 32).toBe(true);
      }
    });
    expect(layoutOf(view).positions).toEqual(positions);
  });

  it("have no line of others through them, in whatever namespaces they are", () => {
    // As an operator that installed all the others, some of which name each other.
    const operator = node("system", "operator");
    const installed = Array.from({ length: 34 }, (_, index) => node(index % 3 ? "system" : "apps", `part-${index}`));
    const view = viewOf(
      [operator, ...installed],
      [
        ...installed.map((part): [ViewNode, ViewNode] => [operator, part]),
        ...[0, 8, 16, 24, 32].map((index): [ViewNode, ViewNode] => [installed[index], installed[index + 1]]),
      ],
    );
    const { positions, groups } = layoutOf(view);
    const crossed = view.edges.flatMap(({ source, target }) => {
      const [from, to] = [positions.get(source)!, positions.get(target)!];
      const [dx, dy] = [to.x - from.x, to.y - from.y];
      const length = Math.hypot(dx, dy);

      return [...positions].filter(([other, { x, y }]) => {
        const along = ((x - from.x) * dx + (y - from.y) * dy) / length;
        const aside = Math.abs(dx * (y - from.y) - dy * (x - from.x)) / length;

        return other !== source && other !== target && along > 0 && along < length && aside < 16;
      });
    });

    expect(groups).toEqual([]);
    expect(crossed).toEqual([]);
  });

  it("have frames of their kinds, in columns in the order of the lanes", () => {
    const [service, deployment, statefulSet, pod, claim] = [
      "Service",
      "Deployment",
      "StatefulSet",
      "Pod",
      "PersistentVolumeClaim",
    ].map((kind) => ({
      ...node("shop", "web", kind),
      id: kind,
      apiVersion: ["Deployment", "StatefulSet"].includes(kind) ? "apps/v1" : "v1",
    }));
    const { groups } = layoutOf(
      viewOf(
        [claim, pod, statefulSet, deployment, service],
        [
          [service, deployment],
          [deployment, pod],
        ],
      ),
      { groupBy: "kind", maxWidth: 100 },
    );

    expect(groups.map(({ title }) => title)).toEqual([
      "Service",
      "Deployment",
      "StatefulSet",
      "Pod",
      "PersistentVolumeClaim",
    ]);
    // Its title is wider than the only bead in it.
    expect(groups[4].width).toBeGreaterThan(groups[3].width);

    const [services, deployments, statefulSets, pods, claims] = groups;

    expect([services, deployments, pods, claims].map(({ y }) => y)).toEqual([0, 0, 0, 0]);
    expect(statefulSets.x).toBe(deployments.x);
    expect(statefulSets.y).toBeGreaterThan(deployments.y + deployments.height);
    expect(deployments.x).toBeGreaterThan(services.x + services.width);
    expect(pods.x).toBeGreaterThan(deployments.x + deployments.width);
    expect(claims.x).toBeGreaterThan(pods.x + pods.width);
    expect(groups.flatMap(({ lanes }) => lanes)).toEqual([]);
  });

  it("have the frame of what several namespaces share above all the others", () => {
    const view = starsOf([...nodesOf("blue", "a", "b"), ...nodesOf("green", "c", "d"), node(undefined, "shared")]);
    const [cluster, ...others] = layoutOf(view, { groupBy: "namespace" }).groups;

    expect(cluster.title).toBe("Cluster");
    expect(others.map(({ title }) => title)).toEqual(["blue", "green"]);
    for (const { y } of others) expect(y).toBeGreaterThanOrEqual(cluster.y + cluster.height);
  });
});

describe("the layout of the beads of a resource map after a change", () => {
  const nodes = [...nodesOf("blue", "a", "b", "c"), ...nodesOf("green", "d", "e")];
  const blocksOf = (layout: Layout) => [...layout.blocks.values()];

  it("takes over the blocks when only the labels or the health of the objects changed", () => {
    const before = layoutOf(starsOf(nodes));
    const after = layoutOf(
      starsOf(nodes.map((each) => ({ ...each, labels: { check: "v2" }, health: "error" as const }))),
      { previous: before },
    );

    expect(blocksOf(after)).toHaveLength(2);
    blocksOf(after).forEach((block, index) => expect(block).toBe(blocksOf(before)[index]));
    expect(after.positions).toEqual(before.positions);
  });

  it("places only what is connected with a new object again, as without a layout before", () => {
    const before = layoutOf(starsOf(nodes));
    const more = starsOf([...nodes, node("green", "f")]);
    const after = layoutOf(more, { previous: before });

    expect(blocksOf(after)[0]).toBe(blocksOf(before)[0]);
    expect(blocksOf(before)).not.toContain(blocksOf(after)[1]);
    expect(after.positions).toEqual(layoutOf(more).positions);
  });

  it("does not depend on the order of the objects", () => {
    const { nodes: ordered, edges, ...view } = starsOf(nodes);
    const reversed = { ...view, nodes: ordered.toReversed(), edges: edges.toReversed() };

    expect(new Map([...layoutOf(reversed).positions].sort())).toEqual(
      new Map([...layoutOf(starsOf(nodes)).positions].sort()),
    );
  });
});

describe("the beads of a resource map that are placed later", () => {
  const hub = node("blue", "hub");
  const large = [hub, ...nodesOf("blue", ...Array.from({ length: 40 }, (_, index) => `part-${index}`))];
  const more = [...large, node("blue", "new"), ...nodesOf("green", "a", "b")];
  const prepare = (view: GraphView, options: LayoutOptions = {}) =>
    prepareLayout(view, { style: "beads", groupBy: "namespace", ...options });
  /** As a worker does it: it gets copies of the groups, and answers with copies, in any order. */
  const layoutLater = (view: GraphView, options?: LayoutOptions) => {
    const { groups, finish, toLead } = prepare(view, options);
    const copies = structuredClone([...groups.values()]).reverse();
    const layout = finish(new Map(copies.map((group) => [group.key, structuredClone(placeBeadGroup(group))])));

    return { ...layout, lines: structuredClone(leadLines(structuredClone(toLead(layout)))) };
  };

  it("have the same places as those that are placed at once", () => {
    const before = layoutOf(starsOf(large), { groupBy: "namespace" });

    expect(layoutLater(starsOf(large))).toEqual(before);
    expect(layoutLater(starsOf(more), { previous: before })).toEqual(
      layoutOf(starsOf(more), { groupBy: "namespace", previous: before }),
    );
  });

  it("have the same places around beads that the user moved", () => {
    const previous = layoutOf(starsOf(large), { groupBy: "namespace" });
    const options = { groupBy: "namespace", previous, pinned: new Map([[hub.id, { x: 300, y: 200 }]]) } as const;

    expect(layoutLater(starsOf(more), options)).toEqual(layoutOf(starsOf(more), options));
  });

  it("are only those of large groups, or of many, whose connections changed", () => {
    const previous = layoutOf(starsOf(large), { groupBy: "namespace" });
    const isQuick = (nodes: ViewNode[], options?: LayoutOptions) =>
      isQuickToPlace(prepare(starsOf(nodes), options).groups);
    const pinned = new Map(large.map(({ id }) => [id, { x: 0, y: 0 }]));

    expect(isQuick(large)).toBe(false);
    expect(isQuick(large.slice(0, 20))).toBe(true);
    expect(isQuick(["a", "b", "c", "d", "e"].flatMap((name) => nodesOf(name, ..."0123456789012345")))).toBe(false);
    expect(prepare(starsOf(large), { previous }).groups.size).toBe(0);
    expect([...prepare(starsOf(more), { previous }).groups.values()].map(({ ids }) => ids.length)).toEqual([42, 2]);
    // Nothing has to find a place when all the beads of a frame stay where they are.
    expect(isQuick(large, { previous, pinned })).toBe(true);
    expect(prepareLayout(starsOf(large), { style: "cards" }).groups.size).toBe(0);
  });
});
