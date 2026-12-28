/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beadSize } from "./bead-layout";

import type { Box, Layout, Point } from "./layout";
import type { MapSize } from "./use-map-canvas";

/**
 * The places of the beads by the ids of the nodes, once the user dragged one of them. They are in the area of the bead
 * rather than on the map, so that a bead goes with its frame when a change in the cluster moves the frame.
 */
export type MovedBeads = ReadonlyMap<string, Point>;

export const noMovedBeads: MovedBeads = new Map();

/** A bead stays in its frame, as outside it the bead would read as a part of another group. */
const keepIn = (area: Box, { x, y }: Point): Point => ({
  x: Math.max(0, Math.min(x, area.width - beadSize.width)),
  y: Math.max(0, Math.min(y, area.height - beadSize.height)),
});

/** Without frames, a bead can go anywhere on a map of the size. */
const areaOf = ({ areas, isOpen }: Layout, id: string, map: MapSize): Box | undefined => {
  const area = areas.get(id);

  return area && isOpen ? { ...area, width: map.width - 2 * area.x, height: map.height - 2 * area.y } : area;
};

/**
 * Moves a bead to a position on the map. The others of its area keep their places from then on, as a new layout after
 * a change in the cluster would leave the moved bead far from what it is connected with.
 */
export const moveBead = (
  moved: MovedBeads,
  layout: Layout,
  { id, position, map }: { id: string; position: Point; map: MapSize },
): MovedBeads => {
  const area = areaOf(layout, id, map);

  if (!area) return moved;

  const placeOf = ({ x, y }: Point) => ({ x: x - area.x, y: y - area.y });
  const others = [...layout.positions].filter(([other]) => layout.areas.get(other) === layout.areas.get(id));

  return new Map([
    ...others.map(([other, point]) => [other, placeOf(point)] as const),
    ...moved,
    [id, keepIn(area, placeOf(position))],
  ]);
};

export interface PlacedBeads extends MapSize {
  readonly positions: ReadonlyMap<string, Point>;
}

/** The positions of the moved beads that are on the map, and the size of the map with them. */
export const placeMovedBeads = (layout: Layout, moved: MovedBeads): PlacedBeads => {
  const positions = new Map<string, Point>();
  let { width, height } = layout;

  for (const [id, point] of moved) {
    // Without frames, the map grows with the bead: it was dragged into the free space of the canvas, which can be
    // smaller by now.
    const area = areaOf(layout, id, { width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY });

    if (!area) continue;

    const { x, y } = keepIn(area, point);

    positions.set(id, { x: area.x + x, y: area.y + y });

    if (layout.isOpen) {
      width = Math.max(width, 2 * area.x + x + beadSize.width);
      height = Math.max(height, 2 * area.y + y + beadSize.height);
    }
  }

  return { positions, width, height };
};

/** How near to an edge of the canvas a dragged bead scrolls it, in pixels. */
const edgeZone = 40;
/** In pixels per millisecond, at the edge and beyond it. */
const maxScrollSpeed = 0.9;

/**
 * How fast the canvas scrolls along an axis under a dragged bead. Both the pointer and the bead have to be near the
 * edge: a bead that stopped at the end of its frame would otherwise be left behind.
 */
export const scrollSpeedOf = (canvasSize: number, pointer: number, beadStart: number, beadEnd: number) => {
  const beforeStart = Math.min(1, (edgeZone - pointer) / edgeZone);
  const beyondEnd = Math.min(1, (pointer - canvasSize + edgeZone) / edgeZone);

  if (beforeStart > 0 && beadStart < edgeZone) return -beforeStart * maxScrollSpeed;
  if (beyondEnd > 0 && beadEnd > canvasSize - edgeZone) return beyondEnd * maxScrollSpeed;

  return 0;
};
