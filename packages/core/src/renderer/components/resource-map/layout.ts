/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import { defaultLanes, placeLanes } from "./lanes";

import type { Force, SimulationNodeDatum } from "d3-force";

import type { ResourceMapGroupBy } from "./grouping";
import type { PlacedLanes, ResourceMapLane } from "./lanes";
import type { GraphView, ViewNode } from "./select-view";

/** `cards` places the nodes in columns, and `beads` puts what is connected around each other. */
export type ResourceMapStyle = "cards" | "beads";

export const nodeSizes = {
  cards: { width: 210, height: 48 },
  // The bead itself is 32 pixels wide, with its name under it.
  beads: { width: 88, height: 52 },
} as const satisfies Record<ResourceMapStyle, { width: number; height: number }>;

const nodeSize = nodeSizes.cards;
const gap = { column: 56, row: 12, block: 32, group: 28 };
const laneWidth = nodeSize.width + gap.column;
const groupPadding = 16;
const groupHeader = 32;
const laneHeader = 20;
/** The width of the gap between two columns of cards. */
export const cardGap = gap.column;
/** The height of what is above the cards of a frame. */
export const cardHeader = groupPadding + groupHeader + laneHeader;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface LaneHeading {
  readonly title: string;
  /** The place of the lane in the box of its group. */
  readonly x: number;
}

export interface GroupBox extends Box {
  readonly title: string;
  readonly lanes: readonly LaneHeading[];
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, Point>;
  readonly groups: readonly GroupBox[];
  /** What each node can move in: the inside of its frame, or as much without a frame. The same box for all in it. */
  readonly areas: ReadonlyMap<string, Box>;
  /** There are no frames, so nothing ends the only area. */
  readonly isOpen: boolean;
  /** The blocks of the beads by what they are made of, for the next layout to take over. */
  readonly blocks: ReadonlyMap<string, Block>;
}

export interface Block {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, Point>;
}

/** Places the nodes that are connected with each other in the lanes of their kinds, each next to its neighbours. */
const layoutLanes = (
  nodes: readonly ViewNode[],
  neighbours: ReadonlyMap<string, readonly string[]>,
  lanes: PlacedLanes,
): Block => {
  const byLane = Map.groupBy(nodes, lanes.laneOf);
  const columns = lanes.titles.map((_, lane) =>
    (byLane.get(lane) ?? [])
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label))
      .map((node) => node.id),
  );
  const longest = columns.reduce((best, column, index) => (column.length > columns[best].length ? index : best), 0);
  const rows = new Map<string, number>();

  columns[longest].forEach((id, index) => rows.set(id, index));

  // From the longest column outwards: a node goes as near to the middle of its placed neighbours as there is room.
  const waiting = [...columns.keys()]
    .filter((index) => index !== longest)
    .sort((a, b) => Math.abs(a - longest) - Math.abs(b - longest));
  /** The part of a column that has a neighbour to go next to. */
  const readinessOf = (index: number) =>
    columns[index].filter((id) => neighbours.get(id)?.some((other) => rows.has(other))).length /
    Math.max(1, columns[index].length);

  while (waiting.length > 0) {
    // The nearest column may only be connected through one that is further away, as pods are with the ConfigMaps of
    // their Deployment.
    const readiness = waiting.map(readinessOf);
    const [index] = waiting.splice(readiness.indexOf(Math.max(...readiness)), 1);
    const wanted = new Map(
      columns[index].map((id) => {
        let [sum, weights] = [0, 0];

        for (const other of neighbours.get(id) ?? []) {
          const row = rows.get(other);

          if (row === undefined) continue;

          // What many nodes use, such as a shared Secret, would otherwise draw all of them away from their own objects.
          const weight = 1 / (neighbours.get(other)?.length || 1) ** 2;

          sum += row * weight;
          weights += weight;
        }

        return [id, weights > 0 ? sum / weights : 0];
      }),
    );
    let next = 0;

    for (const id of columns[index].sort((a, b) => (wanted.get(a) as number) - (wanted.get(b) as number))) {
      const row = Math.max(next, wanted.get(id) as number);

      rows.set(id, row);
      next = row + 1;
    }
  }

  const positions = new Map<string, { x: number; y: number }>();

  columns.forEach((column, index) => {
    for (const id of column) {
      positions.set(id, {
        x: index * laneWidth,
        y: (rows.get(id) as number) * (nodeSize.height + gap.row),
      });
    }
  });

  return {
    positions,
    width: columns.length * laneWidth - gap.column,
    height: (Math.max(...rows.values()) + 1) * (nodeSize.height + gap.row) - gap.row,
  };
};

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

const linksBetween = (nodes: readonly { id: string }[], neighbours: ReadonlyMap<string, readonly string[]>) => {
  const ids = new Set(nodes.map((node) => node.id));

  return nodes.flatMap(({ id }) =>
    // Every link is listed at both of its ends.
    (neighbours.get(id) ?? [])
      .filter((other) => id < other && ids.has(other))
      .map((other) => ({ source: id, target: other })),
  );
};

/** All that the place of the beads of a block depends on. */
const blockKeyOf = (nodes: readonly ViewNode[], neighbours: ReadonlyMap<string, readonly string[]>) =>
  JSON.stringify([
    nodes.map(({ id }) => id),
    linksBetween(nodes, neighbours).map(({ source, target }) => [source, target]),
  ]);

/** The forces between beads: what is connected attracts each other, and everything else keeps its distance. */
const simulateBeads = (points: BeadPoint[], neighbours: ReadonlyMap<string, readonly string[]>) => {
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
    .force("collide", forceCollide(nodeSizes.beads.width / 2 + 2))
    .force("clear", forceClearLines(links))
    .stop();
};

/**
 * Places the nodes that are connected with each other around each other. The forces run to their end here, so that
 * the map shows up in its final shape. They start from the order of the nodes and use no randomness, so the same
 * nodes always make the same shape.
 */
const layoutBeads = (nodes: readonly ViewNode[], neighbours: ReadonlyMap<string, readonly string[]>): Block => {
  const { width, height } = nodeSizes.beads;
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
const layoutAroundPinned = (
  nodes: readonly ViewNode[],
  neighbours: ReadonlyMap<string, readonly string[]>,
  pinned: ReadonlyMap<string, Point>,
): Block => {
  const { width, height } = nodeSizes.beads;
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
        : { x: 0, y: Math.max(...[...starts.values()].map(({ y }) => y)) + height + gap.block },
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

/**
 * Puts blocks in rows, from left to right, so that all of them take about the aspect ratio, and no more than the
 * width unless a single block is wider.
 */
const pack = (
  blocks: readonly { width: number; height: number }[],
  space: number,
  aspect: number,
  maxWidth = Number.POSITIVE_INFINITY,
) => {
  const area = blocks.reduce((sum, block) => sum + (block.width + space) * (block.height + space), 0);
  const limit = Math.max(Math.min(Math.sqrt(area * aspect), maxWidth), ...blocks.map((block) => block.width));
  const offsets: { x: number; y: number }[] = [];
  let [x, y, rowHeight, width] = [0, 0, 0, 0];

  for (const block of blocks) {
    if (x > 0 && x + block.width > limit) {
      x = 0;
      y += rowHeight + space;
      rowHeight = 0;
    }

    offsets.push({ x, y });
    x += block.width + space;
    width = Math.max(width, x - space);
    rowHeight = Math.max(rowHeight, block.height);
  }

  return { offsets, width, height: y + rowHeight };
};

export interface LayoutOptions {
  readonly style?: ResourceMapStyle;
  /** The columns of the cards. The beads have none. */
  readonly lanes?: readonly ResourceMapLane[];
  /** What a frame holds together. A frame for each namespace by default. */
  readonly groupBy?: ResourceMapGroupBy;
  /** The width divided by the height that the map tends to. */
  readonly aspect?: number;
  /** The width the frames and what is in them are wrapped at, so that the map scrolls down rather than sideways. */
  readonly maxWidth?: number;
  /** Where beads stay, in their areas. The rest of the same area stands around them. */
  readonly pinned?: ReadonlyMap<string, Point>;
  /**
   * The layout before a change. Beads whose block stayed the same take their places from it instead of computing them
   * again, which takes a few hundred milliseconds for a large map. It has no influence on the shape of a block.
   */
  readonly previous?: Layout;
}

/**
 * The namespace that each object without one stands with: the only one it serves, such as that of the claim of a volume.
 * It can serve it over others without a namespace, as a cluster role does over its binding. What several namespaces
 * share stands with none, and says nothing about its neighbours.
 */
const servedNamespaces = (
  nodes: readonly ViewNode[],
  neighbours: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, string> => {
  const served = new Map(nodes.flatMap(({ id, namespace }) => (namespace === undefined ? [] : [[id, namespace]])));
  let left = nodes.filter(({ id }) => !served.has(id));

  for (let before = -1; before !== left.length; ) {
    before = left.length;

    const found = left.flatMap(({ id }): [string, string][] => {
      const namespaces = new Set(neighbours.get(id)?.flatMap((other) => served.get(other) || []));

      return namespaces.size === 0 ? [] : [[id, namespaces.size === 1 ? [...namespaces][0] : ""]];
    });

    // Only after all of them were read, so that the order of the nodes does not matter.
    for (const [id, namespace] of found) served.set(id, namespace);
    left = left.filter(({ id }) => !served.has(id));
  }

  return served;
};

interface Section {
  /** Empty for the nodes that belong to no group, which get no frame. */
  readonly title: string;
  readonly blocks: readonly Block[];
  readonly packed: ReturnType<typeof pack>;
  readonly headings: readonly string[];
}

/**
 * Places the nodes of a view: objects that are connected make a block, the blocks of a namespace, or of what `groupBy` says, a group, and the
 * groups the map. Blocks and groups are in the order of their names, so that a change moves as little as it can.
 * The cards of a group stand in the lanes of their kinds, so its blocks are below each other.
 */
export const layoutView = (
  view: GraphView,
  {
    style = "cards",
    lanes = defaultLanes,
    groupBy = "namespace",
    aspect = 2.4,
    maxWidth,
    pinned = new Map(),
    previous,
  }: LayoutOptions = {},
): Layout => {
  const placedLanes = placeLanes(view, lanes);
  const neighbours = new Map<string, string[]>(view.nodes.map((node) => [node.id, []]));

  for (const { source, target } of view.edges) {
    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  // The order of the edges changes with that of the objects, and the shape of a block would change with it.
  for (const others of neighbours.values()) others.sort();

  const blocksByKey = new Map<string, Block>();
  const placeBlock = (block: readonly ViewNode[]) => {
    const key = blockKeyOf(block, neighbours);
    const placed = previous?.blocks.get(key) ?? layoutBeads(block, neighbours);

    blocksByKey.set(key, placed);

    return placed;
  };
  /** With the places that beads got next to the pinned ones earlier, so that they do not move with every change. */
  const pinnedWith = (members: readonly ViewNode[]): ReadonlyMap<string, Point> => {
    const places = new Map(members.flatMap(({ id }) => (pinned.has(id) ? [[id, pinned.get(id) as Point]] : [])));

    if (!previous) return places;

    const area = [...places.keys()].map((id) => previous.areas.get(id)).find(Boolean);

    if (!area) return places;

    for (const { id } of members) {
      const place = previous.positions.get(id);

      if (place && !places.has(id) && previous.areas.get(id) === area) {
        places.set(id, { x: place.x - area.x, y: place.y - area.y });
      }
    }

    return places;
  };

  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const served = servedNamespaces(view.nodes, neighbours);
  const groupOf = (node: ViewNode | undefined): string => {
    if (!node || groupBy === "none") return "";
    if (groupBy.startsWith("label:")) return node.labels?.[groupBy.slice("label:".length)] ?? "";
    if (groupBy === "kind" && style === "beads") return placedLanes.titles[placedLanes.laneOf(node)];

    return served.get(node.id) ?? "";
  };
  // The frames of the kinds stand next to each other, as the lanes of the cards do.
  const isInColumns = groupBy === "kind" && style === "beads";
  const orderOf = (title: string) => (groupBy === "kind" ? placedLanes.titles.indexOf(title) : 0);
  const byName = (a: ViewNode, b: ViewNode) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  const { objects = [], collapsed = [] } = Object.groupBy(view.nodes, (node) =>
    node.type === "namespace" ? "collapsed" : "objects",
  );

  const sections = [...Map.groupBy(objects, groupOf)]
    // What is in no frame comes last.
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || Number(!a) - Number(!b) || a.localeCompare(b))
    .map(([title, members]): Section => {
      const left = new Set(members.map((node) => node.id));
      const connected: ViewNode[][] = [];
      const single: ViewNode[] = [];

      for (const node of members.sort(byName)) {
        if (!left.delete(node.id)) continue;

        const block = [node];

        for (const current of block) {
          for (const other of neighbours.get(current.id) ?? []) {
            if (left.delete(other)) block.push(byId.get(other) as ViewNode);
          }
        }

        if (block.length > 1) connected.push(block);
        else single.push(node);
      }

      if (style === "beads") {
        const blocks = members.some(({ id }) => pinned.has(id))
          ? [layoutAroundPinned(members, neighbours, pinnedWith(members))]
          : [...connected, ...single.map((node) => [node])].map(placeBlock);

        return {
          title,
          blocks,
          packed: pack(blocks, gap.block, isInColumns ? 0.5 : aspect, maxWidth && maxWidth - 2 * groupPadding),
          headings: [],
        };
      }

      const blocks = [...connected, single]
        .filter((block) => block.length > 0)
        .map((block) => layoutLanes(block, neighbours, placedLanes));

      return { title, blocks, packed: pack(blocks, gap.row, 0), headings: placedLanes.titles };
    });

  if (collapsed.length > 0) {
    const size = nodeSizes[style];
    const blocks = collapsed.some(({ id }) => pinned.has(id))
      ? [layoutAroundPinned(collapsed.sort(byName), neighbours, pinnedWith(collapsed))]
      : collapsed.sort(byName).map((node): Block => ({ ...size, positions: new Map([[node.id, { x: 0, y: 0 }]]) }));

    sections.push({
      title: "",
      blocks,
      packed: pack(blocks, gap.block, aspect, maxWidth && maxWidth - 2 * groupPadding),
      headings: [],
    });
  }

  const headerOf = ({ title, headings }: Section) => (title ? groupHeader + (headings.length > 0 ? laneHeader : 0) : 0);
  const boxes = sections.map((section) => ({
    width: section.packed.width + 2 * groupPadding,
    height: section.packed.height + 2 * groupPadding + headerOf(section),
  }));
  // Lines between groups read from left to right only when the lanes of the groups are below each other.
  const isLinked = view.edges.some(({ source, target }) => groupOf(byId.get(source)) !== groupOf(byId.get(target)));
  const groupAspect = isInColumns ? Number.POSITIVE_INFINITY : style === "cards" && isLinked ? 0 : aspect;
  const { offsets, width, height } = pack(boxes, gap.group, groupAspect, isInColumns ? undefined : maxWidth);
  const positions = new Map<string, { x: number; y: number }>();
  const groups: GroupBox[] = [];
  const areas = new Map<string, Box>();

  sections.forEach((section, index) => {
    const { title, blocks, packed, headings } = section;
    const offset = offsets[index];
    const area = {
      x: offset.x + groupPadding,
      y: offset.y + groupPadding + headerOf(section),
      width: packed.width,
      height: packed.height,
    };

    if (title) {
      groups.push({
        title,
        ...offset,
        ...boxes[index],
        lanes: headings.map((heading, lane) => ({ title: heading, x: groupPadding + lane * laneWidth })),
      });
    }

    blocks.forEach((block, blockIndex) => {
      for (const [id, { x, y }] of block.positions) {
        areas.set(id, area);
        positions.set(id, {
          x: area.x + packed.offsets[blockIndex].x + x,
          y: area.y + packed.offsets[blockIndex].y + y,
        });
      }
    });
  });

  return {
    positions,
    groups,
    areas,
    isOpen: sections.length === 1 && groups.length === 0,
    blocks: blocksByKey,
    width,
    height,
  };
};
