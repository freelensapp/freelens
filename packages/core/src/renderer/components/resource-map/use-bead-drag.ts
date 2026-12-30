/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { beadSize } from "./bead-layout";
import { type MovedBeads, moveBead, type PlacedBeads, scrollSpeedOf } from "./moved-beads";
import { canvasMargin } from "./use-map-canvas";

import type { OnNodeDrag, OnNodesChange } from "@xyflow/react";

import type { Layout, Point } from "./layout";

export interface BeadDragParams {
  readonly canvas: HTMLDivElement | null;
  readonly zoom: number;
  readonly layout: Layout;
  readonly placed: PlacedBeads;
  readonly onStart: () => void;
  readonly onMove: (change: (moved: MovedBeads) => MovedBeads) => void;
}

interface Drag {
  readonly id: string;
  /** Where the canvas was scrolled to when the drag began. */
  readonly scroll: Point;
  /** The position of the bead as React Flow has it, which does not know that the canvas can scroll. */
  position: Point;
  pointer: Point;
  frame: number;
}

const pointerOf = (event: MouseEvent | TouchEvent): Point => {
  const { clientX: x, clientY: y } = "clientX" in event ? event : event.changedTouches[0];

  return { x, y };
};

/** Lets the user drag a bead, and scrolls the canvas while the bead is held at its edge. */
export const useBeadDrag = (params: BeadDragParams) => {
  const latest = useRef(params);
  const current = useRef<Drag>(undefined);
  const [draggedId, setDraggedId] = useState<string>();

  latest.current = params;

  const place = useCallback(() => {
    const { canvas, zoom, layout, placed, onMove } = latest.current;
    const drag = current.current;

    if (!canvas || !drag) return;

    const { id, scroll } = drag;
    const position = {
      x: drag.position.x + (canvas.scrollLeft - scroll.x) / zoom,
      y: drag.position.y + (canvas.scrollTop - scroll.y) / zoom,
    };
    const map = {
      width: Math.max(placed.width, (canvas.clientWidth - 2 * canvasMargin) / zoom),
      height: Math.max(placed.height, (canvas.clientHeight - 2 * canvasMargin) / zoom),
    };

    onMove((moved) => moveBead(moved, layout, { id, position, map }));
  }, []);

  /** Every scroll places the bead again. */
  const scrollAtEdge = (elapsed: number) => {
    const { canvas, zoom, placed } = latest.current;
    const drag = current.current;
    const bead = drag && placed.positions.get(drag.id);

    if (!canvas || !drag || !bead) return;

    const { left, top } = canvas.getBoundingClientRect();
    const x = canvasMargin + bead.x * zoom - canvas.scrollLeft;
    const y = canvasMargin + bead.y * zoom - canvas.scrollTop;

    canvas.scrollBy(
      elapsed * scrollSpeedOf(canvas.clientWidth, drag.pointer.x - left, x, x + beadSize.width * zoom),
      elapsed * scrollSpeedOf(canvas.clientHeight, drag.pointer.y - top, y, y + beadSize.height * zoom),
    );
  };

  const stop = useCallback(() => {
    if (current.current) cancelAnimationFrame(current.current.frame);
    current.current = undefined;
    setDraggedId(undefined);
  }, []);

  useEffect(() => stop, [stop]);

  // React Flow does not tell when it gives up a drag because the node is gone.
  useEffect(() => {
    if (current.current && !params.layout.positions.has(current.current.id)) stop();
  }, [params.layout, stop]);

  const onNodeDragStart: OnNodeDrag = useCallback((event, { id, position }) => {
    const { canvas, onStart } = latest.current;
    let before = performance.now();
    const onFrame = (now: number) => {
      if (!current.current) return;

      scrollAtEdge(Math.min(50, Math.max(0, now - before)));
      before = now;
      current.current.frame = requestAnimationFrame(onFrame);
    };

    stop();
    onStart();
    setDraggedId(id);
    current.current = {
      id,
      scroll: { x: canvas?.scrollLeft ?? 0, y: canvas?.scrollTop ?? 0 },
      position,
      pointer: pointerOf(event),
      frame: requestAnimationFrame(onFrame),
    };
  }, []);

  const onNodeDrag: OnNodeDrag = useCallback((event) => {
    if (current.current) current.current.pointer = pointerOf(event);
  }, []);

  const onNodesChange: OnNodesChange = useCallback((changes) => {
    for (const change of changes) {
      if (change.type !== "position" || !change.position || change.id !== current.current?.id) continue;

      current.current.position = change.position;
      place();
    }
  }, []);

  return {
    /** The id of the bead that the user holds. */
    draggedId,
    onNodesChange,
    onNodeDragStart,
    onNodeDrag,
    onNodeDragStop: stop,
    onScroll: place,
  };
};
