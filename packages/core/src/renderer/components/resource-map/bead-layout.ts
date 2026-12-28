/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

import type { Force, SimulationNodeDatum } from "d3-force";

import type { Block, Neighbours } from "./layout";
import type { ViewNode } from "./select-view";

/** The size of a bead with its name under it. The bead itself is 32 pixels wide. */
export const beadSize = { width: 88, height: 52 } as const;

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
