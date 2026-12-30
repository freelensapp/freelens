/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useRef, useState } from "react";
import { canvasMargin, type MapSize } from "./use-map-canvas";

import type { Layout, Point } from "./layout";
import type { PlacedBeads } from "./moved-beads";

/** Where a map goes to: to the frame of a namespace, to a place where it was before, or to its beginning. */
export type MapTarget =
  | { readonly namespace?: string }
  | { readonly place: Point }
  /**
   * An object goes under the pointer, which is at a point of the canvas, as near as the map can scroll. Without one, it
   * goes to the middle of the canvas.
   */
  | { readonly objectId: string; readonly pointer?: Point };

interface MapTargetParams {
  readonly canvas: HTMLDivElement | null;
  readonly layout: Layout;
  /** The layout is an earlier one, in which the target can have no place yet, or another one than it gets. */
  readonly isPlacing: boolean;
  /** Where the user dragged beads to. */
  readonly placed: PlacedBeads;
  readonly nodeSize: MapSize;
  readonly zoom: number;
  /** Changes when the user lets the map show something else, which begins at its beginning. */
  readonly contentKey: string;
}

/**
 * Moves a map to where the user sends it. A new target sends it there again. Only the user moves a map: with a change
 * in the cluster it would move away under the pointer.
 *
 * While a layout is on its way, an object or a frame is not reached yet: the map goes to where it is by now, if it is
 * anywhere, and to its place in the new layout, unless the user moves the map in the meantime.
 */
export const useMapTarget = ({ canvas, layout, isPlacing, placed, nodeSize, zoom, contentKey }: MapTargetParams) => {
  const [target, setTarget] = useState<MapTarget>({});
  const reached = useRef<{ target: MapTarget; contentKey: string; canvas: HTMLDivElement }>(undefined);
  const latest = useRef({ layout, placed, nodeSize, zoom });

  latest.current = { layout, placed, nodeSize, zoom };

  const frame = "namespace" in target ? target.namespace : undefined;
  const isFinal = !isPlacing || (!("objectId" in target) && frame === undefined);
  const hasPlace =
    isFinal ||
    ("objectId" in target ? layout.positions.has(target.objectId) : layout.groups.some(({ title }) => title === frame));

  useEffect(() => {
    if (!canvas) return;

    const isNew = reached.current?.target !== target;

    if (isNew ? !hasPlace : reached.current?.contentKey === contentKey && reached.current.canvas === canvas) return;

    /** The target of an earlier content can be anywhere on this one, except for the frame of a namespace. */
    const placeOf = (target: MapTarget, isNew: boolean): Point => {
      const { layout, placed, nodeSize, zoom } = latest.current;

      if ("place" in target) return isNew ? target.place : { x: 0, y: 0 };

      if ("objectId" in target) {
        // The canvas can be as low as the map, so it has its height only now.
        const { objectId, pointer = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 } } = target;
        const position = isNew ? (placed.positions.get(objectId) ?? layout.positions.get(objectId)) : undefined;

        if (!position) return { x: 0, y: 0 };

        return {
          x: canvasMargin + (position.x + nodeSize.width / 2) * zoom - pointer.x,
          y: canvasMargin + (position.y + nodeSize.height / 2) * zoom - pointer.y,
        };
      }

      const box = layout.groups.find(({ title }) => title === target.namespace);

      return { x: (box?.x ?? 0) * zoom, y: (box?.y ?? 0) * zoom };
    };

    // The canvas can scroll as far as the map needs only once that is rendered.
    const request = requestAnimationFrame(() => {
      const { x, y } = placeOf(target, isNew);

      if (isFinal || !isNew) reached.current = { target, contentKey, canvas };
      canvas.scrollTo(x, y);
    });

    return () => cancelAnimationFrame(request);
  }, [canvas, target, contentKey, hasPlace, isFinal]);

  useEffect(() => {
    if (!canvas || isFinal) return;

    const giveUp = () => {
      reached.current = { target, contentKey, canvas };
    };

    canvas.addEventListener("wheel", giveUp, { passive: true });
    canvas.addEventListener("pointerdown", giveUp);

    return () => {
      canvas.removeEventListener("wheel", giveUp);
      canvas.removeEventListener("pointerdown", giveUp);
    };
  }, [canvas, target, contentKey, isFinal]);

  return setTarget;
};
