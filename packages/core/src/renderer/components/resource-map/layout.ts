/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { type BeadGroup, beadGroupOf, beadSize, beadSpace, placeBeadGroups } from "./bead-layout";
import {
  type BeadLine,
  type LedLines,
  type LinesToLead,
  leadLines,
  linesBetween,
  linesToLead,
  noLedLines,
} from "./bead-lines";
import { defaultLanes, placeLanes } from "./lanes";

import type { ResourceMapGroupBy } from "./grouping";
import type { ExtendedLane, PlacedLanes } from "./lanes";
import type { GraphView, ViewNode } from "./select-view";

/** `cards` places the objects in columns, and `beads` puts what is connected around each other. */
export type ResourceMapStyle = "cards" | "beads";

/** The size of a card. */
export const cardSize = { width: 210, height: 48 } as const;

export const nodeSizes = { cards: cardSize, beads: beadSize } as const satisfies Record<ResourceMapStyle, object>;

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
const spaces = {
  cards: { group: { x: cardGap - 2 * groupPadding, y: 28 }, collapsed: { x: cardGap, y: 32 } },
  beads: { group: { x: 28, y: 28 }, collapsed: beadSpace },
};
/** The title of the frame of what belongs to no single namespace. No namespace can have a capital in its name. */
const clusterTitle = "Cluster";
/** The width divided by the height that the map tends to. */
const aspect = 2.4;
/** About the width of a letter in the title of a frame, and the most width that a title gets before it is cut off. */
const titleWidth = { letter: 8, most: 240 };
/** That of the frame of a kind, which stands in a column. */
const columnAspect = 0.5;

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
  /**
   * The frame that each bead stands in. What is in no frame shares an empty one, and a collapsed namespace stands for its
   * own. Empty for cards, and for a map without frames.
   */
  readonly frames: ReadonlyMap<string, string>;
  /** The lines that go around beads on their way from one frame to another. */
  readonly lines: LedLines;
  /** There are no frames, so nothing ends the only area. */
  readonly isOpen: boolean;
  /** The blocks of the beads by what they are made of, for the next layout to take over. */
  readonly blocks: ReadonlyMap<string, Block>;
}

/** The places of the nodes that belong together, from the corner of the block. */
export interface Block {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, Point>;
}

export type Neighbours = ReadonlyMap<string, readonly string[]>;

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
  blocks: readonly { width: number; height: number; isAloneInRow?: boolean }[],
  space: Point,
  aspect: number,
  maxWidth = Number.POSITIVE_INFINITY,
) => {
  const area = blocks.reduce((sum, block) => sum + (block.width + space.x) * (block.height + space.y), 0);
  const limit = Math.max(Math.min(Math.sqrt(area * aspect), maxWidth), ...blocks.map((block) => block.width));
  const offsets: Point[] = [];
  let [x, y, rowHeight, width] = [0, 0, 0, 0];

  for (const [index, block] of blocks.entries()) {
    if (x > 0 && (aspect === 0 || blocks[index - 1].isAloneInRow || x + block.width > limit)) {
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

/** Puts blocks of the same column below each other, and the columns next to each other in their order. */
const packColumns = (
  blocks: readonly { width: number; height: number }[],
  columns: readonly number[],
  space: Point,
) => {
  const offsets: Point[] = [];
  let [x, height] = [0, 0];

  for (const column of [...new Set(columns)].sort((a, b) => a - b)) {
    let [y, width] = [0, 0];

    for (const [index, block] of blocks.entries()) {
      if (columns[index] !== column) continue;

      offsets[index] = { x, y };
      y += block.height + space.y;
      width = Math.max(width, block.width);
    }

    x += width + space.x;
    height = Math.max(height, y - space.y);
  }

  return { offsets, width: x - space.x, height };
};

export interface LayoutOptions {
  readonly style?: ResourceMapStyle;
  /** The columns of the cards, and the order of the frames of the kinds. */
  readonly lanes?: readonly ExtendedLane[];
  /** What a frame holds together. A frame for each namespace by default. */
  readonly groupBy?: ResourceMapGroupBy;
  /** The width the frames and what is in them are wrapped at, so that the map scrolls down rather than sideways. */
  readonly maxWidth?: number;
  /**
   * The layout before a change. Beads whose block stayed the same take their places from it instead of computing them
   * again, which takes up to a second for a large map. It has no influence on the shape of a block.
   */
  readonly previous?: Layout;
  /** Where beads stay, in their areas. The others of the same area stand around them. */
  readonly pinned?: ReadonlyMap<string, Point>;
}

interface Section {
  /** Empty for the nodes that belong to no group, which get no frame. */
  readonly title: string;
  /** Beads get their places once the forces between them ran. */
  readonly blocks: readonly (Block | BeadGroup)[];
  readonly pack: (blocks: readonly Block[]) => ReturnType<typeof pack>;
  readonly headings: readonly string[];
}

/**
 * A layout as far as it takes a few milliseconds, whatever the size of the map. Only finding the places of the groups and
 * the ways of the lines can take long.
 */
export interface PreparedLayout {
  /** The beads that have no places yet, by their keys. */
  readonly groups: ReadonlyMap<string, BeadGroup>;
  /** The lines from one frame to another. */
  readonly lines: readonly BeadLine[];
  /** Makes the layout with the places of all the groups, by their keys. Its lines are still to be led. */
  readonly finish: (placed: ReadonlyMap<string, Block>) => Layout;
  readonly toLead: (layout: Layout) => LinesToLead;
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
 * stand in the lanes of their kinds, so its blocks are below each other. Of beads, the frames of the kinds stand in the
 * lanes instead.
 */
export const prepareLayout = (
  view: GraphView,
  {
    style = "cards",
    lanes = defaultLanes,
    groupBy = "namespace",
    maxWidth,
    previous,
    pinned = new Map(),
  }: LayoutOptions = {},
): PreparedLayout => {
  const placedLanes = placeLanes(view, lanes);
  const neighbours = new Map<string, string[]>(view.nodes.map((node) => [node.id, []]));

  for (const { source, target } of view.edges) {
    neighbours.get(source)?.push(target);
    neighbours.get(target)?.push(source);
  }

  // The order of the edges changes with that of the objects, and the shape of a block would change with it.
  for (const others of neighbours.values()) others.sort();

  const unplaced = new Map<string, BeadGroup>();
  /** The keys of the blocks that the next layout can take over. */
  const freeKeys = new Set<string>();
  const placeBeads = (nodes: readonly ViewNode[], pinned?: ReadonlyMap<string, Point>): Block | BeadGroup => {
    const group = beadGroupOf(nodes, neighbours, pinned);
    const block = pinned ? undefined : previous?.blocks.get(group.key);

    if (!pinned) freeKeys.add(group.key);
    if (!block) unplaced.set(group.key, group);

    return block ?? group;
  };
  const hasPinned = (nodes: readonly ViewNode[]) => nodes.some(({ id }) => pinned.has(id));
  /** With the places that beads got next to the pinned ones earlier, so that they do not move with every change. */
  const pinnedOf = (nodes: readonly ViewNode[]): ReadonlyMap<string, Point> => {
    const places = new Map(nodes.flatMap(({ id }) => (pinned.has(id) ? [[id, pinned.get(id) as Point]] : [])));
    const area = [...places.keys()].map((id) => previous?.areas.get(id)).find((box) => box !== undefined);

    for (const { id } of area ? nodes : []) {
      const place = previous?.positions.get(id);

      if (area && place && !places.has(id) && previous?.areas.get(id) === area) {
        places.set(id, { x: place.x - area.x, y: place.y - area.y });
      }
    }

    return places;
  };
  const isByKind = groupBy === "kind";
  const byId = new Map(view.nodes.map((node) => [node.id, node]));
  const groupOf = (node: ViewNode | undefined): string => {
    if (!node || groupBy === "none") return "";
    // It stands in no frame, and not with the others that do not.
    if (node.type === "namespace") return node.id;
    if (groupBy === "namespace") return node.home ?? clusterTitle;
    if (groupBy === "kind") return node.kind;

    return node.labels?.[groupBy.slice("label:".length)] ?? "";
  };
  const isCluster = (title: string) => groupBy === "namespace" && title === clusterTitle;
  /** The frames of the kinds are in the order of the lanes. */
  const { laneOfKind } = placedLanes;
  const orderOf = (title: string) =>
    isByKind ? (laneOfKind.get(title) as number) : isCluster(title) ? 0 : title ? 1 : 2;
  const { objects = [], collapsed = [] } = Object.groupBy(view.nodes, (node) =>
    node.type === "namespace" ? "collapsed" : "objects",
  );

  const sections = [...Map.groupBy(objects, groupOf)]
    // What the namespaces share comes before them, and what is in no frame last.
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || a.localeCompare(b))
    .map(([title, members]): Section => {
      const { connected, single } = connectedBlocks(members, neighbours);

      if (style === "beads") {
        const blocks = hasPinned(members)
          ? [placeBeads(members, pinnedOf(members))]
          : [...connected, ...single.map((node) => [node])].map((nodes) => placeBeads(nodes));

        return {
          title,
          blocks,
          pack: (blocks) =>
            pack(blocks, beadSpace, isByKind ? columnAspect : aspect, maxWidth && maxWidth - 2 * groupPadding),
          headings: [],
        };
      }

      const blocks = [...connected, single]
        .filter((block) => block.length > 0)
        .map((block) => layoutLanes(block, neighbours, placedLanes));

      return { title, blocks, pack: (blocks) => pack(blocks, { x: 0, y: rowGap }, 0), headings: placedLanes.titles };
    });

  if (collapsed.length > 0) {
    const nodes = collapsed.sort(byName);
    const blocks = hasPinned(nodes)
      ? [placeBeads(nodes, pinnedOf(nodes))]
      : nodes.map((node): Block => ({ ...nodeSizes[style], positions: new Map([[node.id, { x: 0, y: 0 }]]) }));

    sections.push({
      title: "",
      blocks,
      pack: (blocks) => pack(blocks, spaces[style].collapsed, aspect, maxWidth && maxWidth - 2 * groupPadding),
      headings: [],
    });
  }

  const frames = new Map(
    style === "beads" && sections.some(({ title }) => title) ? view.nodes.map((node) => [node.id, groupOf(node)]) : [],
  );

  return {
    groups: unplaced,
    lines: linesBetween(view.edges, frames),
    toLead: (layout) => linesToLead(view, layout),
    finish: (placed) => {
      const headerOf = ({ title, headings }: Section) =>
        title ? groupHeader + (headings.length > 0 ? laneHeader : 0) : 0;
      /** The frames of the cards are wide enough, and have to keep the cards in the same columns. */
      const titleWidthOf = ({ title }: Section) =>
        style === "beads" ? Math.min(title.length * titleWidth.letter, titleWidth.most) + groupPadding : 0;
      const placedSections = sections.map((section) => {
        const blocks = section.blocks.map((block) => ("key" in block ? (placed.get(block.key) as Block) : block));

        return { ...section, blocks, packed: section.pack(blocks) };
      });
      const boxes = placedSections.map((section) => ({
        width: Math.max(section.packed.width + 2 * groupPadding, titleWidthOf(section)),
        height: section.packed.height + 2 * groupPadding + headerOf(section),
        isAloneInRow: isCluster(section.title),
      }));
      // Lines between groups read from left to right only when the lanes of the groups are below each other.
      const isLinked = view.edges.some(({ source, target }) => groupOf(byId.get(source)) !== groupOf(byId.get(target)));
      const { offsets, width, height } = isByKind
        ? packColumns(
            boxes,
            // The collapsed namespaces, which are of no kind on the map, come last.
            sections.map(({ title }) => laneOfKind.get(title) ?? placedLanes.titles.length),
            spaces[style].group,
          )
        : pack(boxes, spaces[style].group, isLinked && style === "cards" ? 0 : aspect, maxWidth);
      const beadBlocks = new Map(
        [...freeKeys].map((key) => [key, (placed.get(key) ?? previous?.blocks.get(key)) as Block]),
      );
      const positions = new Map<string, Point>();
      const groups: GroupBox[] = [];
      const areas = new Map<string, Box>();

      placedSections.forEach((section, index) => {
        const { title, blocks, packed, headings } = section;
        const offset = offsets[index];
        const area = {
          x: offset.x + groupPadding,
          y: offset.y + groupPadding + headerOf(section),
          width: boxes[index].width - 2 * groupPadding,
          height: packed.height,
        };

        if (title) {
          groups.push({
            title,
            ...offset,
            width: boxes[index].width,
            height: boxes[index].height,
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
        frames,
        lines: noLedLines,
        isOpen: sections.length === 1 && groups.length === 0,
        blocks: beadBlocks,
        width,
        height,
      };
    },
  };
};

/** Places the nodes of a view at once, however long that takes. */
export const layoutView = (view: GraphView, options?: LayoutOptions): Layout => {
  const { groups, finish, toLead } = prepareLayout(view, options);
  const layout = finish(placeBeadGroups(groups));

  return { ...layout, lines: leadLines(toLead(layout)) };
};
