/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { cardGap, cardHeader, cardSize } from "./layout";

import type { Layout, Point } from "./layout";
import type { ViewEdge } from "./select-view";

/**
 * The lines between the cards. They run in the gaps between the columns and, over a column, between its cards, so that
 * none of them goes under a card that it does not end at. Two lines share a part of their way only when they start or
 * end at the same card, as they would otherwise read as other connections. On a crowded map there is not always enough
 * room for that, and the lines come closer to each other than they can be told apart.
 */

const { width: cardWidth, height: cardHeight } = cardSize;

/** The least distance between two lines next to each other, and between a line and a card, where there is room. */
const lineSpace = 4;
/** The distance at which two lines at the same height read as one. */
const sameHeight = 3;
/** How far from the middle of the card a line ends when another one is there. */
const aside = 8;
/**
 * What a line keeps from the cards on both sides of a gap: on the left for the dashed end of what has no line, and on the
 * right for its arrow.
 */
const ends = { left: 22, right: 12 };
const tight = { left: 6, right: 8 };
/** The width of the space on the left of the first column. */
const edgeSpace = 16;
const cornerRadius = 5;
/** The last track with which the vertical lines of a gap still keep their distance. */
const mostTracks = Math.floor((cardGap - ends.left - ends.right) / lineSpace);

/** A card, or the place where lines go over a column. */
interface Port {
  readonly id: string;
  readonly column: number;
  readonly isCard: boolean;
  readonly y: number;
}

/** A part of a line, from one column to the next one, or between two cards of the same column. */
interface Link {
  readonly from: Port;
  readonly to: Port;
}

/** The links that share a vertical line, which all start or end at one port. */
interface Net {
  readonly top: number;
  readonly bottom: number;
  readonly links: readonly Link[];
  readonly ports: ReadonlySet<Port>;
  /** The nets of which the vertical line has to be further right. */
  readonly before: Set<Net>;
  /** Those of them for which moving the end of a line aside does not help. */
  readonly strictlyBefore: Set<Net>;
  track: number;
  x: number;
}

const linkKey = (from: Port, to: Port) => `${from.id}\n${to.id}`;
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const push = <Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value) => {
  const values = map.get(key);

  if (values) values.push(value);
  else map.set(key, [value]);
};

/** The ranges of a column in which no card and no heading is. */
const freeRangesOf = (cards: readonly Port[], layout: Layout): [number, number][] => {
  const blocked = [
    ...cards.map(({ y }): [number, number] => [y - cardHeight / 2, y + cardHeight / 2]),
    ...layout.groups.flatMap(({ y, height, lanes }): [number, number][] => [
      [y, y + (lanes.length > 0 ? cardHeader : 0)],
      [y + height, y + height],
    ]),
  ].sort(([a], [b]) => a - b);
  const ranges: [number, number][] = [];
  let start = 0;

  for (const [top, bottom] of [...blocked, [layout.height, layout.height]]) {
    if (top - start >= 2 * lineSpace) ranges.push([start + lineSpace, top - lineSpace]);
    start = Math.max(start, bottom);
  }

  return ranges;
};

/** Finds the ways of long lines over the columns between their ends. */
class Crossings {
  private readonly taken = new Map<number, number[]>();
  private readonly ranges: [number, number][][];

  constructor(cards: readonly (readonly Port[])[], layout: Layout) {
    this.ranges = cards.map((column) => freeRangesOf(column, layout));
  }

  /** The place nearest to the way from one height to another that is not taken. */
  find(column: number, from: number, to: number): number {
    // The lines of the next columns end where those of this one start.
    const taken = [column - 1, column, column + 1].flatMap((other) => this.taken.get(other) ?? []);
    const costOf = (y: number) =>
      Math.abs(y - from) + Math.abs(y - to) + (Math.abs(y - from) < 1 ? 0 : 12) + (Math.abs(y - to) < 1 ? 0 : 12);
    let best: { y: number; cost: number } | undefined;
    let bestTaken: { y: number; cost: number } | undefined;

    for (const [top, bottom] of this.ranges[column]) {
      const candidates = new Set([from, to, top, bottom, (top + bottom) / 2]);

      for (const y of taken) candidates.add(y - lineSpace).add(y + lineSpace);

      for (const y of candidates) {
        if (y < top || y > bottom) continue;

        const cost = costOf(y);

        if (!bestTaken || cost < bestTaken.cost) bestTaken = { y, cost };
        if (best && cost >= best.cost) continue;
        if (taken.every((other) => Math.abs(other - y) >= lineSpace)) best = { y, cost };
      }
    }

    const { y } = best ?? bestTaken ?? { y: from };

    return y;
  }

  /** Keeps the places of a line from the next ones, which it does not keep from itself. */
  take(places: Iterable<Port>) {
    for (const { column, y } of places) push(this.taken, column, y);
  }
}

/** Shares the links of the gap between two columns out to vertical lines, and gives each of those a track. */
const netsOf = (links: readonly Link[]): Net[] => {
  const degrees = new Map<Port, number>();

  for (const port of links.flatMap(({ from, to }) => [from, to])) degrees.set(port, (degrees.get(port) ?? 0) + 1);

  const degreeOf = (port: Port) => degrees.get(port) as number;
  // Many lines to one card are one vertical line, and so are the many lines from one.
  const nets = [...Map.groupBy(links, ({ from, to }) => (degreeOf(to) > degreeOf(from) ? to : from)).values()].map(
    (own): Net => {
      const ports = new Set(own.flatMap(({ from, to }) => [from, to]));
      const heights = [...ports].map(({ y }) => y);

      return {
        links: own,
        ports,
        top: Math.min(...heights),
        bottom: Math.max(...heights),
        before: new Set(),
        strictlyBefore: new Set(),
        track: 0,
        x: 0,
      };
    },
  );
  const netsAt = new Map<Port, Net[]>();

  for (const net of nets) for (const port of net.ports) push(netsAt, port, net);

  // A line that leaves a card on the left has to turn before the one that comes to a card on the right at its height.
  for (const [from, to, isConnected] of facingOf(links)) {
    const [own, others] = [netsAt.get(from) ?? [], netsAt.get(to) ?? []];
    const direct = isConnected
      ? own.find((net) => net.links.some((link) => link.from === from && link.to === to))
      : undefined;
    // The straight line between the two has a turn only where other lines join it.
    const turnsAtFrom = direct?.links.some((link) => link.from === from && link.to !== to);
    const turnsAtTo = direct?.links.some((link) => link.to === to && link.from !== from);

    for (const net of own) {
      if (net === direct && !turnsAtFrom) continue;

      for (const other of others) {
        if (net === other || (other === direct && !turnsAtTo)) continue;

        other.before.add(net);
        if (isConnected) other.strictlyBefore.add(net);
      }
    }
  }

  // The order in which lines that go up, or down, next to each other do not cross.
  const slopeOf = ({ links: own }: Net) => mean(own.map(({ from, to }) => to.y - from.y));
  const heightOf = ({ links: own }: Net) => mean(own.map(({ from, to }) => from.y + to.y));
  const waiting = nets
    .map((net) => ({ net, isDown: slopeOf(net) > 0, height: heightOf(net) }))
    .sort((a, b) => Number(a.isDown) - Number(b.isDown) || (a.isDown ? b.height - a.height : a.height - b.height))
    .map(({ net }) => net);
  const placed = new Set<Net>();

  while (waiting.length > 0) {
    // Nets can wait for each other in a circle, which is cut where the end of a line can move aside, if possible.
    const free = waiting.findIndex((net) => net.before.isSubsetOf(placed));
    const index = free >= 0 ? free : waiting.findIndex((net) => net.strictlyBefore.isSubsetOf(placed));

    placed.add(waiting.splice(Math.max(0, index), 1)[0]);
  }

  const ordered = [...placed];

  // Lines cross each other less when each is on the right of all those before it, which takes more room.
  if (giveTracks(ordered, false) > mostTracks) giveTracks(ordered, true);

  return nets;
};

/** Gives each net a track that no other one next to it has, and returns the number of the last one. */
const giveTracks = (nets: readonly Net[], isDense: boolean): number => {
  const placed: Net[] = [];

  for (const net of nets) {
    const used = new Set<number>();
    let first = 0;

    for (const other of placed) {
      const isBeside = other.top < net.bottom + 2 * aside && net.top < other.bottom + 2 * aside;

      if (net.before.has(other) || (isBeside && !isDense)) first = Math.max(first, other.track + 1);
      if (isBeside) used.add(other.track);
    }

    while (used.has(first)) first++;
    net.track = first;
    placed.push(net);
  }

  return Math.max(...nets.map(({ track }) => track));
};

/** The ports on both sides of a gap that are at the same height, and whether a line is between them. */
const facingOf = (links: readonly Link[]): [Port, Port, boolean][] => {
  const connected = new Set(links.map(({ from, to }) => linkKey(from, to)));
  const left = new Set(links.flatMap(({ from, to }) => (from.column < to.column ? [from] : [])));
  const right = [
    ...new Set(links.map(({ to }) => to)),
    ...links.flatMap(({ from, to }) => (from.column === to.column ? [from] : [])),
  ].sort((a, b) => a.y - b.y);

  return [...left].flatMap((from) => {
    let low = 0;
    let high = right.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      if (right[middle].y <= from.y - sameHeight) low = middle + 1;
      else high = middle;
    }

    const found: [Port, Port, boolean][] = [];

    for (let index = low; index < right.length && right[index].y < from.y + sameHeight; index++) {
      found.push([from, right[index], connected.has(linkKey(from, right[index]))]);
    }

    return found;
  });
};

/** A path with round corners along the points. */
const pathOf = (points: readonly Point[]): string => {
  const [first, ...rest] = points;
  let path = `M${first.x},${first.y}`;

  rest.forEach((point, index) => {
    const [before, next] = [points[index], rest[index + 1]];

    if (!next) {
      path += `L${point.x},${point.y}`;

      return;
    }

    const lengths = [before, next].map((other) => Math.abs(other.x - point.x) + Math.abs(other.y - point.y));
    const radius = Math.min(cornerRadius, ...lengths.map((length) => length / 2));
    const [start, end] = [before, next].map((other, side) => ({
      x: point.x + ((other.x - point.x) / (lengths[side] || 1)) * radius,
      y: point.y + ((other.y - point.y) / (lengths[side] || 1)) * radius,
    }));

    path += `L${start.x},${start.y}Q${point.x},${point.y} ${end.x},${end.y}`;
  });

  return path;
};

/** Leaves out the points at which a line does not turn. */
const turnsOf = (points: readonly Point[]): Point[] => {
  const turns: Point[] = [];

  for (const point of points) {
    const [before, last] = turns.slice(-2);

    if (turns.length > 0 && turns[turns.length - 1].x === point.x && turns[turns.length - 1].y === point.y) continue;
    if (last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y)))
      turns.pop();
    turns.push(point);
  }

  return turns;
};

/** The points at which each line starts, turns and ends, by the id of the edge. */
export const routeLines = (layout: Layout, edges: readonly ViewEdge[]): ReadonlyMap<string, readonly Point[]> => {
  const { positions } = layout;
  const columnXs = [...new Set(positions.values().map(({ x }) => x))].sort((a, b) => a - b);
  const columnAt = new Map(columnXs.map((x, column) => [x, column]));
  const cards = new Map(
    positions
      .entries()
      .map(([id, { x, y }]): [string, Port] => [
        id,
        { id, column: columnAt.get(x) as number, isCard: true, y: y + cardHeight / 2 },
      ]),
  );
  const byColumn = Map.groupBy(cards.values(), ({ column }) => column);
  const crossings = new Crossings(
    columnXs.map((_, column) => byColumn.get(column) ?? []),
    layout,
  );
  // From left to right, whatever the direction of the arrow is.
  const lines = edges
    .flatMap(({ id, source, target }) => {
      const [from, to] = [cards.get(source), cards.get(target)];

      if (!from || !to) return [];

      return [
        from.column <= to.column ? { id, from, to, isTurned: false } : { id, from: to, to: from, isTurned: true },
      ];
    })
    // The order of the edges changes with that of the objects, and the lines would change with it.
    .sort((a, b) => a.from.y - b.from.y || a.to.y - b.to.y || a.id.localeCompare(b.id));

  const long = lines.filter(({ from, to }) => to.column - from.column > 1);
  const longFrom = Map.groupBy(long, ({ from }) => from);
  const longTo = Map.groupBy(long, ({ to }) => to);
  const isFromHub = ({ from, to }: { from: Port; to: Port }) =>
    (longFrom.get(from)?.length ?? 0) >= (longTo.get(to)?.length ?? 0);
  const hubKey = (line: { from: Port; to: Port }) => (isFromHub(line) ? `${line.from.id}\tfrom` : `${line.to.id}\tto`);
  /** The places over the columns that the lines from, or to, one card go through. */
  const crossingsOf = new Map<string, Map<number, Port>>();

  for (const [key, own] of Map.groupBy(long, hubKey)) {
    const isFrom = isFromHub(own[0]);
    const hub = isFrom ? own[0].from : own[0].to;
    const others = own.map(({ from, to }) => (isFrom ? to : from));
    const furthest = isFrom
      ? Math.max(...others.map(({ column }) => column))
      : Math.min(...others.map(({ column }) => column));
    const step = isFrom ? 1 : -1;
    const places = new Map<number, Port>();
    let y = hub.y;

    for (let column = hub.column + step; column !== furthest; column += step) {
      const behind = others.filter((other) => (isFrom ? other.column > column : other.column < column));

      y = crossings.find(column, y, mean(behind.map((other) => other.y)));
      places.set(column, { id: `${key}\t${column}`, column, isCard: false, y });
    }

    crossings.take(places.values());
    crossingsOf.set(key, places);
  }

  const chains = lines.map((line) => {
    const { from, to } = line;
    const chain = [from];

    if (to.column - from.column > 1) {
      const places = crossingsOf.get(hubKey(line)) as Map<number, Port>;

      for (let column = from.column + 1; column < to.column; column++) chain.push(places.get(column) as Port);
    }

    return { ...line, chain: [...chain, to] };
  });

  const links = new Map<string, Link>();

  for (const { chain } of chains) {
    chain.slice(1).forEach((to, index) => links.set(linkKey(chain[index], to), { from: chain[index], to }));
  }

  const netAt = new Map<string, Net>();
  /** How far from the middle of a card the lines at one side of it are. */
  const shifts = new Map<string, number>();

  // By the column on the right of the gap, which the lines between two cards of one column are on the left of.
  for (const [column, own] of Map.groupBy(links.values(), ({ to }) => to.column)) {
    const nets = netsOf(own);
    const tracks = Math.max(...nets.map(({ track }) => track));
    // The first column has only the space at the edge of the map, for the lines between its own cards.
    const room = column > 0 ? cardGap : edgeSpace;
    const isTight = column === 0 || tracks * lineSpace > cardGap - ends.left - ends.right;
    const { left, right } = isTight ? tight : ends;
    const space = Math.min(2 * lineSpace, (room - left - right) / Math.max(1, tracks));

    for (const net of nets) {
      net.x = columnXs[column] - room + left + net.track * space;
      for (const { from, to } of net.links) netAt.set(linkKey(from, to), net);
    }

    // What the order of the vertical lines did not solve.
    const netsAt = new Map<Port, Net[]>();

    for (const net of nets) for (const port of net.ports) push(netsAt, port, net);

    for (const [from, to, isConnected] of facingOf(own)) {
      if (isConnected) continue;

      const lastTurn = Math.max(...(netsAt.get(from) ?? []).map(({ x }) => x));
      const firstTurn = Math.min(...(netsAt.get(to) ?? []).map(({ x }) => x));

      if (lastTurn < firstTurn) continue;
      if (to.isCard) shifts.set(`${to.id}\tleft`, from.y <= to.y ? aside : -aside);
      else if (from.isCard) shifts.set(`${from.id}\tright`, to.y <= from.y ? aside : -aside);
    }
  }

  return new Map(
    chains.map(({ id, from, to, chain, isTurned }) => {
      const isSameColumn = from.column === to.column;
      const heightAt = (port: Port, side: "left" | "right") => port.y + (shifts.get(`${port.id}\t${side}`) ?? 0);
      const start = columnXs[from.column] + (isSameColumn ? -2 : cardWidth + 2);
      const points: Point[] = [{ x: start, y: heightAt(from, isSameColumn ? "left" : "right") }];

      chain.slice(1).forEach((next, index) => {
        const { x } = netAt.get(linkKey(chain[index], next)) as Net;

        points.push(
          { x, y: heightAt(chain[index], isSameColumn ? "left" : "right") },
          { x, y: heightAt(next, "left") },
        );
      });
      points.push({ x: columnXs[to.column] - 2, y: heightAt(to, "left") });

      const turns = turnsOf(points);

      return [id, isTurned ? turns.reverse() : turns];
    }),
  );
};

/** The path of each line, by the id of the edge. */
export const linePathsOf = (layout: Layout, edges: readonly ViewEdge[]): ReadonlyMap<string, string> =>
  new Map(
    routeLines(layout, edges)
      .entries()
      .map(([id, points]) => [id, pathOf(points)]),
  );
