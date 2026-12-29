/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  type BeadGroup,
  beadGroupOf,
  beadSize,
  beadSpace,
  type PlacesBefore,
  placeBeadGroups,
  withPlacesBefore,
} from "./bead-layout";
import { type LedLines, type LinesToLead, leadLines, linesToLead, noLedLines } from "./bead-lines";
import { defaultLanes, placeLanes } from "./lanes";
import { type Packable, type Packed, packAgain } from "./pack-again";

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
/** The key of the section of the collapsed namespaces. No namespace, kind or value of a label can have a space in it. */
const collapsedKey = "collapsed namespaces";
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
  /** The lines that go around beads. Those of cards have ways of their own. */
  readonly lines: LedLines;
  /** There are no frames, so nothing ends the only area. */
  readonly isOpen: boolean;
  /** The blocks of the beads by what they are made of, for the next layout to take over. */
  readonly blocks: ReadonlyMap<string, Block>;
  /** Where the frames and the blocks of beads stand, for the next layout to leave them there. */
  readonly arrangement?: Arrangement;
}

interface Arrangement {
  /** The width that the map was wrapped at. */
  readonly maxWidth?: number;
  /** The boxes of the sections by their keys. */
  readonly sections: ReadonlyMap<string, Box>;
  /** The places of the blocks in the areas of their sections, by the keys of both. */
  readonly blocks: ReadonlyMap<string, ReadonlyMap<string, Point>>;
}

/** What a block was like when it was placed from nothing, for the next layout to tell how much changes wore it. */
export interface FirstShape {
  /** The number of its beads, or the most that it had since then. */
  readonly size: number;
  /** The share of its lines that had one of its beads in their way. */
  readonly crossed: number;
}

/** The places of the nodes that belong together, from the corner of the block. */
export interface Block {
  readonly width: number;
  readonly height: number;
  readonly positions: ReadonlyMap<string, Point>;
  /** Where its corner is in the area of the frame, when its beads were there before. */
  readonly at?: Point;
  /** The share of its lines that have one of its beads in their way. */
  readonly crossed?: number;
  readonly first?: FirstShape;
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
): Packed => {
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
): Packed => {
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
   * The layout before a change. What is on both maps stays where it was, and what is new finds room next to what it is
   * connected with. Without it, the same objects always get the same places, whatever their order.
   */
  readonly previous?: Layout;
  /** Where beads stay, in their areas. The others of the same area stand around them. */
  readonly pinned?: ReadonlyMap<string, Point>;
}

/** How much more room than a new map what stayed in its places can take, as a factor and in square pixels. */
const spareArea = { factor: 1.5, more: 60_000 };

/** Leaves what was on the map in its places, unless a new map would be much smaller. */
const packStable = (items: readonly Packable[], space: Point, packed: Packed, widthBefore: number): Packed => {
  if (!items.some(({ at }) => at)) return packed;

  const again = packAgain(items, space, Math.max(packed.width, widthBefore));

  return again.width * again.height > packed.width * packed.height * spareArea.factor + spareArea.more ? packed : again;
};

/**
 * The share of a group that has to have been on the map for the group to stay there, and that of its largest part. In a
 * group of more than `wear.from` beads, many new ones at once find worse places than all of them get from nothing.
 */
const leastKnown = { small: 1 / 2, large: 2 / 3, largestPart: 1 / 3 };
/**
 * When a group of more than `from` beads is placed from nothing again, as each change wears its shape: less than this
 * share of its beads is left, or the share of its lines with a bead in their way has grown by more than this.
 */
const wear = { from: 20, leastLeft: 1 / 2, mostCrossed: 1 / 5 };

interface Section {
  /** Empty for the nodes that belong to no group, which get no frame. */
  readonly title: string;
  /** Tells it from the others, also when it has no title. */
  readonly key: string;
  /** Beads get their places once the forces between them ran. */
  readonly blocks: readonly (Block | BeadGroup)[];
  /** The keys of the blocks that the next layout leaves where they are. None for cards and around pinned beads. */
  readonly blockKeys: readonly string[];
  readonly space: Point;
  readonly pack: (blocks: readonly Block[]) => Packed;
  readonly headings: readonly string[];
}

/**
 * A layout as far as it takes a few milliseconds, whatever the size of the map. Only finding the places of the groups and
 * the ways of the lines can take long.
 */
export interface PreparedLayout {
  /** The beads that have no places yet, by their keys. */
  readonly groups: ReadonlyMap<string, BeadGroup>;
  /** Makes the layout with the places of all the groups, by their keys. Its lines are still to be led. */
  readonly finish: (placed: ReadonlyMap<string, Block>) => Layout;
  /** The lines of the layout that have a bead in their way. */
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
 * says, a group, and the groups the map. Blocks and groups are in the order of their names, unless they stay where they
 * were in the previous layout. What belongs to no single namespace has a frame above those of the namespaces. The cards of a group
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

  // A map of another width is wrapped again, as it would otherwise scroll sideways.
  const arranged = previous?.arrangement?.maxWidth === maxWidth ? previous?.arrangement : undefined;
  /** For each bead that a section still has, the block that it was in and its place in the area of the section. */
  const placesBefore = (sectionKey: string, nodes: readonly ViewNode[]) => {
    const ids = new Set(nodes.map(({ id }) => id));
    const places = new Map<string, { block: string; point: Point }>();

    for (const [key, { x, y }] of previous?.arrangement?.blocks.get(sectionKey) ?? []) {
      for (const [id, point] of previous?.blocks.get(key)?.positions ?? []) {
        if (ids.has(id)) places.set(id, { block: key, point: { x: x + point.x, y: y + point.y } });
      }
    }

    return places;
  };
  /** What a group can start from, unless it is better placed from nothing. */
  const beforeOf = (nodes: readonly ViewNode[], places: ReturnType<typeof placesBefore>): PlacesBefore | undefined => {
    const ids = new Set(nodes.map(({ id }) => id));
    // The order of the nodes is that of their names, or of the ways between them.
    const known = [...ids].sort().flatMap((id) => {
      const place = places.get(id);

      return place ? [{ id, ...place }] : [];
    });
    const parts = [...Map.groupBy(known, ({ block }) => block)]
      .map(([block, part]) => ({ block, points: new Map(part.map(({ id, point }) => [id, point])) }))
      .sort((a, b) => b.points.size - a.points.size);
    const [largest] = parts;

    if (!largest || known.length < ids.size * leastKnown[ids.size > wear.from ? "large" : "small"]) return undefined;
    if (largest.points.size < ids.size * leastKnown.largestPart) return undefined;

    const {
      positions,
      first = { size: positions.size, crossed: 0 },
      crossed = 0,
    } = previous?.blocks.get(largest.block) as Block;
    const left = [...places.values()].filter(({ block }) => block === largest.block).length;
    // Those that are in another group now left no hole.
    const elsewhere = left - largest.points.size;
    const isThin = left < first.size * wear.leastLeft;
    const isCrossed = crossed > first.crossed + wear.mostCrossed;

    if (first.size > wear.from && (isThin || isCrossed)) return undefined;

    return {
      first:
        largest.points.size > elsewhere ? { ...first, size: Math.max(ids.size, first.size - elsewhere) } : undefined,
      parts: parts.map(({ points }) => points),
      around: [...places].flatMap(([id, { point }]) => (ids.has(id) ? [] : [point])),
    };
  };

  const unplaced = new Map<string, BeadGroup>();
  /** The blocks that the next layout can take over, by their keys, with the key of the group when they have no places. */
  const freeBlocks = new Map<string, Block | string>();
  const placeBeads = (
    nodes: readonly ViewNode[],
    { pinned, places = new Map() }: { pinned?: ReadonlyMap<string, Point>; places?: ReturnType<typeof placesBefore> },
  ): { key: string; block: Block | BeadGroup } => {
    const group = beadGroupOf(nodes, neighbours, pinned);
    const { key } = group;
    const block = pinned ? undefined : previous?.blocks.get(key);

    if (block) {
      freeBlocks.set(key, block);

      return { key, block };
    }

    const before = pinned ? undefined : beforeOf(nodes, places);
    const unplacedGroup = before ? withPlacesBefore(group, before) : group;

    unplaced.set(unplacedGroup.key, unplacedGroup);
    if (!pinned) freeBlocks.set(key, unplacedGroup.key);

    return { key, block: unplacedGroup };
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
        const places = placesBefore(title, members);
        const isPinned = hasPinned(members);
        const placed = isPinned
          ? [placeBeads(members, { pinned: pinnedOf(members) })]
          : [...connected, ...single.map((node) => [node])].map((nodes) => placeBeads(nodes, { places }));

        return {
          title,
          key: title,
          blocks: placed.map(({ block }) => block),
          blockKeys: isPinned ? [] : placed.map(({ key }) => key),
          space: beadSpace,
          pack: (blocks) =>
            pack(blocks, beadSpace, isByKind ? columnAspect : aspect, maxWidth && maxWidth - 2 * groupPadding),
          headings: [],
        };
      }

      const blocks = [...connected, single]
        .filter((block) => block.length > 0)
        .map((block) => layoutLanes(block, neighbours, placedLanes));

      return {
        title,
        key: title,
        blocks,
        blockKeys: [],
        space: { x: 0, y: rowGap },
        pack: (blocks) => pack(blocks, { x: 0, y: rowGap }, 0),
        headings: placedLanes.titles,
      };
    });

  if (collapsed.length > 0) {
    const nodes = collapsed.sort(byName);
    const isPinned = hasPinned(nodes);
    const blocks = isPinned
      ? [placeBeads(nodes, { pinned: pinnedOf(nodes) }).block]
      : nodes.map((node): Block => ({ ...nodeSizes[style], positions: new Map([[node.id, { x: 0, y: 0 }]]) }));

    sections.push({
      title: "",
      key: collapsedKey,
      blocks,
      blockKeys: isPinned || style === "cards" ? [] : nodes.map(({ id }) => id),
      space: spaces[style].collapsed,
      pack: (blocks) => pack(blocks, spaces[style].collapsed, aspect, maxWidth && maxWidth - 2 * groupPadding),
      headings: [],
    });
  }

  const frames = new Map(
    style === "beads" && sections.some(({ title }) => title) ? view.nodes.map((node) => [node.id, groupOf(node)]) : [],
  );

  return {
    groups: unplaced,
    toLead: (layout) => linesToLead(style === "beads" ? view : { nodes: [], edges: [] }, layout),
    finish: (placed) => {
      const headerOf = ({ title, headings }: Section) =>
        title ? groupHeader + (headings.length > 0 ? laneHeader : 0) : 0;
      /** The frames of the cards are wide enough, and have to keep the cards in the same columns. */
      const titleWidthOf = ({ title }: Section) =>
        style === "beads" ? Math.min(title.length * titleWidth.letter, titleWidth.most) + groupPadding : 0;
      const placedSections = sections.map((section) => {
        const { key, blockKeys, space } = section;
        const blocks = section.blocks.map((block) => ("key" in block ? (placed.get(block.key) as Block) : block));
        const packed = section.pack(blocks);

        if (!arranged || blockKeys.length === 0) return { ...section, blocks, packed };

        const placesOfBlocks = arranged.blocks.get(key);
        const items = blocks.map(
          (block, index): Packable => ({
            width: block.width,
            height: block.height,
            // One that was just placed knows best where its beads were.
            at: "key" in section.blocks[index] ? block.at : placesOfBlocks?.get(blockKeys[index]),
            beads: [...block.positions.values()],
          }),
        );

        return {
          ...section,
          blocks,
          packed: packStable(items, space, packed, (arranged.sections.get(key)?.width ?? 0) - 2 * groupPadding),
        };
      });
      const sizes = placedSections.map((section) => ({
        width: Math.max(section.packed.width + 2 * groupPadding, titleWidthOf(section)),
        height: section.packed.height + 2 * groupPadding + headerOf(section),
        isAloneInRow: isCluster(section.title),
      }));
      // All the others stand below what the namespaces share, and go up and down with its height.
      const roomOf = (box: { height: number } | undefined) => (box ? box.height + spaces[style].group.y : 0);
      const lowered = isCluster(clusterTitle)
        ? roomOf(sizes.find(({ isAloneInRow }) => isAloneInRow)) - roomOf(arranged?.sections.get(clusterTitle))
        : 0;
      const boxes = sizes.map((size, index) => {
        const before = arranged?.sections.get(sections[index].key);

        return { ...size, at: before && { x: before.x, y: before.y + (size.isAloneInRow ? 0 : lowered) } };
      });
      // Lines between groups read from left to right only when the lanes of the groups are below each other.
      const isLinked = view.edges.some(({ source, target }) => groupOf(byId.get(source)) !== groupOf(byId.get(target)));
      const packSections = () => {
        const space = spaces[style].group;

        if (isByKind) {
          // The collapsed namespaces, which are of no kind on the map, come last.
          const columns = sections.map(({ title }) => laneOfKind.get(title) ?? placedLanes.titles.length);

          return packColumns(boxes, columns, space);
        }

        const packed = pack(boxes, space, isLinked && style === "cards" ? 0 : aspect, maxWidth);

        return arranged && style === "beads" ? packStable(boxes, space, packed, previous?.width ?? 0) : packed;
      };
      const { offsets, width, height } = packSections();
      const beadBlocks = new Map(
        [...freeBlocks].map(([key, block]) => [key, typeof block === "string" ? (placed.get(block) as Block) : block]),
      );
      const arrangement: Arrangement = {
        maxWidth,
        sections: new Map(sections.map(({ key }, index) => [key, { ...boxes[index], ...offsets[index] }])),
        blocks: new Map(
          placedSections.map(({ key, blockKeys, packed }) => [
            key,
            new Map(blockKeys.map((blockKey, index) => [blockKey, packed.offsets[index]])),
          ]),
        ),
      };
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
        arrangement: style === "beads" ? arrangement : undefined,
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
