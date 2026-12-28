/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useResizeObserver } from "../../hooks";

import type { PointerEvent } from "react";

import type { Point } from "./layout";

/** The space around the map in its canvas. */
export const canvasMargin = 12;
export const zoomLimits = { min: 0.05, max: 1.5 };
/** The cards are hard to read below this. A map that is wider scrolls instead. */
const readableZoom = 0.8;

const limitZoom = (zoom: number) => Math.min(zoomLimits.max, Math.max(zoomLimits.min, zoom));

/**
 * The element that a map scrolls and zooms in, so that the map has scrollbars and passes the wheel on at its edges,
 * which the viewport of React Flow does not.
 */
export const useMapCanvas = () => {
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null);
  const [innerWidth, setInnerWidth] = useState(0);
  /** With the scrollbar, so that the layout does not depend on whether there is one. */
  const [outerWidth, setOuterWidth] = useState(0);
  /** The zoom that the user chose. Until then it follows the width of the canvas. */
  const [chosenZoom, setChosenZoom] = useState<number>();

  const measure = useCallback(() => {
    if (!canvas) return;

    setInnerWidth(canvas.clientWidth);
    setOuterWidth(canvas.offsetWidth);
  }, [canvas]);

  // The observer tells the first size only after the map was painted without one.
  useLayoutEffect(measure, [measure]);
  useResizeObserver(canvas, measure);

  return {
    canvas,
    setCanvas,
    chosenZoom,
    setChosenZoom,
    /** The width that a map takes without scrolling sideways, as long as it can be read. */
    maxMapWidth: Math.max(1, outerWidth - 4 * canvasMargin) / readableZoom,
    /** The zoom of a map until the user chooses one. */
    zoomFor: (mapWidth: number) =>
      chosenZoom ?? Math.min(1, Math.max(readableZoom, (innerWidth - 2 * canvasMargin) / Math.max(1, mapWidth))),
  };
};

export interface MapSize {
  readonly width: number;
  readonly height: number;
}

interface ZoomParams {
  readonly canvas: HTMLDivElement | null;
  readonly zoom: number;
  readonly setChosenZoom: (zoom: number) => void;
}

/** Zooms the canvas around a point of it, its middle by default, also with a pinch and with Ctrl and the wheel. */
export const useZoom = ({ canvas, zoom, setChosenZoom }: ZoomParams) => {
  const zoomTo = (next: number, point?: Point) => {
    if (!canvas) return;

    const { x, y } = point ?? { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
    const limited = limitZoom(next);
    const scale = limited / zoom;
    const [left, top] = [canvas.scrollLeft, canvas.scrollTop];

    // The canvas can scroll as far as the new size only once that is rendered.
    flushSync(() => setChosenZoom(limited));
    canvas.scrollTo(
      (left + x - canvasMargin) * scale - x + canvasMargin,
      (top + y - canvasMargin) * scale - y + canvasMargin,
    );
  };
  const onZoomRef = useRef<(factor: number, point: Point) => void>(undefined);

  onZoomRef.current = (factor, point) => zoomTo(zoom * factor, point);

  // The wheel scrolls; with Ctrl or a pinch it zooms. React listens passively, which cannot keep the page from zooming.
  useEffect(() => {
    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;

      const { left, top } = canvas.getBoundingClientRect();

      event.preventDefault();
      onZoomRef.current?.(2 ** (-event.deltaY * 0.01), { x: event.clientX - left, y: event.clientY - top });
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => canvas.removeEventListener("wheel", onWheel);
  }, [canvas]);

  /** Shows all of a map in the given height, which the canvas does not take when the map is lower. */
  const fit = ({ width, height }: MapSize, canvasHeight = canvas?.clientHeight ?? 0) => {
    if (!canvas) return;

    zoomTo(Math.min(1, (canvas.clientWidth - 2 * canvasMargin) / width, (canvasHeight - 2 * canvasMargin) / height));
  };

  return { zoomTo, fit };
};

/** Lets the user scroll by dragging the background. */
export const dragToScroll = {
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget;
    const { left, top } = canvas.getBoundingClientRect();
    const isOnScrollbar = event.clientX - left >= canvas.clientWidth || event.clientY - top >= canvas.clientHeight;

    if (
      event.button !== 0 ||
      isOnScrollbar ||
      (event.target as Element).closest("button, a, .Icon, .react-flow__node.draggable")
    )
      return;

    canvas.setPointerCapture(event.pointerId);
  },

  onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget;

    if (canvas.hasPointerCapture(event.pointerId)) canvas.scrollBy(-event.movementX, -event.movementY);
  },
};
