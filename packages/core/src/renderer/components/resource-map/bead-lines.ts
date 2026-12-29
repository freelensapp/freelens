/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beadClearance, beadSize } from "./bead-layout";

import type { Layout, Point } from "./layout";
import type { GraphView } from "./select-view";

/**
 * The ways of the lines between beads. Each of them is a string between the middles of its two beads, pulled tight:
 * straight where nothing is in its way, and else in a wide bend around the beads that are. Lines that go around the same
 * bead lie next to each other, in the order in which they cross each other least.
 */

/** The middle of a bead, from the corner of the box of the bead and its name. */
const beadMiddle: Point = { x: beadSize.width / 2, y: 16 };

/** What a line that goes around beads keeps from them. Where it is drawn in a wider bend, it comes `cut` nearer. */
const cut = 1.9;
const clearance = beadClearance + 2;
/** How far from the middle of a bead the first line goes around it. */
const firstRing = clearance + 2;
/** The space between the lines around a bead, and the most room that they take on one side of it. */
const ringSpace = 5;
const mostRoom = 44;
/** Lines that pass a bead within this angle are on the same side of it. */
const sameSide = Math.PI / 3;
/** The beads that are this near can be in the way of what goes around a bead. */
const neighbourhood = 160;
/** The widest bend. */
const widestBend = 400;
/** What is bad about a way besides its length, in pixels: each bend, each radian of it, and each name under it. */
const costs = { bend: 12, radian: 24, name: 16 };
/** The middle of the name of a bead below that of the bead, and about the width of a letter. */
const nameBelow = 26;
const letterWidth = 4.6;
/** The search for a way gives up after as many bends. */
const mostSteps = 400;
/** How often the lines around the beads are put in order. With each time, they fit better to each other. */
const orderings = 2;
const squareSize = 64;

/** A bead that lines end at and go around, as plain data that a worker can take. */
export interface LineBead {
  readonly id: string;
  /** The middle of the bead. */
  readonly x: number;
  readonly y: number;
  /** The number of letters of its name. */
  readonly letters: number;
}

export interface BeadLine {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  /** It leads from one frame to another. Such a line does not make room for one that stays in its frame. */
  readonly isBetweenFrames?: boolean;
}

/** The lines that have something in their way, and all the beads of the map. Without such lines, there are no beads. */
export interface LinesToLead {
  readonly key: string;
  readonly beads: readonly LineBead[];
  readonly lines: readonly BeadLine[];
}

export interface LedLine {
  readonly path: string;
  /** The middles of its two beads. The path is of no use anymore when one of them has moved. */
  readonly from: Point;
  readonly to: Point;
}

/** The lines that go around beads, by the ids of the edges. The other ones are straight. */
export type LedLines = ReadonlyMap<string, LedLine>;

export const noLedLines: LedLines = new Map();

/** A bead that a line goes around, or ends at with a radius of 0. */
interface Bend {
  readonly bead: number;
  /** The way along the line turns to larger angles (1) or to smaller ones (-1). */
  readonly side: 1 | -1;
  readonly radius: number;
}

/** A straight part of a line, between two bends. */
interface Part {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** The direction. */
  readonly ux: number;
  readonly uy: number;
  readonly length: number;
}

interface Way {
  /** The bends, and the parts before, between and after them. */
  readonly bends: readonly Bend[];
  readonly parts: readonly Part[];
}

interface Line {
  readonly id: string;
  readonly from: number;
  readonly to: number;
  readonly isBetweenFrames?: boolean;
  way: Way;
}

/** A line where it goes around a bead. */
interface Visit {
  readonly line: Line;
  readonly index: number;
  /** The side of the bead that it is on. */
  readonly angle: number;
}

/** The lines that go around a bead on the same side of it. */
interface Strand {
  readonly angle: number;
  readonly visits: readonly Visit[];
  /** The room that they share. */
  room: number;
}

/** A place in the search for a way: a bend, and how the line gets to it. */
interface Step {
  readonly bend: Bend;
  readonly part: Part;
  readonly before?: Step;
  readonly cost: number;
  /** The least cost of a whole way from here. */
  readonly estimate: number;
}

const fullTurn = 2 * Math.PI;
const endAt = (bead: number): Bend => ({ bead, side: 1, radius: 0 });

const angleBetween = (a: number, b: number) => {
  const angle = Math.abs(a - b) % fullTurn;

  return Math.min(angle, fullTurn - angle);
};

/** How far a line turns between two parts. More than half a turn means that it does not touch the bead there. */
const turnOf = (side: number, from: Part, to: Part) => {
  const turn = side * Math.atan2(from.ux * to.uy - from.uy * to.ux, from.ux * to.ux + from.uy * to.uy);

  // A line that goes straight on is not exactly straight.
  return turn < -1e-6 ? turn + fullTurn : Math.max(0, turn);
};

/** The open steps of a search, of which the one with the least estimate comes first. */
class StepQueue {
  private readonly steps: Step[] = [];

  push(step: Step) {
    const { steps } = this;
    let index = steps.length;

    while (index > 0) {
      const parent = (index - 1) >> 1;

      if (steps[parent].estimate <= step.estimate) break;
      steps[index] = steps[parent];
      index = parent;
    }
    steps[index] = step;
  }

  pop(): Step | undefined {
    const { steps } = this;
    const first = steps[0];
    const last = steps.pop();

    if (!last || steps.length === 0) return first;

    let index = 0;

    for (let child = 1; child < steps.length; child = 2 * index + 1) {
      if (child + 1 < steps.length && steps[child + 1].estimate < steps[child].estimate) child++;
      if (steps[child].estimate >= last.estimate) break;
      steps[index] = steps[child];
      index = child;
    }
    steps[index] = last;

    return first;
  }
}

/** The beads of a map, among which lines find their ways. The indexes of the beads are those of the list. */
class BeadField {
  private readonly indexes: ReadonlyMap<string, number>;
  private readonly count: number;
  private readonly xs: Float64Array;
  private readonly ys: Float64Array;
  /** Half the width of each name. */
  private readonly names: Float64Array;
  /** What the line that is being led keeps from each bead. */
  private readonly clearances: Float64Array;
  /** The beads in each square of the map, by columns, so that a line only looks at those next to it. */
  private readonly squares: readonly number[][];
  private readonly left: number;
  private readonly top: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly neighbours: (readonly number[])[] = [];
  private readonly found: number[] = [];

  constructor(beads: readonly LineBead[]) {
    this.count = beads.length;
    this.indexes = new Map(beads.map(({ id }, index) => [id, index]));
    this.xs = Float64Array.from(beads, ({ x }) => x);
    this.ys = Float64Array.from(beads, ({ y }) => y);
    this.names = Float64Array.from(beads, ({ letters }) => Math.min(beadSize.width, letters * letterWidth) / 2);
    this.clearances = new Float64Array(beads.length).fill(clearance);
    this.left = Math.min(...this.xs);
    this.top = Math.min(...this.ys);
    this.columns = Math.floor((Math.max(...this.xs) - this.left) / squareSize) + 1;
    this.rows = Math.floor((Math.max(...this.ys) - this.top) / squareSize) + 1;
    this.squares = Array.from({ length: this.columns * this.rows }, () => []);

    for (let bead = 0; bead < this.count; bead++) {
      const column = Math.floor((this.xs[bead] - this.left) / squareSize);
      const row = Math.floor((this.ys[bead] - this.top) / squareSize);

      this.squares[column * this.rows + row].push(bead);
    }
  }

  /** The two beads of a line that has something in its way. */
  blockedEndsOf({ source, target }: BeadLine): Pick<Line, "from" | "to"> | undefined {
    const [from, to] = [this.indexes.get(source), this.indexes.get(target)];

    return from === undefined || to === undefined || this.isStraight(from, to) ? undefined : { from, to };
  }

  middleOf(bead: number): Point {
    return { x: this.xs[bead], y: this.ys[bead] };
  }

  /** `Math.hypot` is slower, and this is asked for very often. */
  distanceOf(a: number, b: number) {
    const dx = this.xs[a] - this.xs[b];
    const dy = this.ys[a] - this.ys[b];

    return Math.sqrt(dx * dx + dy * dy);
  }

  /** The beads near a straight part, and some that are further from it than the reach. The next call overwrites them. */
  private near({ x1, y1, x2, y2 }: Pick<Part, "x1" | "y1" | "x2" | "y2">, reach: number): readonly number[] {
    const { squares, columns, rows, left, top, found } = this;
    const [fromX, toX] = x1 < x2 ? [x1, x2] : [x2, x1];
    const slope = toX - fromX < 1e-6 ? undefined : (y2 - y1) / (x2 - x1);
    const lastColumn = Math.min(columns - 1, Math.floor((toX + reach - left) / squareSize));

    found.length = 0;

    for (let column = Math.max(0, Math.floor((fromX - reach - left) / squareSize)); column <= lastColumn; column++) {
      const start = left + column * squareSize;
      // The piece of the line that the beads of the column can be near to.
      const [a, b] =
        slope === undefined
          ? [y1, y2]
          : [
              y1 + slope * (Math.max(fromX, start - reach) - x1),
              y1 + slope * (Math.min(toX, start + squareSize + reach) - x1),
            ];
      const lastRow = Math.min(rows - 1, Math.floor((Math.max(a, b) + reach - top) / squareSize));

      for (let row = Math.max(0, Math.floor((Math.min(a, b) - reach - top) / squareSize)); row <= lastRow; row++) {
        for (const bead of squares[column * rows + row]) found.push(bead);
      }
    }

    return found;
  }

  private neighboursOf(bead: number): readonly number[] {
    const { x, y } = this.middleOf(bead);

    this.neighbours[bead] ??= this.near({ x1: x, y1: y, x2: x, y2: y }, neighbourhood).filter(
      (other) => other !== bead && this.distanceOf(bead, other) < neighbourhood,
    );

    return this.neighbours[bead];
  }

  /** The straight part from one bend to the next one. There is none between bends that lie in each other. */
  private partBetween(from: Bend, to: Bend): Part | undefined {
    const { xs, ys } = this;
    const dx = xs[to.bead] - xs[from.bead];
    const dy = ys[to.bead] - ys[from.bead];
    const square = dx * dx + dy * dy;
    const [fromRadius, toRadius] = [from.side * from.radius, to.side * to.radius];
    const aside = toRadius - fromRadius;

    if (square <= aside * aside) return undefined;

    const length = Math.sqrt(square - aside * aside);
    const ux = (length * dx + aside * dy) / square;
    const uy = (length * dy - aside * dx) / square;

    return {
      x1: xs[from.bead] + fromRadius * uy,
      y1: ys[from.bead] - fromRadius * ux,
      x2: xs[to.bead] + toRadius * uy,
      y2: ys[to.bead] - toRadius * ux,
      ux,
      uy,
      length,
    };
  }

  /** The first bead that a straight part runs through and that the line does not end at, or -1. */
  private blockerOf(part: Part, from: number, to: number) {
    const { xs, ys, clearances } = this;
    const { x1, y1, ux, uy, length } = part;
    let first = -1;
    let least = Number.POSITIVE_INFINITY;

    for (const bead of this.near(part, clearance)) {
      if (bead === from || bead === to) continue;

      const px = xs[bead] - x1;
      const py = ys[bead] - y1;
      const aside = ux * py - uy * px;
      const along = px * ux + py * uy;
      const beyond = along < 0 ? along : along > length ? along - length : 0;
      const reach = clearances[bead] - 0.01;

      if (along < least && aside * aside + beyond * beyond < reach * reach) {
        first = bead;
        least = along;
      }
    }

    return first;
  }

  /** How many names a straight part strikes through. */
  private namesUnder(part: Part, from: number, to: number) {
    const { xs, ys, names } = this;
    const { x1, y1, ux, uy, length } = part;
    let count = 0;

    for (const bead of this.near(part, beadSize.width / 2)) {
      if (bead === from || bead === to) continue;

      const px = xs[bead] - x1;
      const py = ys[bead] + nameBelow - y1;
      // Where the line is as high as the name. One that is nearly level is nearest to it below the bead.
      const along = Math.max(0, Math.min(length, Math.abs(uy) > 0.2 ? py / uy : px * ux + py * uy));

      if (Math.abs(along * uy - py) < 8 && Math.abs(along * ux - px) < names[bead]) count++;
    }

    return count;
  }

  /** A bead that a bend runs through, or undefined. Where it starts and ends, the straight parts tell. */
  private blockerOfBend({ bead, side, radius }: Bend, before: Part, after: Part, from: number, to: number) {
    const { xs, ys, clearances } = this;
    const turn = turnOf(side, before, after);
    const start = Math.atan2(before.y2 - ys[bead], before.x2 - xs[bead]);

    return this.neighboursOf(bead).find((other) => {
      if (other === from || other === to) return false;
      if (Math.abs(this.distanceOf(bead, other) - radius) >= clearances[other]) return false;

      const angle = side * (Math.atan2(ys[other] - ys[bead], xs[other] - xs[bead]) - start);

      return ((angle % fullTurn) + fullTurn) % fullTurn < turn;
    });
  }

  /** Lets a line come as near as it has to to the beads that stand at one of its ends. */
  private withClearances<T>(from: number, to: number, lead: () => T): T {
    const { clearances } = this;
    const beside = [from, to].flatMap((end) =>
      this.neighboursOf(end).filter((bead) => this.distanceOf(bead, end) < firstRing + 1),
    );

    for (const bead of beside) clearances[bead] = Math.min(clearance, this.radiusBeside(bead, from, to));

    const result = lead();

    for (const bead of beside) clearances[bead] = clearance;

    return result;
  }

  /** The radius of a first bend, which has to leave the ends of the line outside. */
  private radiusBeside(bead: number, from: number, to: number) {
    return Math.max(0, Math.min(firstRing, this.distanceOf(bead, from) - 1, this.distanceOf(bead, to) - 1));
  }

  /** The way of a line along its bends, or none when they do not make one. */
  private wayAlong(from: number, bends: readonly Bend[], to: number): Way | undefined {
    const stops = [endAt(from), ...bends, endAt(to)];
    const parts: Part[] = [];

    for (let index = 1; index < stops.length; index++) {
      const part = this.partBetween(stops[index - 1], stops[index]);

      if (!part) return undefined;
      parts.push(part);
    }

    return { bends, parts };
  }

  private isStraight(from: number, to: number) {
    const part = this.partBetween(endAt(from), endAt(to));

    return part !== undefined && this.isFree(part, from, to);
  }

  /** What is in the way of a straight line is only what comes nearer to it than a line may. */
  private isFree(part: Part, from: number, to: number) {
    const { xs, ys } = this;
    const { x1, y1, ux, uy, length } = part;

    return this.near(part, beadClearance).every((bead) => {
      if (bead === from || bead === to) return true;

      const px = xs[bead] - x1;
      const py = ys[bead] - y1;
      const along = Math.max(0, Math.min(length, px * ux + py * uy));

      return Math.hypot(px - along * ux, py - along * uy) >= beadClearance;
    });
  }

  /**
   * The best way around the beads, if there is any. The search goes on only from the best way to each bend, which can be
   * a dead end between beads that the user put close to each other. From the other end it is not.
   */
  findWay(from: number, to: number): Way | undefined {
    const found = this.search(from, to);

    if (found) return found;

    const bends = this.search(to, from)?.bends.map((bend): Bend => ({ ...bend, side: bend.side > 0 ? -1 : 1 }));

    return bends && this.wayAlong(from, bends.reverse(), to);
  }

  private search(from: number, to: number): Way | undefined {
    return this.withClearances(from, to, () => {
      const { x, y } = this.middleOf(to);
      const end = endAt(to);
      const queue = new StepQueue();
      const least = new Map<number, number>();
      /** Goes on from a bend to the end, or to the beads that are in the way there. */
      const goOn = (bend: Bend, before?: Step) => {
        const seen = new Set<number>();
        const next = [end];

        // It grows while it is walked.
        for (const to of next) {
          const part = this.partBetween(bend, to);

          if (!part) continue;

          const turn = before ? turnOf(bend.side, before.part, part) : 0;
          let blocker = this.blockerOf(part, from, end.bead);

          if (blocker < 0) {
            if (turn > Math.PI) continue;
            if (before) blocker = this.blockerOfBend(bend, before.part, part, from, end.bead) ?? -1;
          }

          if (blocker >= 0) {
            if (seen.has(blocker)) continue;

            const radius = this.radiusBeside(blocker, from, end.bead);

            seen.add(blocker);
            for (const side of [1, -1] as const) {
              if (blocker !== bend.bead || side !== bend.side) next.push({ bead: blocker, side, radius });
            }
            continue;
          }

          const key = to === end ? 0 : to.side * (to.bead + 1);
          const cost =
            (before?.cost ?? 0) +
            turn * (bend.radius + costs.radian) +
            part.length +
            this.namesUnder(part, from, end.bead) * costs.name +
            (to === end ? 0 : costs.bend);

          if (cost >= (least.get(key) ?? Number.POSITIVE_INFINITY)) continue;

          least.set(key, cost);
          queue.push({ bend: to, part, before, cost, estimate: cost + Math.hypot(x - part.x2, y - part.y2) });
        }
      };

      goOn(endAt(from));

      for (let count = 0; count < mostSteps; count++) {
        const step = queue.pop();

        if (!step) return undefined;

        if (step.bend === end) {
          const bends: Bend[] = [];

          for (let { before } = step; before; { before } = before) bends.unshift(before.bend);

          return this.wayAlong(from, bends, to);
        }

        goOn(step.bend, step);
      }

      return undefined;
    });
  }

  /** The room between the first lines around two beads. */
  private roomBetween(bead: number, other: number) {
    return Math.max(0, this.distanceOf(bead, other) - 2 * firstRing);
  }

  /** The lines around each bead, by the side of it that they are on. */
  private strandsOf(lines: readonly Line[]): Strand[][] {
    const { xs, ys } = this;
    const visits = Array.from({ length: this.count }, (): Visit[] => []);

    for (const line of lines) {
      const { bends, parts } = line.way;

      bends.forEach(({ bead }, index) => {
        const [before, after] = [parts[index], parts[index + 1]];
        const angle = Math.atan2((before.y2 + after.y1) / 2 - ys[bead], (before.x2 + after.x1) / 2 - xs[bead]);

        visits[bead].push({ line, index, angle });
      });
    }

    return visits.map((all) => {
      let waiting = all.sort((a, b) => a.angle - b.angle);
      const strands: Strand[] = [];

      while (waiting.length > 0) {
        const [{ angle }] = waiting;
        const { own = [], others = [] } = Object.groupBy(waiting, (visit) =>
          angleBetween(visit.angle, angle) < sameSide ? "own" : "others",
        );

        strands.push({ angle, visits: own, room: Math.min(own.length * ringSpace, mostRoom) });
        waiting = others;
      }

      return strands;
    });
  }

  /** Lets the strands take only the room that there is between the beads. */
  private shareRoom(lines: readonly Line[], strands: readonly (readonly Strand[])[]) {
    const { xs, ys } = this;
    const strandsOf = new Map(lines.map((line): [Line, Strand[]] => [line, []]));

    strands.forEach((own, bead) => {
      for (const strand of own) {
        const { angle, visits } = strand;

        for (const { line, index } of visits) (strandsOf.get(line) as Strand[])[index] = strand;

        for (const other of this.neighboursOf(bead)) {
          const towards = Math.atan2(ys[other] - ys[bead], xs[other] - xs[bead]);

          if (angleBetween(towards, angle) > sameSide) continue;

          const facing = strands[other].find((strand) => angleBetween(strand.angle, towards + Math.PI) < sameSide);
          const share = visits.length / (visits.length + (facing?.visits.length ?? 0));

          strand.room = Math.min(strand.room, this.roomBetween(bead, other) * share);
        }
      }
    });

    for (const [{ from, to, way }, own] of strandsOf) {
      own.forEach((strand, index) => {
        const bend = way.bends[index];
        const next = way.bends[index + 1];

        // The line has to get from its ends to around the bead.
        if (index === 0) strand.room = Math.min(strand.room, this.roomBetween(bend.bead, from) / 2);
        if (!next) strand.room = Math.min(strand.room, this.roomBetween(bend.bead, to) / 2);
        if (!next || next.side === bend.side) return;

        // It goes through between the two beads.
        const after = own[index + 1];
        const share = this.roomBetween(bend.bead, next.bead) / (strand.room + after.room || 1);

        if (share < 1) {
          strand.room *= share;
          after.room *= share;
        }
      });
    }
  }

  /** Puts the lines that go around the same beads next to each other, and further out than those that stay. */
  spread(lines: readonly Line[], staying: readonly Line[] = []) {
    const all = [...staying, ...lines];
    const strands = this.strandsOf(all);
    const radii = new Map(lines.map((line) => [line, line.way.bends.map(({ radius }) => radius)]));

    this.shareRoom(all, strands);

    for (const { visits, room } of strands.flat()) {
      if (visits.length < 2) continue;

      const space = room / visits.length;
      const { free = [], fixed = [] } = Object.groupBy(visits, ({ line }) => (radii.has(line) ? "free" : "fixed"));
      const first = Math.max(firstRing, ...fixed.map(({ line, index }) => line.way.bends[index].radius + space));

      free
        .map((visit) => ({ visit, rank: free.reduce((sum, other) => sum + Math.sign(orderOf(visit, other)), 0) }))
        .sort((a, b) => a.rank - b.rank)
        .forEach(({ visit: { line, index } }, place) => {
          const own = radii.get(line) as number[];

          // One that is nearer has to be, as the line ends next to the bead.
          if (own[index] >= firstRing) own[index] = first + place * space;
        });
    }

    for (const line of lines) {
      const own = radii.get(line) as number[];
      const bends = line.way.bends.map((bend, index) => ({ ...bend, radius: own[index] }));

      // It stays where it was when there is no room for it further away.
      line.way = this.withClearances(line.from, line.to, () => this.tighten(line.from, bends, line.to)) ?? line.way;
    }
  }

  /** Pulls a line tight again after its bends got wider: it can leave some beads by that, and come to others. */
  private tighten(from: number, wide: readonly Bend[], to: number): Way | undefined {
    const { xs, ys } = this;
    const bends = [...wide];

    for (let step = 0; step < 2 * wide.length + 6; step++) {
      const way = this.wayAlong(from, [...bends], to);

      if (!way) return undefined;

      const { parts } = way;
      const left = bends.findIndex(({ side }, index) => turnOf(side, parts[index], parts[index + 1]) > Math.PI);

      if (left >= 0) {
        bends.splice(left, 1);
        continue;
      }

      const blockers = parts.map((part) => this.blockerOf(part, from, to));
      const index = blockers.findIndex((bead) => bead >= 0);

      if (index < 0) {
        const isBlocked = bends.some(
          (bend, index) => this.blockerOfBend(bend, parts[index], parts[index + 1], from, to) !== undefined,
        );

        return isBlocked ? undefined : way;
      }

      const bead = blockers[index];
      const { x1, y1, ux, uy } = parts[index];

      if (bends.some((bend) => bend.bead === bead)) return undefined;

      bends.splice(index, 0, {
        bead,
        side: ux * (ys[bead] - y1) > uy * (xs[bead] - x1) ? 1 : -1,
        radius: this.radiusBeside(bead, from, to),
      });
    }

    return undefined;
  }
}

/**
 * Follows two lines from a bead that both go around, for as long as they go around the same ones, and tells to which
 * side the first one leaves the second. The second one can lead the other way.
 */
const partingOf = (a: Visit, b: Visit, step: 1 | -1, isOpposite: boolean) => {
  const [one, two] = [a.line, b.line];
  const stepOfTwo = isOpposite ? -step : step;
  let [i, j] = [a.index, b.index];

  while (true) {
    const [next, nextOfTwo] = [one.way.bends[i + step], two.way.bends[j + stepOfTwo]];

    if (!next && !nextOfTwo && (step > 0 ? one.to : one.from) === (stepOfTwo > 0 ? two.to : two.from)) return 0;
    if (!next || !nextOfTwo || next.bead !== nextOfTwo.bead) break;
    if ((next.side === nextOfTwo.side) === isOpposite) break;
    i += step;
    j += stepOfTwo;
  }

  const [part, partOfTwo] = [one.way.parts[step > 0 ? i + 1 : i], two.way.parts[stepOfTwo > 0 ? j + 1 : j]];

  return (isOpposite ? -1 : 1) * (part.uy * partOfTwo.ux - part.ux * partOfTwo.uy);
};

/** Below 0 when the first line has to be nearer to the bead than the second, or the two would cross for nothing. */
const orderOf = (a: Visit, b: Visit) => {
  if (a === b) return 0;

  const { side } = a.line.way.bends[a.index];
  const isOpposite = b.line.way.bends[b.index].side !== side;

  return side * (partingOf(a, b, -1, isOpposite) - partingOf(a, b, 1, isOpposite));
};

/**
 * The path of a line. Its bends are drawn wider than those of a string would be, as they are easier to follow then. That
 * takes the line only a little nearer to the bead, when it does not turn much there.
 */
const pathOf = ({ bends, parts }: Way) => {
  let path = "";

  parts.forEach(({ x1, y1, x2, y2 }, index) => {
    if (index === 0) path += `M${x1},${y1}`;

    const bend = bends[index];

    if (!bend) {
      path += `L${x2},${y2}`;

      return;
    }

    const [before, after] = [parts[index], parts[index + 1]];
    const half = turnOf(bend.side, before, after) / 2;

    if (half < 0.001) return;

    const longest = 0.45 * Math.min(before.length, after.length);
    const wider = Math.max(
      0,
      Math.min(
        Math.min(cut, bend.radius - beadClearance) / (1 / Math.cos(half) - 1),
        longest / Math.tan(half),
        widestBend - bend.radius,
      ),
    );
    const early = wider * Math.tan(half);
    const radius = bend.radius + wider;

    path += `L${before.x2 - early * before.ux},${before.y2 - early * before.uy}`;
    path += `A${radius},${radius} 0 0 ${bend.side > 0 ? 1 : 0} ${after.x1 + early * after.ux},${after.y1 + early * after.uy}`;
  });

  return path;
};

/**
 * Leads the lines around the beads that are in their ways. The same places always give the same lines. A line for which
 * there is no way is left out, and stays straight as those with nothing in their way.
 */
export const leadLines = ({ beads, lines }: Pick<LinesToLead, "beads" | "lines">): LedLines => {
  if (lines.length === 0) return noLedLines;

  // The order of the objects is that in which the cluster lists them.
  const field = new BeadField([...beads].sort((a, b) => (a.id < b.id ? -1 : 1)));
  const led = [...lines]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .flatMap((line): Line[] => {
      const ends = field.blockedEndsOf(line);
      const way = ends && field.findWay(ends.from, ends.to);

      return way ? [{ id: line.id, ...ends, isBetweenFrames: line.isBetweenFrames, way }] : [];
    });
  const { between = [], others = [] } = Object.groupBy(led, (line) => (line.isBetweenFrames ? "between" : "others"));

  for (let count = 0; count < orderings; count++) field.spread(between);
  for (let count = 0; count < orderings; count++) field.spread(others, between);

  return new Map(
    led.map(({ id, from, to, way }) => [id, { path: pathOf(way), from: field.middleOf(from), to: field.middleOf(to) }]),
  );
};

/** The middle of the bead whose box is at a position. */
export const middleOf = ({ x, y }: Point): Point => ({ x: x + beadMiddle.x, y: y + beadMiddle.y });

/**
 * What there is to lead on a map of beads. To find that out takes a millisecond also for a large map, so that one where
 * every line is clear needs no more than that.
 *
 * @param positions the places of beads that are not where the layout has them
 */
export const linesToLead = (
  { nodes, edges }: Pick<GraphView, "nodes" | "edges">,
  { frames, positions: laidOut }: Pick<Layout, "frames" | "positions">,
  positions?: ReadonlyMap<string, Point>,
): LinesToLead => {
  const beads = nodes.flatMap(({ id, label }): LineBead[] => {
    const position = positions?.get(id) ?? laidOut.get(id);

    return position ? [{ id, ...middleOf(position), letters: label.length }] : [];
  });
  const field = beads.length > 0 ? new BeadField(beads) : undefined;
  const lines = edges
    .map(
      ({ id, source, target }): BeadLine => ({
        id,
        source,
        target,
        isBetweenFrames: frames.get(source) !== frames.get(target),
      }),
    )
    .filter((line) => field?.blockedEndsOf(line));

  return { key: "lines", lines, beads: lines.length > 0 ? beads : [] };
};

/** The most lines that can be led at once, in up to 10 milliseconds, or a few times as many when it runs first. */
const quickLines = 60;

export const isQuickToLead = ({ lines }: Pick<LinesToLead, "lines">) => lines.length <= quickLines;
