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
    /** The width is known, which a layout before that did not have. */
    isMeasured: innerWidth > 0,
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
  /** Tells the map from others that it can change to. */
  readonly mapKey: string;
  /** The size of the map is about to change, as a layout is on its way. */
  readonly isPlacing: boolean;
  readonly setChosenZoom: (zoom: number) => void;
}

/** Zooms the canvas around a point of it, its middle by default, also with a pinch and with Ctrl and the wheel. */
export const useZoom = ({ canvas, zoom, mapKey, isPlacing, setChosenZoom }: ZoomParams) => {
  /** The map that the user asked to see all of while a layout was on its way, and that they did not zoom since then. */
  const fittedMap = useRef<string>(undefined);
  const zoomTo = (next: number, point?: Point) => {
    fittedMap.current = undefined;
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

  const zoomToFit = ({ width, height }: MapSize, canvasHeight: number, canvasWidth: number) =>
    Math.min(1, (canvasWidth - 2 * canvasMargin) / width, (canvasHeight - 2 * canvasMargin) / height);

  /** Shows all of a map in the given height, which the canvas does not take when the map is lower. */
  const fit = (size: MapSize, canvasHeight = canvas?.clientHeight ?? 0) => {
    if (canvas) zoomTo(zoomToFit(size, canvasHeight, canvas.clientWidth));

    fittedMap.current = isPlacing ? mapKey : undefined;
  };
  /** Fits the layout that arrived, if the user asked for that while it was on its way. */
  const fitArrived = (size: MapSize, canvasHeight = canvas?.clientHeight ?? 0) => {
    if (!canvas || isPlacing) return;
    if (fittedMap.current === mapKey) setChosenZoom(limitZoom(zoomToFit(size, canvasHeight, canvas.clientWidth)));

    fittedMap.current = undefined;
  };
  /** Keeps the zoom as it is, also when a layout arrives. */
  const holdZoom = () => {
    fittedMap.current = undefined;
    setChosenZoom(zoom);
  };

  return { zoomTo, fit, fitArrived, holdZoom };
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
