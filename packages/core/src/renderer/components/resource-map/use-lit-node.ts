/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useMemo, useState } from "react";

import type { FocusEvent, PointerEvent } from "react";

const nodeIdOf = (target: EventTarget) =>
  (target as Element).closest<HTMLElement>(".react-flow__node:not(.react-flow__node-frame)")?.dataset.id;

/**
 * The node whose lines stand out: the one under the pointer, or else the one that has the focus, as after a click.
 *
 * The handlers are for all of the canvas. Those of React Flow would make the frames take the pointer too, and the canvas
 * could not be dragged there.
 */
export const useLitNode = (canvas: HTMLDivElement | null) => {
  const [hoveredId, setHoveredId] = useState<string>();
  const [focusedId, setFocusedId] = useState<string>();
  const handlers = useMemo(
    () => ({
      onPointerOver: ({ target }: PointerEvent) => setHoveredId(nodeIdOf(target)),
      onPointerLeave: () => setHoveredId(undefined),
      onFocus: ({ target }: FocusEvent) => setFocusedId(nodeIdOf(target)),
      onBlur: () => setFocusedId(undefined),
    }),
    [],
  );

  // A map without any places yet has no canvas, so the node that was clicked to get there lost the focus with it.
  useEffect(() => {
    if (!canvas || focusedId === undefined) return;

    // The nodes come after the canvas.
    const request = requestAnimationFrame(() => {
      const nodes = [...canvas.querySelectorAll<HTMLElement>(".react-flow__node")];

      if (document.activeElement !== document.body) return;

      nodes
        .find(({ dataset }) => dataset.id === focusedId)
        ?.querySelector("button")
        ?.focus({ preventScroll: true });
    });

    return () => cancelAnimationFrame(request);
  }, [canvas]);

  return { litId: hoveredId ?? focusedId, handlers };
};
