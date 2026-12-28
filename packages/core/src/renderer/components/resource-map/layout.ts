/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { defaultLanes, placeLanes } from "./lanes";

import type { ResourceMapGroupBy } from "./grouping";
import type { PlacedLanes, ResourceMapLane } from "./lanes";
import type { GraphView, ViewNode } from "./select-view";

/** The size of a card. */
export const cardSize = { width: 210, height: 48 } as const;

/** The width of the gap between two columns of cards. */
export const cardGap = 56;
const rowGap = 12;
const laneWidth = cardSize.width + cardGap;
const groupPadding = 16;
const groupHeader = 32;
const laneHeader = 20;
/** The height of what is above the cards of a frame. */
export const cardHeader = groupPadding + groupHeader + laneHeader;
/**
 * The space between frames, and between the collapsed namespaces. All the cards of a map stand in columns with the same
 * gap between them, in whatever frames they are, so that the lines have their ways between the columns.
 */
const groupSpace = { x: cardGap - 2 * groupPadding, y: 28 };
const collapsedSpace = { x: cardGap, y: 32 };
/** The title of the frame of what belongs to no single namespace. No namespace can have a capital in its name. */
const clusterTitle = "Cluster";
/** The width divided by the height that the map tends to. */
const aspect = 2.4;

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
}

interface Block {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, Point>;
}

type Neighbours = ReadonlyMap<string, readonly string[]>;

/** Places the nodes that are connected with each other in the lanes of their kinds, each next to its neighbours. */
const layoutLanes = (nodes: readonly ViewNode[], neighbours: Neighbours, lanes: PlacedLanes): Block => {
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

  const positions = new Map<string, Point>();

  columns.forEach((column, index) => {
    for (const id of column) {
      positions.set(id, {
        x: index * laneWidth,
        y: (rows.get(id) as number) * (cardSize.height + rowGap),
      });
    }
  });

  return {
    positions,
    width: columns.length * laneWidth - cardGap,
    height: (Math.max(...rows.values()) + 1) * (cardSize.height + rowGap) - rowGap,
  };
};

/**
 * Puts blocks in rows, from left to right, so that all of them take about the aspect ratio, and no more than the
 * width unless a single block is wider. An aspect of 0 puts them below each other.
 */
const pack = (
  blocks: readonly { width: number; height: number }[],
  space: Point,
  aspect: number,
  maxWidth = Number.POSITIVE_INFINITY,
) => {
  const area = blocks.reduce((sum, block) => sum + (block.width + space.x) * (block.height + space.y), 0);
  const limit = Math.max(Math.min(Math.sqrt(area * aspect), maxWidth), ...blocks.map((block) => block.width));
  const offsets: Point[] = [];
  let [x, y, rowHeight, width] = [0, 0, 0, 0];

  for (const block of blocks) {
    if (x > 0 && (aspect === 0 || x + block.width > limit)) {
      x = 0;
      y += rowHeight + space.y;
      rowHeight = 0;
    }

    offsets.push({ x, y });
    x += block.width + space.x;
    width = Math.max(width, x - space.x);
    rowHeight = Math.max(rowHeight, block.height);
  }

  return { offsets, width, height: y + rowHeight };
};

export interface LayoutOptions {
  /** The columns of the cards. */
  readonly lanes?: readonly ResourceMapLane[];
  /** What a frame holds together. A frame for each namespace by default. */
  readonly groupBy?: ResourceMapGroupBy;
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

const byName = (a: ViewNode, b: ViewNode) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id);

/** The blocks of nodes that are connected with each other, in the order of their names, and the nodes without any. */
const connectedBlocks = (nodes: readonly ViewNode[], neighbours: Neighbours) => {
  const waiting = new Map(nodes.map((node) => [node.id, node]));
  const connected: ViewNode[][] = [];
  const single: ViewNode[] = [];

  for (const node of [...nodes].sort(byName)) {
    if (!waiting.delete(node.id)) continue;

    const block = [node];

    for (const current of block) {
      for (const id of neighbours.get(current.id) ?? []) {
        const other = waiting.get(id);

        if (other && waiting.delete(id)) block.push(other);
      }
    }

    if (block.length > 1) connected.push(block);
    else single.push(node);
  }

  return { connected, single };
};

/**
 * Places the nodes of a view: objects that are connected make a block, the blocks of a namespace, or of what `groupBy`
 * says, a group, and the groups the map. Blocks and groups are in the order of their names, so that a change moves as
 * little as it can. What belongs to no single namespace has a frame above those of the namespaces. The cards of a group
 * stand in the lanes of their kinds, so its blocks are below each other.
 */
export const layoutView = (
  view: GraphView,
  { lanes = defaultLanes, groupBy = "namespace", maxWidth }: LayoutOptions = {},
): Layout => {
  const placedLanes = placeLanes(view, lanes);
  const neighbours = new Map<string, string[]>(view.nodes.map((node) => [node.id, []]));

  for (const { source, target } of view.edges) {
    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  // The order of the edges changes with that of the objects, and the shape of a block would change with it.
  for (const others of neighbours.values()) others.sort();

  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const groupOf = (node: ViewNode | undefined): string => {
    if (!node || groupBy === "none") return "";
    // It stands in no frame, and not with the others that do not.
    if (node.type === "namespace") return node.id;
    if (groupBy === "namespace") return node.home ?? clusterTitle;

    return node.labels?.[groupBy.slice("label:".length)] ?? "";
  };
  const orderOf = (title: string) => (groupBy === "namespace" && title === clusterTitle ? 0 : title ? 1 : 2);
  const { objects = [], collapsed = [] } = Object.groupBy(view.nodes, (node) =>
    node.type === "namespace" ? "collapsed" : "objects",
  );

  const sections = [...Map.groupBy(objects, groupOf)]
    // What the namespaces share comes before them, and what is in no frame last.
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || a.localeCompare(b))
    .map(([title, members]): Section => {
      const { connected, single } = connectedBlocks(members, neighbours);
      const blocks = [...connected, single]
        .filter((block) => block.length > 0)
        .map((block) => layoutLanes(block, neighbours, placedLanes));

      return { title, blocks, packed: pack(blocks, { x: 0, y: rowGap }, 0), headings: placedLanes.titles };
    });

  if (collapsed.length > 0) {
    const blocks = collapsed
      .sort(byName)
      .map((node): Block => ({ ...cardSize, positions: new Map([[node.id, { x: 0, y: 0 }]]) }));

    sections.push({
      title: "",
      blocks,
      packed: pack(blocks, collapsedSpace, aspect, maxWidth && maxWidth - 2 * groupPadding),
      headings: [],
    });
  }

  const headerOf = ({ title }: Section) => (title ? groupHeader + laneHeader : 0);
  const boxes = sections.map((section) => ({
    width: section.packed.width + 2 * groupPadding,
    height: section.packed.height + 2 * groupPadding + headerOf(section),
  }));
  // Lines between groups read from left to right only when the lanes of the groups are below each other.
  const isLinked = view.edges.some(({ source, target }) => groupOf(byId.get(source)) !== groupOf(byId.get(target)));
  const { offsets, width, height } = pack(boxes, groupSpace, isLinked ? 0 : aspect, maxWidth);
  const positions = new Map<string, Point>();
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
