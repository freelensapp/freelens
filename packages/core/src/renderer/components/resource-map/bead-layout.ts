/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

import type { Force, SimulationNodeDatum } from "d3-force";

import type { Block, FirstShape, Neighbours, Point } from "./layout";
import type { ViewNode } from "./select-view";

/** The size of a bead with its name under it. The bead itself is 32 pixels wide. */
export const beadSize = { width: 88, height: 52 } as const;

/** The space between beads that are not connected with each other. */
export const beadSpace = { x: 32, y: 32 } as const;

type BeadPoint = SimulationNodeDatum & { id: string };

/** The least distance between the middle of a bead, 32 pixels wide, and a line that does not end at it. */
export const beadClearance = 22;

/** The two ends of a line. */
export type Link = readonly [source: string, target: string];

/**
 * Pushes a bead aside from the lines of the others, and the line away from the bead, as a line that runs through a bead
 * reads as its connection.
 */
const forceClearLines = (links: readonly Link[]): Force<BeadPoint, undefined> => {
  const reach = beadClearance + 6;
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
      const far = (reach + 0.001) * length;

      // A line between two pinned beads can only push the others.
      for (const point of from.fx === undefined || to.fx === undefined ? points : free) {
        if (point === from || point === to) continue;

        const px = (point.x as number) - fromX;
        const py = (point.y as number) - fromY;
        const cross = dx * py - dy * px;

        // Most beads are far from the line. The check below is the exact one.
        if (cross > far || cross < -far) continue;

        const along = (px * dx + py * dy) / length;

        if (along < 0 || along > length) continue;

        // Which side of the line the bead is on, and how far.
        const aside = cross / length;
        const missing = reach - Math.abs(aside);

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
    lines = links.map(([source, target]) => [byId.get(source) as BeadPoint, byId.get(target) as BeadPoint]);
  };

  return force;
};

const linksBetween = (ids: readonly string[], neighbours: Neighbours): Link[] => {
  const members = new Set(ids);

  return ids.flatMap((id) =>
    // Every link is listed at both of its ends.
    (neighbours.get(id) ?? []).filter((other) => id < other && members.has(other)).map((other): Link => [id, other]),
  );
};

/** The places on the map before a change, all of them in the same frame, from the corner of what is in it. */
export interface PlacesBefore {
  /**
   * The beads of a group by the blocks that they were in. Those of the first one stay where they are, and those of each
   * other one move next to them, together.
   */
  readonly parts: readonly ReadonlyMap<string, Point>[];
  /** The beads of the other groups. */
  readonly around: readonly Point[];
  /** How the group was at first. Without it, it is a new one, as when it was a small part of another. */
  readonly first?: FirstShape;
}

/** Beads that belong together and have no places yet, as plain data that a worker can take. */
export interface BeadGroup {
  /** All that the shape of the group depends on. With pinned beads, which ones they are, but not where they are. */
  readonly key: string;
  readonly ids: readonly string[];
  readonly links: readonly Link[];
  /** Where beads stay. The others stand around them. */
  readonly pinned?: ReadonlyMap<string, Point>;
  /** Where its beads were on the map before a change. They stay there, and the new ones stand next to them. */
  readonly before?: PlacesBefore;
}

export const beadGroupOf = (
  nodes: readonly ViewNode[],
  neighbours: Neighbours,
  pinned?: ReadonlyMap<string, Point>,
): BeadGroup => {
  const ids = nodes.map(({ id }) => id);
  const links = linksBetween(ids, neighbours);

  return { key: JSON.stringify([ids, links, ...(pinned ? [[...pinned.keys()].sort()] : [])]), ids, links, pinned };
};

/** A group with the places of before. Its key has them too, as the same group gets another shape from others. */
export const withPlacesBefore = (group: BeadGroup, before: PlacesBefore): BeadGroup => ({
  ...group,
  key: JSON.stringify([group.key, before.parts.map((part) => [...part]), before.around, before.first]),
  before,
});

/** The forces between beads: what is connected attracts each other, and everything else keeps its distance. */
const simulateBeads = (points: BeadPoint[], links: readonly Link[]) => {
  const degrees = new Map<string, number>();

  for (const id of links.flat()) {
    degrees.set(id, (degrees.get(id) ?? 0) + 1);
  }

  return forceSimulation(points)
    .force(
      "link",
      forceLink<BeadPoint, { source: string; target: string }>(links.map(([source, target]) => ({ source, target })))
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

/** How many steps the forces take to come to rest. */
const freeTicks = 400;
const pinnedTicks = 100;

/**
 * Places the nodes that are connected with each other around each other. The forces run to their end here, so that
 * the map shows up in its final shape. They start from the order of the nodes and use no randomness, so the same
 * nodes always make the same shape.
 */
const layoutFreely = ({ ids, links }: BeadGroup): Block => {
  const { width, height } = beadSize;
  const points = ids.map((id): BeadPoint => ({ id }));

  simulateBeads(points, links)
    .force("x", forceX().strength(0.05))
    .force("y", forceY().strength(0.08))
    .tick(points.length > 1 ? freeTicks : 0);

  const xs = points.map((point) => point.x ?? 0);
  const ys = points.map((point) => point.y ?? 0);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];

  const positions = new Map(points.map((point, index) => [point.id, { x: xs[index] - left, y: ys[index] - top }]));
  const crossed = crossedShareOf(positions, links);

  return {
    positions,
    crossed,
    first: { size: ids.length, crossed },
    width: Math.max(...xs) - left + width,
    height: Math.max(...ys) - top + height,
  };
};

const neighboursOf = (ids: readonly string[], links: readonly Link[]): Neighbours => {
  const neighbours = new Map<string, string[]>(ids.map((id) => [id, []]));

  for (const [source, target] of links) {
    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  for (const others of neighbours.values()) others.sort();

  return neighbours;
};

/**
 * Keeps the pinned beads where they are, and finds room for the others next to what they are connected with. All of
 * them make one block, as the user can have put what is connected anywhere in it.
 */
const layoutAroundPinned = ({ ids, links }: BeadGroup, pinned: ReadonlyMap<string, Point>): Block => {
  const { width, height } = beadSize;
  const neighbours = neighboursOf(ids, links);
  const starts = new Map(pinned);
  let left = ids.filter((id) => !starts.has(id));

  while (left.length > 0) {
    const next = left.find((id) => neighbours.get(id)?.some((other) => starts.has(other))) ?? left[0];
    const around = (neighbours.get(next) ?? []).flatMap((other) => starts.get(other) ?? []);
    const angle = left.length * 2.4;

    starts.set(
      next,
      around.length > 0
        ? {
            x: around.reduce((sum, { x }) => sum + x, 0) / around.length + 60 * Math.cos(angle),
            y: around.reduce((sum, { y }) => sum + y, 0) / around.length + 60 * Math.sin(angle),
          }
        : { x: 0, y: Math.max(...[...starts.values()].map(({ y }) => y)) + height + beadSpace.y },
    );
    left = left.filter((id) => id !== next);
  }

  const startOf = ({ id }: BeadPoint) => starts.get(id) as Point;
  const points = ids.map((id): BeadPoint => {
    const { x, y } = starts.get(id) as Point;

    return pinned.has(id) ? { id, x, y, fx: x, fy: y } : { id, x, y };
  });
  const free = points.filter(({ id }) => !pinned.has(id));

  if (free.length > 0) {
    const simulation = simulateBeads(points, links)
      // It comes to rest in the ticks below.
      .alphaDecay(1 - 0.001 ** (1 / pinnedTicks))
      .force("x", forceX<BeadPoint>((point) => startOf(point).x).strength(0.05))
      .force("y", forceY<BeadPoint>((point) => startOf(point).y).strength(0.05));

    for (let tick = 0; tick < pinnedTicks; tick++) {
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

/** The room that a bead with its name takes among others, from the middle to the middle. */
const beadRoom = { width: beadSize.width + 2, height: beadSize.height + 4 };
/** How far apart the places are that a bead is tried at, and into how many directions. */
const tryEvery = 20;
const directions = 24;
/** How much longer a line may get to not have a bead in its way, in pixels for each of them. */
const crossingCost = 80;
/**
 * How much further than the nearest free place a bead may go for that. With many lines to it, one that comes to a place
 * between many beads would otherwise look for a better one all over the map, for seconds.
 */
const mostDetour = 320;

/** Whether a line between two beads runs through a third one, all of them by their corners. */
const isInWay = (from: Point, to: Point, { x, y }: Point) => {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.sqrt(dx * dx + dy * dy) || 1;

  // Most beads are far from the line.
  if (Math.abs(dx * (y - from.y) - dy * (x - from.x)) >= beadClearance * length) return false;

  const along = (x - from.x) * dx + (y - from.y) * dy;

  return along > 0 && along < length * length;
};

/** The share of the lines that run through a bead. */
const crossedShareOf = (positions: ReadonlyMap<string, Point>, links: readonly Link[]) => {
  const points = [...positions.values()];
  const crossed = links.filter(([source, target]) => {
    const [from, to] = [positions.get(source) as Point, positions.get(target) as Point];

    return points.some((point) => point !== from && point !== to && isInWay(from, to, point));
  });

  return crossed.length / Math.max(1, links.length);
};

/**
 * Where to put beads that keep their places to each other: as near to what they are connected with as they are on no
 * other bead, and a little further when there are fewer beads and lines in each other's way.
 */
const findRoom = (
  part: ReadonlyMap<string, Point>,
  {
    placed,
    around,
    neighbours,
  }: { placed: ReadonlyMap<string, Point>; around: readonly Point[]; neighbours: Neighbours },
): Point => {
  const points = [...part.values()];
  const others = [...placed.values(), ...around];
  const ends = [...part].flatMap(([id, point]) =>
    (neighbours.get(id) ?? []).flatMap((other) => {
      const to = placed.get(other);

      return to ? [{ point, to }] : [];
    }),
  );
  const lines = [...placed].flatMap(([id, from]) =>
    (neighbours.get(id) ?? []).flatMap((other) => {
      const to = id < other ? placed.get(other) : undefined;

      return to ? [{ from, to }] : [];
    }),
  );
  const middle = {
    x: ends.reduce((sum, { point, to }) => sum + to.x - point.x, 0) / Math.max(1, ends.length),
    y: ends.reduce((sum, { point, to }) => sum + to.y - point.y, 0) / Math.max(1, ends.length),
  };
  let best = middle;
  let least = Number.POSITIVE_INFINITY;
  let furthest = Number.POSITIVE_INFINITY;

  for (let distance = 0; distance < Math.min(least, furthest); distance += tryEvery) {
    for (let direction = 0; direction < (distance > 0 ? directions : 1); direction++) {
      const angle = (direction * 2 * Math.PI) / directions;
      const at = { x: middle.x + distance * Math.cos(angle), y: middle.y + distance * Math.sin(angle) };
      const moved = points.map(({ x, y }) => ({ x: x + at.x, y: y + at.y }));
      const hasRoom = moved.every(
        ({ x, y }) =>
          // The places count from the corner of the frame, and all that is in it would move with the corner.
          x >= 0 &&
          y >= 0 &&
          others.every((other) => Math.abs(x - other.x) >= beadRoom.width || Math.abs(y - other.y) >= beadRoom.height),
      );

      if (!hasRoom) continue;

      furthest = Math.min(furthest, distance + mostDetour);

      let cost = distance;

      for (const { point, to } of ends) {
        const from = { x: point.x + at.x, y: point.y + at.y };

        for (const other of others) if (other !== to && isInWay(from, to, other)) cost += crossingCost;
      }

      for (const { from, to } of lines) {
        for (const point of moved) if (isInWay(from, to, point)) cost += crossingCost;
      }

      if (cost < least) [best, least] = [at, cost];
    }
  }

  return best;
};

/**
 * Leaves the beads that were on the map where they were, and finds room for the others next to what they are connected
 * with, one after the other. No forces run here: they would move all the beads a little with every change.
 */
const layoutFromBefore = (
  { ids, links }: BeadGroup,
  { parts: [staying, ...moving], around, first }: PlacesBefore,
): Block => {
  const neighbours = neighboursOf(ids, links);
  const placed = new Map(staying);
  const known = new Set(moving.flatMap((part) => [...part.keys()]));
  const alone = ids.filter((id) => !placed.has(id) && !known.has(id));
  let left: ReadonlyMap<string, Point>[] = [...moving, ...alone.map((id) => new Map([[id, { x: 0, y: 0 }]]))];

  while (left.length > 0) {
    const isConnected = (part: ReadonlyMap<string, Point>) =>
      part.keys().some((id) => neighbours.get(id)?.some((other) => placed.has(other)));
    const next = left.find(isConnected) ?? left[0];
    const at = findRoom(next, { placed, around, neighbours });

    for (const [id, { x, y }] of next) placed.set(id, { x: x + at.x, y: y + at.y });
    left = left.filter((part) => part !== next);
  }

  const xs = ids.map((id) => (placed.get(id) as Point).x);
  const ys = ids.map((id) => (placed.get(id) as Point).y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const crossed = crossedShareOf(placed, links);

  return {
    at: { x, y },
    crossed,
    first: first ?? { size: ids.length, crossed },
    positions: new Map(ids.map((id, index) => [id, { x: xs[index] - x, y: ys[index] - y }])),
    width: Math.max(...xs) - x + beadSize.width,
    height: Math.max(...ys) - y + beadSize.height,
  };
};

/** Places the beads of a group. The same group always gets the same shape, wherever this runs. */
export const placeBeadGroup = (group: BeadGroup): Block => {
  if (group.pinned) return layoutAroundPinned(group, group.pinned);

  return group.before ? layoutFromBefore(group, group.before) : layoutFreely(group);
};

export const placeBeadGroups = (groups: ReadonlyMap<string, BeadGroup>): Map<string, Block> =>
  new Map([...groups].map(([key, group]) => [key, placeBeadGroup(group)]));

/** About how long the beads that are placed at once can take, in milliseconds. Below 50, nobody sees the window stop. */
const quickTime = 30;

/**
 * About how long a group takes, in milliseconds. It is counted rather than measured, so that it is always the same. After
 * a change it takes much less, and still counts as much: the worker then leads the lines too, which would stop the window
 * for longer.
 */
const timeOf = ({ ids: { length }, pinned }: BeadGroup) =>
  pinned?.size === length ? 0 : (length * Math.log2(length) * (pinned ? pinnedTicks : freeTicks)) / 2000;

/** Whether the groups can be placed at once: up to about 30 beads that are all connected, or more in smaller groups. */
export const isQuickToPlace = (groups: ReadonlyMap<string, BeadGroup>) =>
  groups.values().reduce((sum, group) => sum + timeOf(group), 0) <= quickTime;
