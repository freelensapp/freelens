/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { isQuickToPlace, placeBeadGroup, withPlacesBefore } from "./bead-layout";
import { leadLines, linesToLead } from "./bead-lines";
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
  const distance = ({ positions }: Layout, a: string, b: string) => {
    const [from, to] = [positions.get(a)!, positions.get(b)!];

    return Math.hypot(from.x - to.x, from.y - to.y);
  };
  /** The beads that are on both maps, or those of the given ones, are in the same places. */
  const expectSamePlaces = (before: Layout, after: Layout, ids: Iterable<string> = after.positions.keys()) => {
    const common = [...ids].filter((id) => before.positions.has(id) && after.positions.has(id));

    expect(common.length).toBeGreaterThan(0);

    for (const id of common) {
      expect(after.positions.get(id)!.x).toBeCloseTo(before.positions.get(id)!.x);
      expect(after.positions.get(id)!.y).toBeCloseTo(before.positions.get(id)!.y);
    }
  };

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

  it("leaves everything where it was when an object joins a group, and puts that next to the others", () => {
    const before = layoutOf(starsOf(nodes));
    const after = layoutOf(starsOf([...nodes, node("green", "f")]), { previous: before });

    expect(blocksOf(after)[0]).toBe(blocksOf(before)[0]);
    expectSamePlaces(before, after);
    expect(distance(after, "green/d", "green/f")).toBeLessThan(100);
  });

  it("does not depend on the order of the objects", () => {
    const { nodes: ordered, edges, ...view } = starsOf(nodes);
    const reversed = { ...view, nodes: ordered.toReversed(), edges: edges.toReversed() };

    expect(new Map([...layoutOf(reversed).positions].sort())).toEqual(
      new Map([...layoutOf(starsOf(nodes)).positions].sort()),
    );
  });
});

describe("a large group of beads after changes", () => {
  type Links = [ViewNode, ViewNode][];
  const secret = node("shop", "secret", "Secret");
  /** A Deployment that uses the Secret, with what belongs to it. */
  const appOf = (name: string, pod = "a") => {
    const deployment = node("shop", name, "Deployment");
    const others = [
      node("shop", `${name}-service`),
      node("shop", `${name}-config`, "ConfigMap"),
      node("shop", `${name}-pod-${pod}`, "Pod"),
    ];

    return [deployment, ...others];
  };
  const appsOf = (count: number, prefix = "app") => Array.from({ length: count }, (_, i) => appOf(`${prefix}-${i}`));
  const linksOf = (apps: ViewNode[][], hub = secret): Links =>
    apps.flatMap(
      ([deployment, ...others]) => [[hub, deployment], ...others.map((other) => [deployment, other])] as Links,
    );
  const starOf = (apps: ViewNode[][]) => viewOf([secret, ...apps.flat()], linksOf(apps));
  const without = (view: GraphView, ...ids: string[]) =>
    viewOf(
      view.nodes.filter(({ id }) => !ids.includes(id)),
      view.edges
        .filter(({ source, target }) => !ids.includes(source) && !ids.includes(target))
        .map(({ source, target }) => [
          view.nodes.find(({ id }) => id === source)!,
          view.nodes.find(({ id }) => id === target)!,
        ]),
    );
  /** How many beads are elsewhere on the map. */
  const movedBetween = (before: Layout, after: Layout) =>
    [...after.positions].filter(([id, { x, y }]) => {
      const point = before.positions.get(id);

      return point && Math.hypot(point.x - x, point.y - y) > 1;
    }).length;
  const expectNoneOnOther = ({ positions }: Layout) => {
    const points = [...positions.values()];
    const touching = points.flatMap((a, index) =>
      points.slice(index + 1).filter((b) => Math.abs(a.x - b.x) < 32 && Math.abs(a.y - b.y) < 32),
    );

    expect(touching).toEqual([]);
  };
  const apps = appsOf(30);
  const star = starOf(apps);

  it.each(["none", "namespace", "kind"] as const)(
    "stays where it was when objects join and leave it, with groups by %s",
    (groupBy) => {
      const before = layoutOf(star, { groupBy });
      const joined = layoutOf(starOf([...apps, appOf("a-new")]), { groupBy, previous: before });
      const left = layoutOf(starOf(apps.toSpliced(12, 1)), { groupBy, previous: before });
      const replaced = layoutOf(starOf(apps.with(12, appOf("app-12", "b"))), { groupBy, previous: before });

      expect(joined.positions.size).toBe(125);
      for (const after of [joined, left, replaced]) {
        // The Secret has the frame below that of the ConfigMaps, which gets a new row for the new one.
        expect(movedBetween(before, after)).toBe(groupBy === "kind" && after === joined ? 1 : 0);
        expectNoneOnOther(after);
      }
    },
  );

  it("is placed from nothing on a map that opens, whatever the order of the objects", () => {
    const more = starOf([...apps, appOf("a-new")]);
    const reversed = { ...more, nodes: more.nodes.toReversed(), edges: more.edges.toReversed() };
    const opened = layoutOf(more);

    expect(new Map([...layoutOf(reversed).positions].sort())).toEqual(new Map([...opened.positions].sort()));
    // The order makes no difference after a change either.
    const previous = layoutOf(star);

    expect(new Map([...layoutOf(reversed, { previous }).positions].sort())).toEqual(
      new Map([...layoutOf(more, { previous }).positions].sort()),
    );
  });

  it("does not get worse with 30 changes of one object each", () => {
    let layout = layoutOf(star);
    let current = apps;

    for (let change = 0; change < 30; change++) {
      const at = (change * 7) % current.length;

      current = [
        current.with(at, appOf(current[at][0].label, `r${change}`)),
        current.toSpliced(at, 1),
        [...current, appOf(`new-${change}`)],
      ][change % 3];
      layout = layoutOf(starOf(current), { previous: layout });
    }

    const view = starOf(current);
    const opened = layoutOf(view);

    expectNoneOnOther(layout);
    expect(layout.width * layout.height).toBeLessThan(opened.width * opened.height * 1.3);
    expect(linesToLead(view, layout).lines.length).toBeLessThan(
      linesToLead(view, opened).lines.length + view.edges.length / 5,
    );
  });

  it("is placed from nothing again when less than half of its beads are left", () => {
    let layout = layoutOf(star);
    const sizes: number[] = [];

    for (let count = 29; count >= 10; count--) {
      const next = layoutOf(starOf(apps.slice(0, count)), { previous: layout });

      if (movedBetween(layout, next) > 0) sizes.push(next.positions.size);
      layout = next;
    }

    expect(sizes).toEqual([57]);
  });

  it("is placed from nothing when many of its objects are new", () => {
    const previous = layoutOf(starOf(apps.slice(0, 10)));

    expect(layoutOf(star, { previous }).positions).toEqual(layoutOf(star).positions);
  });

  // Looking all over the map for a place with fewer crossings takes many seconds here.
  it("takes in an object that is connected with hundreds of others in no time", { timeout: 2_000 }, () => {
    const ids = Array.from({ length: 600 }, (_, index) => `bead-${index}`);
    const places = new Map(ids.map((id, index) => [id, { x: (index % 30) * 100, y: Math.floor(index / 30) * 100 }]));
    const links = ids.filter((_, index) => index % 3 === 0).map((id) => ["all", id] as const);
    const group = withPlacesBefore({ key: "", ids: ["all", ...ids], links }, { parts: [places], around: [] });
    const { positions } = placeBeadGroup(group);

    for (const [id, place] of places) expect(positions.get(id)).toEqual(place);
    expect(positions.get("all")).toBeDefined();
  });

  it("stays when an object connects it with another group, which moves next to it as it was", () => {
    const [hub, ...others] = nodesOf("shop", "hub", "x", "y", "z");
    const small: Links = others.map((other) => [hub, other]);
    const bridge = node("shop", "bridge");
    const large = linksOf(apps);
    const nodes = [secret, ...apps.flat(), hub, ...others];
    const before = layoutOf(viewOf(nodes, [...large, ...small]));
    const after = layoutOf(viewOf([...nodes, bridge], [...large, ...small, [bridge, secret], [bridge, hub]]), {
      previous: before,
    });
    const offsets = [hub, ...others].map(({ id }) => {
      const [from, to] = [before.positions.get(id)!, after.positions.get(id)!];

      return { x: to.x - from.x, y: to.y - from.y };
    });

    expect(before.blocks.size).toBe(2);
    expect(after.blocks.size).toBe(1);
    expect(movedBetween(before, after)).toBeLessThanOrEqual(4);
    for (const { x, y } of offsets) {
      expect(x).toBeCloseTo(offsets[0].x);
      expect(y).toBeCloseTo(offsets[0].y);
    }
    expectNoneOnOther(after);
  });

  it("stays when it falls apart, in two parts or in many", () => {
    const [second, bridge] = [node("shop", "second", "Secret"), node("shop", "bridge")];
    const more = appsOf(20, "other");
    const both = viewOf(
      [secret, second, bridge, ...apps.flat(), ...more.flat()],
      [...linksOf(apps), ...linksOf(more, second), [bridge, secret], [bridge, second]],
    );
    const before = layoutOf(both);
    const halves = layoutOf(without(both, bridge.id), { previous: before });
    const pieces = layoutOf(without(both, secret.id), { previous: before });

    expect(halves.blocks.size).toBe(2);
    expect(pieces.blocks.size).toBe(31);
    expect(movedBetween(before, halves)).toBe(0);
    expect(movedBetween(before, pieces)).toBe(0);

    // They stay with the next change too, although their boxes are on each other.
    const later = layoutOf(without(both, secret.id, more[3][3].id), { previous: pieces });

    expect(movedBetween(before, later)).toBe(0);
  });

  it("does not move the groups that a change does not concern", () => {
    const others = ["b", "c", "d"].flatMap((name) => nodesOf(name, "hub", "1", "2", "3", "4"));
    const view = (count: number) => {
      const { nodes, edges, ...rest } = starsOf(others);
      const large = starOf(appsOf(count));

      return { ...rest, nodes: [...nodes, ...large.nodes], edges: [...edges, ...large.edges] };
    };

    for (const groupBy of ["none", "namespace"] as const) {
      let layout = layoutOf(view(20), { groupBy, maxWidth: 1600 });

      for (const count of [21, 20, 19]) {
        const next = layoutOf(view(count), { groupBy, maxWidth: 1600, previous: layout });

        expect(movedBetween(layout, next)).toBe(0);
        layout = next;
      }
    }
  });

  it("is wrapped again when the width of the map changes", () => {
    const many = starsOf(["a", "b", "c", "d", "e", "f"].flatMap((name) => nodesOf(name, "hub", "1", "2", "3")));
    const previous = layoutOf(many, { maxWidth: 2000 });

    expect(layoutOf(many, { maxWidth: 500, previous }).positions).toEqual(layoutOf(many, { maxWidth: 500 }).positions);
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
