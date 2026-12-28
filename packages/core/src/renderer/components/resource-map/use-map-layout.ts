/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useMemo, useRef } from "react";
import { type Layout, layoutView, type ResourceMapStyle } from "./layout";

import type { ResourceMapGroupBy } from "./grouping";
import type { ResourceMapLane } from "./lanes";
import type { MovedBeads } from "./moved-beads";
import type { GraphView } from "./select-view";

export interface MapLayoutParams {
  readonly view: GraphView;
  readonly style: ResourceMapStyle;
  readonly lanes?: readonly ResourceMapLane[];
  readonly groupBy: ResourceMapGroupBy;
  readonly maxWidth: number;
  readonly isNarrowed: boolean;
  /** What the whole map and the narrowed ones are told apart by. */
  readonly mapKey: string;
  /** Where the user dragged beads to. The others stand around them after a change in the cluster. */
  readonly moved: MovedBeads;
  /** Changes when the beads go back to where the layout puts them. */
  readonly resets: number;
}

/** Places the nodes of a map. After a change in the cluster, beads that are not concerned by it keep their places. */
export const useMapLayout = ({
  view,
  style,
  lanes,
  groupBy,
  maxWidth,
  isNarrowed,
  mapKey,
  moved,
  resets,
}: MapLayoutParams): Layout => {
  /** The last beads of the whole map and of a narrowed one, so that the way back to the whole map is short. */
  const previous = useRef<Partial<Record<"whole" | "narrowed", { key: string; layout: Layout }>>>({});
  const extent = isNarrowed ? "narrowed" : "whole";
  const layout = useMemo(
    () => {
      const last = previous.current[extent];

      return layoutView(view, {
        style,
        lanes,
        groupBy,
        maxWidth,
        previous: last?.key === mapKey ? last.layout : undefined,
        pinned: moved,
      });
    },
    // The lanes can come as a new array with every render of the parent. Moving a bead changes nothing else on the map.
    [view, style, JSON.stringify(lanes), groupBy, maxWidth, mapKey, resets],
  );

  useEffect(() => {
    if (style === "beads") previous.current[extent] = { key: mapKey, layout };
  }, [layout]);

  return layout;
};
