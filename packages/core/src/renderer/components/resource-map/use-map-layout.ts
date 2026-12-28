/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useMemo, useRef } from "react";
import { type Layout, layoutView, type ResourceMapStyle } from "./layout";

import type { ResourceMapGroupBy } from "./grouping";
import type { ResourceMapLane } from "./lanes";
import type { GraphView } from "./select-view";

export interface MapLayoutParams {
  readonly view: GraphView;
  readonly style: ResourceMapStyle;
  readonly lanes?: readonly ResourceMapLane[];
  readonly groupBy: ResourceMapGroupBy;
  readonly maxWidth: number;
  readonly isNarrowed: boolean;
}

/** Places the nodes of a map. After a change in the cluster, beads that are not concerned by it keep their places. */
export const useMapLayout = ({ view, style, lanes, groupBy, maxWidth, isNarrowed }: MapLayoutParams): Layout => {
  /** The last beads of the whole map and of a narrowed one, so that the way back to the whole map is short. */
  const previous = useRef<Partial<Record<"whole" | "narrowed", Layout>>>({});
  const extent = isNarrowed ? "narrowed" : "whole";
  const layout = useMemo(
    () => layoutView(view, { style, lanes, groupBy, maxWidth, previous: previous.current[extent] }),
    // The lanes can come as a new array with every render of the parent.
    [view, style, JSON.stringify(lanes), groupBy, maxWidth],
  );

  useEffect(() => {
    if (style === "beads") previous.current[extent] = layout;
  }, [layout]);

  return layout;
};
