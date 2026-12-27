/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";
import { defaultLanes, placeLanes } from "./lanes";

import type { SimulationNodeDatum } from "d3-force";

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

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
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
  readonly positions: ReadonlyMap<string, { readonly x: number; readonly y: number }>;
  readonly groups: readonly GroupBox[];
}

interface Block {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, { x: number; y: number }>;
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
  const order = [...columns.keys()]
    .filter((index) => index !== longest)
    .sort((a, b) => Math.abs(a - longest) - Math.abs(b - longest));

  for (const index of order) {
    const wanted = new Map(
      columns[index].map((id) => {
        const placed = (neighbours.get(id) ?? []).map((other) => rows.get(other)).filter((row) => row !== undefined);

        return [id, placed.length ? placed.reduce((sum, row) => sum + row, 0) / placed.length : 0];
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

/**
 * Places the nodes that are connected with each other around each other. The forces run to their end here, so that
 * the map shows up in its final shape. They start from the order of the nodes and use no randomness, so the same
 * nodes always make the same shape.
 */
const layoutBeads = (nodes: readonly ViewNode[], neighbours: ReadonlyMap<string, readonly string[]>): Block => {
  const { width, height } = nodeSizes.beads;
  const points = nodes.map((node): SimulationNodeDatum & { id: string } => ({ id: node.id }));
  const links = nodes.flatMap(({ id }) =>
    // Every link is listed at both of its ends.
    (neighbours.get(id) ?? []).filter((other) => id < other).map((other) => ({ source: id, target: other })),
  );
  const ids = new Set(nodes.map((node) => node.id));

  forceSimulation(points)
    .force(
      "link",
      forceLink<(typeof points)[number], { source: string; target: string }>(
        links.filter((link) => ids.has(link.source) && ids.has(link.target)),
      )
        .id((point) => point.id)
        .distance(70),
    )
    .force("charge", forceManyBody().strength(-160).distanceMax(400))
    .force("collide", forceCollide(width / 2 + 2))
    .force("x", forceX().strength(0.05))
    .force("y", forceY().strength(0.08))
    .stop()
    .tick(points.length > 1 ? 200 : 0);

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
}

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
  { style = "cards", lanes = defaultLanes, groupBy = "namespace", aspect = 2.4, maxWidth }: LayoutOptions = {},
): Layout => {
  const placedLanes = placeLanes(view, lanes);
  const neighbours = new Map<string, string[]>(view.nodes.map((node) => [node.id, []]));

  for (const { source, target } of view.edges) {
    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const groupOf = (node: ViewNode | undefined): string => {
    if (!node) return "";
    if (groupBy.startsWith("label:")) return node.labels?.[groupBy.slice("label:".length)] ?? "";
    if (groupBy === "kind" && style === "beads") return placedLanes.titles[placedLanes.laneOf(node)];

    if (node.namespace !== undefined) return node.namespace;

    // An object without a namespace that serves a single one, such as a bound volume, stands with what it serves.
    const served = new Set(neighbours.get(node.id)?.flatMap((id) => byId.get(id)?.namespace ?? []));

    return served.size === 1 ? [...served][0] : "";
  };
  // The frames of the kinds stand next to each other, as the lanes of the cards do.
  const isInColumns = groupBy === "kind" && style === "beads";
  const orderOf = (title: string) => (groupBy === "kind" ? placedLanes.titles.indexOf(title) : 0);
  const byName = (a: ViewNode, b: ViewNode) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id);
  const { objects = [], collapsed = [] } = Object.groupBy(view.nodes, (node) =>
    node.type === "namespace" ? "collapsed" : "objects",
  );

  const sections = [...Map.groupBy(objects, groupOf)]
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || a.localeCompare(b))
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
        const blocks = [...connected, ...single.map((node) => [node])].map((block) => layoutBeads(block, neighbours));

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
    const blocks = collapsed
      .sort(byName)
      .map((node): Block => ({ ...size, positions: new Map([[node.id, { x: 0, y: 0 }]]) }));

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

  sections.forEach((section, index) => {
    const { title, blocks, packed, headings } = section;
    const offset = offsets[index];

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
        positions.set(id, {
          x: offset.x + groupPadding + packed.offsets[blockIndex].x + x,
          y: offset.y + groupPadding + headerOf(section) + packed.offsets[blockIndex].y + y,
        });
      }
    });
  });

  return { positions, groups, width, height };
};
