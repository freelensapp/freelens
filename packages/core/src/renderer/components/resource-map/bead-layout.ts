/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

import type { Force, SimulationNodeDatum } from "d3-force";

import type { Block, Neighbours, Point } from "./layout";
import type { ViewNode } from "./select-view";

/** The size of a bead with its name under it. The bead itself is 32 pixels wide. */
export const beadSize = { width: 88, height: 52 } as const;

/** The space between beads that are not connected with each other. */
export const beadSpace = { x: 32, y: 32 } as const;

type BeadPoint = SimulationNodeDatum & { id: string };

/** The least distance between the middle of a bead, 32 pixels wide, and a line that does not end at it. */
export const beadClearance = 22;

/**
 * Pushes a bead aside from the lines of the others, and the line away from the bead, as a line that runs through a bead
 * reads as its connection.
 */
const forceClearLines = (links: readonly { source: string; target: string }[]): Force<BeadPoint, undefined> => {
  let points: BeadPoint[] = [];
  let lines: [BeadPoint, BeadPoint][] = [];
  let free: BeadPoint[] = [];
  // It runs for every line and bead a few hundred times.
  const force = () => {
    for (const [from, to] of lines) {
      const fromX = from.x as number;
      const fromY = from.y as number;
      const dx = (to.x as number) - fromX;
      const dy = (to.y as number) - fromY;
      const length = Math.sqrt(dx * dx + dy * dy) || 1;

      // A line between two pinned beads can only push the others.
      for (const point of from.fx === undefined || to.fx === undefined ? points : free) {
        if (point === from || point === to) continue;

        const px = (point.x as number) - fromX;
        const py = (point.y as number) - fromY;
        const along = (px * dx + py * dy) / length;

        if (along < 0 || along > length) continue;

        // Which side of the line the bead is on, and how far.
        const aside = (dx * py - dy * px) / length;
        const missing = beadClearance + 6 - Math.abs(aside);

        if (missing <= 0) continue;

        const push = (aside < 0 ? -1 : 1) * missing * 0.3;
        const [pushX, pushY] = [(-dy / length) * push, (dx / length) * push];
        const share = along / length;

        point.vx = (point.vx as number) + pushX;
        point.vy = (point.vy as number) + pushY;
        to.vx = (to.vx as number) - pushX * share;
        to.vy = (to.vy as number) - pushY * share;
        from.vx = (from.vx as number) - pushX * (1 - share);
        from.vy = (from.vy as number) - pushY * (1 - share);
      }
    }
  };

  force.initialize = (nodes: BeadPoint[]) => {
    const byId = new Map(nodes.map((node) => [node.id, node]));

    points = nodes;
    free = nodes.filter((node) => node.fx === undefined);
    lines = links.map(({ source, target }) => [byId.get(source) as BeadPoint, byId.get(target) as BeadPoint]);
  };

  return force;
};

const linksBetween = (nodes: readonly { id: string }[], neighbours: Neighbours) => {
  const ids = new Set(nodes.map((node) => node.id));

  return nodes.flatMap(({ id }) =>
    // Every link is listed at both of its ends.
    (neighbours.get(id) ?? [])
      .filter((other) => id < other && ids.has(other))
      .map((other) => ({ source: id, target: other })),
  );
};

/** All that the place of the beads of a block depends on. */
export const blockKeyOf = (nodes: readonly ViewNode[], neighbours: Neighbours) =>
  JSON.stringify([
    nodes.map(({ id }) => id),
    linksBetween(nodes, neighbours).map(({ source, target }) => [source, target]),
  ]);

/** The forces between beads: what is connected attracts each other, and everything else keeps its distance. */
const simulateBeads = (points: BeadPoint[], neighbours: Neighbours) => {
  const links = linksBetween(points, neighbours);
  const degrees = new Map<string, number>();

  for (const id of links.flatMap(({ source, target }) => [source, target])) {
    degrees.set(id, (degrees.get(id) ?? 0) + 1);
  }

  return forceSimulation(points)
    .force(
      "link",
      // The force puts the points in the place of the ids of the links it gets.
      forceLink<BeadPoint, { source: string; target: string }>(links.map((link) => ({ ...link })))
        .id((point) => point.id)
        // What connects many others needs more room around it.
        .distance(({ source, target }) => {
          const most = Math.max(...[source, target].map((end) => degrees.get((end as unknown as BeadPoint).id) ?? 0));

          return 70 * Math.max(1, (most / 6) ** 0.4);
        }),
    )
    .force("charge", forceManyBody().strength(-160).distanceMax(400))
    .force("collide", forceCollide(beadSize.width / 2 + 2))
    .force("clear", forceClearLines(links))
    .stop();
};

/**
 * Places the nodes that are connected with each other around each other. The forces run to their end here, so that
 * the map shows up in its final shape. They start from the order of the nodes and use no randomness, so the same
 * nodes always make the same shape.
 */
export const layoutBeads = (nodes: readonly ViewNode[], neighbours: Neighbours): Block => {
  const { width, height } = beadSize;
  const points = nodes.map((node): BeadPoint => ({ id: node.id }));

  simulateBeads(points, neighbours)
    .force("x", forceX().strength(0.05))
    .force("y", forceY().strength(0.08))
    .tick(points.length > 1 ? 400 : 0);

  const xs = points.map((point) => point.x ?? 0);
  const ys = points.map((point) => point.y ?? 0);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];

  return {
    positions: new Map(points.map((point, index) => [point.id, { x: xs[index] - left, y: ys[index] - top }])),
    width: Math.max(...xs) - left + width,
    height: Math.max(...ys) - top + height,
  };
};

/**
 * Keeps the pinned beads where they are, and finds room for the others next to what they are connected with. All of
 * them make one block, as the user can have put what is connected anywhere in it.
 */
export const layoutAroundPinned = (
  nodes: readonly ViewNode[],
  neighbours: Neighbours,
  pinned: ReadonlyMap<string, Point>,
): Block => {
  const { width, height } = beadSize;
  const ids = new Set(nodes.map((node) => node.id));
  const starts = new Map([...pinned].filter(([id]) => ids.has(id)));
  let left = nodes.filter(({ id }) => !starts.has(id));

  while (left.length > 0) {
    const next = left.find(({ id }) => neighbours.get(id)?.some((other) => starts.has(other))) ?? left[0];
    const around = (neighbours.get(next.id) ?? []).flatMap((other) => starts.get(other) ?? []);
    const angle = left.length * 2.4;

    starts.set(
      next.id,
      around.length > 0
        ? {
            x: around.reduce((sum, { x }) => sum + x, 0) / around.length + 60 * Math.cos(angle),
            y: around.reduce((sum, { y }) => sum + y, 0) / around.length + 60 * Math.sin(angle),
          }
        : { x: 0, y: Math.max(...[...starts.values()].map(({ y }) => y)) + height + beadSpace.y },
    );
    left = left.filter((node) => node !== next);
  }

  const startOf = ({ id }: BeadPoint) => starts.get(id) as Point;
  const points = nodes.map(({ id }): BeadPoint => {
    const { x, y } = starts.get(id) as Point;

    return pinned.has(id) ? { id, x, y, fx: x, fy: y } : { id, x, y };
  });
  const free = points.filter(({ id }) => !pinned.has(id));

  if (free.length > 0) {
    const ticks = 100;
    const simulation = simulateBeads(points, neighbours)
      // It comes to rest in the ticks below.
      .alphaDecay(1 - 0.001 ** (1 / ticks))
      .force("x", forceX<BeadPoint>((point) => startOf(point).x).strength(0.05))
      .force("y", forceY<BeadPoint>((point) => startOf(point).y).strength(0.05));

    for (let tick = 0; tick < ticks; tick++) {
      simulation.tick();

      // The block grows to the right and down only: the places of the pinned beads count from its corner.
      for (const point of free) {
        point.x = Math.max(0, point.x as number);
        point.y = Math.max(0, point.y as number);
      }
    }
  }

  const positions = new Map(points.map(({ id, x, y }) => [id, { x: x as number, y: y as number }]));

  return {
    positions,
    width: Math.max(...[...positions.values()].map(({ x }) => x)) + width,
    height: Math.max(...[...positions.values()].map(({ y }) => y)) + height,
  };
};
