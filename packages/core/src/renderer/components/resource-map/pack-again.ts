/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { Point } from "./layout";

/** What has a place on the map, or in a frame. */
export interface Packable {
  readonly width: number;
  readonly height: number;
  /** Nothing stands next to it. */
  readonly isAloneInRow?: boolean;
  /** Where it was before a change. */
  readonly at?: Point;
  /** The places of its beads, from its corner. Between those of two that were there before, only the beads count. */
  readonly beads?: readonly Point[];
}

export interface Packed {
  readonly offsets: readonly Point[];
  readonly width: number;
  readonly height: number;
}

/** The least distance between the beads of two blocks that were there before, on one of the axes. */
const [reachX, reachY] = [60, 40];
/** The nearest places on each axis that something looks at which has to make room. */
const mostTries = 24;

/**
 * Packs what changed into what was there before. What still has room stays, the largest first. What has none anymore
 * goes to the nearest place with room, and what is new to the first one from the top.
 */
export const packAgain = (items: readonly Packable[], space: Point, maxWidth: number): Packed => {
  const offsets: Point[] = [];
  const placed: { item: Packable; x: number; y: number; right: number; bottom: number }[] = [];
  const widthOf = (item: Packable) => (item.isAloneInRow ? Number.POSITIVE_INFINITY : item.width);
  const sizeOf = (item: Packable) => (item.isAloneInRow ? Number.POSITIVE_INFINITY : item.width * item.height);

  const isFree = (item: Packable, { x, y }: Point) =>
    placed.every((other) => {
      const isApart =
        x >= other.right + space.x ||
        other.x >= x + widthOf(item) + space.x ||
        y >= other.bottom + space.y ||
        other.y >= y + item.height + space.y;

      if (isApart) return true;

      const [own, others] = [item.beads, other.item.beads];

      if (!own || !others || !item.at || !other.item.at) return false;

      return own.every((a) =>
        others.every((b) => Math.abs(x + a.x - other.x - b.x) >= reachX || Math.abs(y + a.y - other.y - b.y) >= reachY),
      );
    });

  /** The places next to the others, and at the edges of the map. */
  const axesOf = (item: Packable, at?: Point) => {
    // In whole pixels, as the beads of a grid would otherwise have a column of their own each.
    const unique = (values: readonly number[]) => [...new Set(values)].filter((value) => value >= 0);
    const xs = unique([
      0,
      ...placed.map(({ right }) => Math.ceil(right + space.x)),
      ...(at ? [at.x, ...placed.map(({ x }) => Math.floor(x - space.x - item.width))] : []),
    ]).filter((x) => x === 0 || x + widthOf(item) <= maxWidth);
    const ys = unique([
      0,
      ...placed.map(({ bottom }) => Math.ceil(bottom + space.y)),
      ...(at ? [at.y, ...placed.map(({ y }) => Math.floor(y - space.y - item.height))] : []),
    ]);
    const nearest = (values: number[], to: number) => values.sort((a, b) => Math.abs(a - to) - Math.abs(b - to));

    return at
      ? { xs: nearest(xs, at.x).slice(0, mostTries), ys: nearest(ys, at.y).slice(0, mostTries) }
      : { xs: xs.sort((a, b) => a - b), ys: ys.sort((a, b) => a - b) };
  };
  const findPlace = (item: Packable): Point => {
    const { at } = item;

    if (at && isFree(item, at)) return at;

    const { xs, ys } = axesOf(item, at);
    const below = { x: 0, y: Math.max(0, ...placed.map(({ bottom }) => bottom + space.y)) };
    const places = ys.flatMap((y) => xs.map((x) => ({ x, y })));

    if (at) {
      const distanceTo = ({ x, y }: Point) => Math.hypot(x - at.x, y - at.y);

      places.sort((a, b) => distanceTo(a) - distanceTo(b));
    }

    return places.find((place) => isFree(item, place)) ?? below;
  };

  const order = [...items.entries()].sort(
    ([, a], [, b]) => Number(!a.at) - Number(!b.at) || (a.at ? sizeOf(b) - sizeOf(a) || 0 : 0),
  );

  for (const [index, item] of order) {
    const { x, y } = findPlace(item);

    offsets[index] = { x, y };
    placed.push({ item, x, y, right: x + widthOf(item), bottom: y + item.height });
  }

  return {
    offsets,
    width: Math.max(...items.map(({ width }, index) => offsets[index].x + width)),
    height: Math.max(...items.map(({ height }, index) => offsets[index].y + height)),
  };
};
