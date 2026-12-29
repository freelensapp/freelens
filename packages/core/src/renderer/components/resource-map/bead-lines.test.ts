/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { beadClearance } from "./bead-layout";
import { type LineBead, leadLines, linesToLead, middleOf } from "./bead-lines";
import { type LayoutOptions, layoutView } from "./layout";

import type { Layout, Point } from "./layout";
import type { GraphView, ViewNode } from "./select-view";

/** The points along a path, about a pixel from each other. */
const pointsOf = (path: string): Point[] => {
  const points: Point[] = [];
  let at = { x: 0, y: 0 };

  for (const [, command, numbers] of path.matchAll(/([MLA])([^MLA]+)/g)) {
    const values = numbers.split(/[ ,]/).map(Number);
    const [x, y] = values.slice(-2);
    const [dx, dy] = [x - at.x, y - at.y];
    const length = Math.hypot(dx, dy);
    const count = command === "M" ? 0 : Math.ceil(length);

    // Every bend is less than half a circle, so its middle is on the far side of its chord.
    const [radius, , , , sweep] = values;
    const bulge = command === "A" ? (sweep ? 1 : -1) * (radius - Math.sqrt(radius ** 2 - (length / 2) ** 2)) : 0;

    for (let step = 1; step < count; step++) {
      const part = step / count;
      const along = (part - 0.5) * length;
      const aside = bulge ? Math.sign(bulge) * (Math.sqrt(radius ** 2 - along ** 2) - radius + Math.abs(bulge)) : 0;

      points.push({ x: at.x + dx * part + (dy / length) * aside, y: at.y + dy * part - (dx / length) * aside });
    }

    at = { x, y };
    points.push(at);
  }

  return points;
};

const distanceTo = (points: readonly Point[], { x, y }: Point) =>
  Math.min(...points.map((point) => Math.hypot(point.x - x, point.y - y)));

const bead = (id: string, x: number, y: number): LineBead => ({ id, x, y, letters: 6 });
const line = (source: string, target: string) => ({ id: `${source} ${target}`, source, target });
/** How near each line comes to a bead that it does not end at. */
const nearestOf = (beads: readonly LineBead[], lines: readonly ReturnType<typeof line>[]) => {
  const led = leadLines({ beads, lines });
  const byId = new Map(beads.map((each) => [each.id, each]));

  return lines.map(({ id, source, target }) => {
    const [from, to] = [byId.get(source), byId.get(target)] as [LineBead, LineBead];
    const points = pointsOf(led.get(id)?.path ?? `M${from.x},${from.y}L${to.x},${to.y}`);

    return Math.min(...beads.filter((each) => each !== from && each !== to).map((each) => distanceTo(points, each)));
  });
};

const node = (home: string, name: string, fields: Partial<ViewNode> = {}): ViewNode => ({
  id: `${home}/${name}`,
  type: "object",
  apiVersion: "v1",
  kind: "Service",
  label: name,
  namespace: home,
  home,
  health: "ok",
  ...fields,
});
const viewOf = (nodes: ViewNode[], links: [ViewNode, ViewNode][]): GraphView => ({
  nodes,
  edges: links.map(([{ id: source }, { id: target }]) => ({ ...line(source, target), label: "uses" })),
  total: nodes.length,
  omitted: 0,
  omittedProblems: [],
  collapsed: false,
  opened: new Set(),
});
const layoutOf = (view: GraphView, options: LayoutOptions = {}) => layoutView(view, { style: "beads", ...options });
/** The lines that run through a bead that they do not end at. */
const linesThroughBeads = ({ nodes, edges }: GraphView, { positions, lines }: Pick<Layout, "positions" | "lines">) => {
  const middles = new Map([...positions].map(([id, position]) => [id, middleOf(position)]));

  return edges
    .filter(({ id, source, target }) => {
      const [from, to] = [middles.get(source), middles.get(target)] as [Point, Point];
      const points = pointsOf(lines.get(id)?.path ?? `M${from.x},${from.y}L${to.x},${to.y}`);

      return nodes.some(
        ({ id }) => id !== source && id !== target && distanceTo(points, middles.get(id) as Point) < beadClearance,
      );
    })
    .map(({ id }) => id);
};
const straight = (layout: Layout): Layout => ({ ...layout, lines: new Map() });

describe("the lines that go around beads", () => {
  it("are none with nothing in their way, also next to a bead", () => {
    const beads = [bead("a", 0, 0), bead("b", 400, 0), bead("beside", 200, beadClearance)];

    expect(leadLines({ beads, lines: [line("a", "b")] })).toEqual(new Map());
  });

  it("start and end in the middle of their beads, and go around the shorter way in a single bend", () => {
    const beads = [bead("a", 0, 0), bead("b", 400, 0), bead("between", 200, 8)];
    const { path, from, to } = leadLines({ beads, lines: [line("a", "b")] }).get("a b")!;
    const points = pointsOf(path);

    expect([from, to]).toEqual([
      { x: 0, y: 0 },
      { x: 400, y: 0 },
    ]);
    expect([points[0], points.at(-1)]).toEqual([from, to]);
    expect(path.match(/A/g)).toHaveLength(1);
    expect(distanceTo(points, beads[2])).toBeGreaterThanOrEqual(beadClearance);
    // It goes by above the bead, and no further from it than it has to.
    expect(Math.max(...points.map(({ y }) => y))).toBeLessThan(1);
    expect(Math.min(...points.map(({ y }) => y))).toBeGreaterThan(-24);
  });

  it("lie next to each other around the same bead, in the order in which they do not cross", () => {
    const targets = [-30, -10, 10, 30].map((y, index) => bead(`target-${index}`, 700 + index * 90, y * 5));
    const beads = [bead("hub", 0, 0), bead("between", 200, 20), ...targets];
    const lines = targets.map(({ id }) => line("hub", id));
    const led = leadLines({ beads, lines });
    const around = lines.flatMap(({ id }) => (led.has(id) ? [pointsOf(led.get(id)!.path)] : []));

    expect(around.length).toBeGreaterThan(1);
    for (const nearest of nearestOf(beads, lines)) expect(nearest).toBeGreaterThanOrEqual(beadClearance);

    /** The heights of the lines above, or below, the bead that they go around. */
    const heights = around.map((points) => points.find(({ x }) => x >= 200)!.y).sort((a, b) => a - b);

    heights.slice(1).forEach((height, index) => expect(height - heights[index]).toBeGreaterThan(2));

    // The higher one of two above the bead stays above the other one behind it.
    const above = around.filter((points) => points.find(({ x }) => x >= 200)!.y < 20);
    const orderAt = (x: number) =>
      above
        .map((points, index) => ({ index, y: points.find((point) => point.x >= x)!.y }))
        .sort((a, b) => a.y - b.y)
        .map(({ index }) => index);

    expect(orderAt(500)).toEqual(orderAt(200));
  });

  it("keep off all the beads of a grid", () => {
    const beads = Array.from({ length: 100 }, (_, index) =>
      bead(`bead-${index}`, (index % 10) * 120, Math.floor(index / 10) * 84),
    );
    const lines = beads.slice(1).map(({ id }, index) => line(`bead-${(index * 37) % 100}`, id));
    const own = lines.filter(({ source, target }) => source !== target);

    for (const nearest of nearestOf(beads, own)) expect(nearest).toBeGreaterThanOrEqual(beadClearance);
  });

  it("are the same for beads and lines that come in another order", () => {
    const beads = Array.from({ length: 40 }, (_, index) =>
      bead(`bead-${index}`, (index % 8) * 120, Math.floor(index / 8) * 84),
    );
    const lines = beads.slice(1).map(({ id }) => line("bead-0", id));
    const led = leadLines({ beads, lines });

    expect(led.size).toBeGreaterThan(5);
    expect(Object.fromEntries(leadLines({ beads: beads.toReversed(), lines: lines.toReversed() }))).toEqual(
      Object.fromEntries(led),
    );
  });

  it("come as near as they have to when a bead stands on one of their ends", () => {
    const beads = [bead("a", 0, 0), bead("b", 400, 0), bead("on b", 385, 0)];
    const [nearest] = nearestOf(beads, [line("a", "b")]);

    expect(nearest).toBeGreaterThan(12);
  });

  it("find a way between beads that the user put close to each other", () => {
    // Between most of them there is no room, and a bend around one of them runs into the next one.
    const crowd = [
      [185, -35],
      [140, -30],
      [270, -70],
      [220, 80],
      [115, -55],
      [300, -5],
      [125, 20],
      [185, 15],
      [210, 40],
      [270, 20],
      [265, 55],
    ].map(([x, y], index) => bead(`crowd-${index}`, x, y));
    const beads = [bead("a", 0, 0), bead("b", 400, 0), ...crowd];
    const lines = [line("a", "b")];

    expect(leadLines({ beads, lines }).size).toBe(1);
    expect(nearestOf(beads, lines)[0]).toBeGreaterThanOrEqual(beadClearance);
  });

  it("are found from their other end when the search from the first one comes to a dead end", () => {
    // From `a`, the best way to the bead above it is one that does not go on to `b`.
    const beads = [
      bead("a", 0, 0),
      bead("b", 200, 0),
      bead("beside b", 240, 5),
      bead("below a", 10, 45),
      bead("above a", 45, -40),
      bead("next to a", 35, 5),
    ];
    const [there, back] = [line("a", "b"), line("b", "a")];
    const led = leadLines({ beads, lines: [there] }).get(there.id);
    const ledBack = leadLines({ beads, lines: [back] }).get(back.id);

    expect(led).toMatchObject({ from: { x: 0, y: 0 }, to: { x: 200, y: 0 } });
    expect(ledBack).toMatchObject({ from: { x: 200, y: 0 }, to: { x: 0, y: 0 } });

    const [points, pointsBack] = [pointsOf(led!.path), pointsOf(ledBack!.path)];

    // It starts at its own source, and is the same way as that of a line in the other direction.
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points.at(-1)).toEqual({ x: 200, y: 0 });
    for (const point of points) expect(distanceTo(pointsBack, point)).toBeLessThan(1);
    expect(nearestOf(beads, [there])[0]).toBeGreaterThanOrEqual(beadClearance);
  });

  it("stay straight when there is no way", () => {
    const fence = Array.from({ length: 16 }, (_, index) =>
      bead(`fence-${index}`, 80 * Math.cos((index * Math.PI) / 8), 80 * Math.sin((index * Math.PI) / 8)),
    );

    expect(leadLines({ beads: [bead("a", 0, 0), bead("b", 400, 3), ...fence], lines: [line("a", "b")] })).toEqual(
      new Map(),
    );
  });
});

describe("the lines between the frames of a map", () => {
  it("go around the beads of a frame between their ends, and of the frames of their ends", () => {
    const kinds = ["Ingress", "Service", "Deployment"];
    const [ingresses, services, deployments] = kinds.map((kind) =>
      Array.from({ length: 8 }, (_, index) => node(kind, `${index}`, { kind })),
    );
    const view = viewOf(
      [...ingresses, ...services, ...deployments],
      ingresses.flatMap((ingress, index): [ViewNode, ViewNode][] => [
        [ingress, deployments[index]],
        [ingress, services[(index * 3) % 8]],
      ]),
    );
    const layout = layoutOf(view, { groupBy: "kind" });

    expect(linesThroughBeads(view, straight(layout)).length).toBeGreaterThan(5);
    expect(linesThroughBeads(view, layout)).toEqual([]);
  });

  it("stay where they are when a line inside a frame goes around the same bead", () => {
    const beads = [bead("a", 0, 0), bead("b", 200, 0), bead("c", 400, 0), bead("d", 0, 60), bead("e", 400, 60)];
    // Both of them go around the same side of b.
    const between = { ...line("a", "c"), isBetweenFrames: true };
    const inFrame = { ...line("c", "a"), id: "in the frame" };
    const alone = leadLines({ beads, lines: [between] });
    const both = leadLines({ beads, lines: [inFrame, between] });

    expect(both.size).toBe(2);
    expect(both.get(between.id)).toEqual(alone.get(between.id));

    const [first, second] = [between, inFrame].map(({ id }) => distanceTo(pointsOf(both.get(id)!.path), beads[1]));

    // The other one makes room for it.
    expect(second).toBeGreaterThan(first + 2);
  });

  it("go around collapsed namespaces, also from one of them to another", () => {
    const collapsed = Array.from({ length: 9 }, (_, index) =>
      node(`ns-${index}`, "", { id: `namespace:ns-${index}`, type: "namespace", kind: "Namespace", home: undefined }),
    );
    const opened = ["a", "b"].map((name) => node("shop", name));
    const view = viewOf(
      [...opened, ...collapsed],
      [[opened[0], collapsed[8]], ...collapsed.slice(1).map((other): [ViewNode, ViewNode] => [collapsed[0], other])],
    );
    const layout = layoutOf(view);

    expect(linesThroughBeads(view, straight(layout)).length).toBeGreaterThan(0);
    expect(linesThroughBeads(view, layout)).toEqual([]);
  });

  it("go around a bead that the user drags into their way, and are straight again without it", () => {
    const [a, b, c] = ["a", "b", "c"].map((name) => node(name, name));
    const view = viewOf([a, b, c], [[a, c]]);
    const layout = layoutOf(view);
    const [from, to] = [layout.positions.get(a.id), layout.positions.get(c.id)] as [Point, Point];
    const withMoved = (position: Point) => {
      const positions = new Map([...layout.positions, [b.id, position]]);

      return { positions, lines: leadLines(linesToLead(view, layout, new Map([[b.id, position]]))) };
    };
    const inTheWay = withMoved({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
    const aside = withMoved({ x: (from.x + to.x) / 2, y: from.y + 300 });

    expect(linesThroughBeads(view, { ...inTheWay, lines: new Map() })).toHaveLength(1);
    expect(inTheWay.lines.size).toBe(1);
    expect(linesThroughBeads(view, inTheWay)).toEqual([]);
    expect(aside.lines.size).toBe(0);
  });

  it("are the same for objects that come in another order", () => {
    const members = ["blue", "green", "red"].flatMap((home) =>
      Array.from({ length: 6 }, (_, index) => node(home, `${index}`)),
    );
    const links = members.map((member, index): [ViewNode, ViewNode] => [member, members[(index * 7 + 5) % 18]]);
    const layout = layoutOf(viewOf(members, links));

    expect(layout.lines.size).toBeGreaterThan(0);
    expect(Object.fromEntries(layoutOf(viewOf(members.toReversed(), links.toReversed())).lines)).toEqual(
      Object.fromEntries(layout.lines),
    );
  });
});

describe("the lines inside a frame and on a map without frames", () => {
  /** Deployments around a Secret that they and their pods use. */
  const appsOf = (home: string, count: number) => {
    const secret = node(home, "shared", { kind: "Secret" });
    const apps = Array.from({ length: count }, (_, index) => node(home, `app-${index}`, { kind: "Deployment" }));
    const pods = apps.map(({ label }) => node(home, `${label}-pod`, { kind: "Pod" }));
    const links = apps.flatMap((app, index): [ViewNode, ViewNode][] => [
      [app, secret],
      [app, pods[index]],
      [pods[index], secret],
    ]);

    return { nodes: [secret, ...apps, ...pods], links };
  };
  const shop = appsOf("shop", 50);
  const ops = appsOf("ops", 4);
  const large = viewOf([...shop.nodes, ...ops.nodes], [...shop.links, ...ops.links]);

  it.each(["none", "namespace"] as const)("go around the beads of a large star, grouped by %s", (groupBy) => {
    const layout = layoutOf(large, { groupBy });

    expect(linesThroughBeads(large, straight(layout)).length).toBeGreaterThan(10);
    expect(linesThroughBeads(large, layout)).toEqual([]);
    // Only those that have a bead in their way.
    expect([...layout.lines.keys()].sort()).toEqual(linesThroughBeads(large, straight(layout)).sort());
  });

  it.each(["none", "namespace"] as const)(
    "are all straight where every one of them is clear, grouped by %s",
    (groupBy) => {
      const view = viewOf(ops.nodes, ops.links);
      const layout = layoutOf(view, { groupBy });

      expect(linesToLead(view, layout)).toEqual({ key: "lines", lines: [], beads: [] });
      expect(layout.lines.size).toBe(0);
      expect(linesThroughBeads(view, layout)).toEqual([]);
    },
  );

  it.each(["none", "namespace"] as const)(
    "go around a bead that the user drags onto them, grouped by %s",
    (groupBy) => {
      const [a, b, c] = ["a", "b", "c"].map((name) => node("shop", name));
      const other = node("ops", "other");
      const view = viewOf(
        [a, b, c, other],
        [
          [a, b],
          [b, c],
        ],
      );
      const layout = layoutOf(view, { groupBy });
      const [from, to] = [layout.positions.get(a.id), layout.positions.get(b.id)] as [Point, Point];
      const moved = new Map([[c.id, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }]]);
      const job = linesToLead(view, layout, moved);
      const lines = leadLines(job);

      expect(layout.lines.size).toBe(0);
      expect(job.lines.map(({ id }) => id)).toEqual([line(a.id, b.id).id]);
      expect([...lines.keys()]).toEqual([line(a.id, b.id).id]);
      expect(linesThroughBeads(view, { positions: new Map([...layout.positions, ...moved]), lines })).toEqual([]);
    },
  );

  it("are the same for objects that come in another order", () => {
    const { nodes, edges } = large;
    const reversed = { ...large, nodes: nodes.toReversed(), edges: edges.toReversed() };
    const layout = layoutOf(large, { groupBy: "none" });

    expect(layout.lines.size).toBeGreaterThan(0);
    expect(Object.fromEntries(layoutOf(reversed, { groupBy: "none" }).lines)).toEqual(Object.fromEntries(layout.lines));
  });

  it("are left to the cards on a map of cards", () => {
    expect(layoutView(large).lines.size).toBe(0);
  });
});
