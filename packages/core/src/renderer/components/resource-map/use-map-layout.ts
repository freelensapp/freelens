/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isQuickToPlace, placeBeadGroups } from "./bead-layout";
import { isQuickToLead, leadLines, noLedLines } from "./bead-lines";
import { createBeadPlacer, type LayoutPlan } from "./bead-placer";
import { type Layout, prepareLayout, type ResourceMapStyle } from "./layout";

import type { CreateBeadWorker } from "./bead-worker";
import type { ResourceMapGroupBy } from "./grouping";
import type { ExtendedLane } from "./lanes";
import type { MovedBeads } from "./moved-beads";
import type { GraphView } from "./select-view";

export interface MapLayoutParams {
  readonly view: GraphView;
  readonly style: ResourceMapStyle;
  readonly lanes?: readonly ExtendedLane[];
  readonly groupBy: ResourceMapGroupBy;
  readonly maxWidth: number;
  readonly isNarrowed: boolean;
  /** What the whole map and the narrowed ones are told apart by. */
  readonly mapKey: string;
  /** Where the user dragged beads to. The others stand around them after a change in the cluster. */
  readonly pinned: MovedBeads;
  /** Changes when the beads go back to where the layout puts them. */
  readonly resets: number;
  readonly createBeadWorker: CreateBeadWorker;
}

export interface MapLayout {
  readonly layout: Layout;
  /** The part of the view that has places in the layout: all of it, unless a layout is on its way. */
  readonly placedView: GraphView;
  /** The layout is an earlier one, as the places of a large group take a while, and so do many lines around beads. */
  readonly isPlacing: boolean;
}

const emptyLayout: Layout = {
  width: 0,
  height: 0,
  positions: new Map(),
  groups: [],
  areas: new Map(),
  frames: new Map(),
  lines: noLedLines,
  isOpen: false,
  blocks: new Map(),
};

/**
 * What is both in a view and in an earlier layout. An object that is gone from the cluster is gone from the map at once,
 * the others show how they are now, and a new one comes with the layout that has a place for it.
 */
const placedPartOf = (view: GraphView, layout: Layout): Pick<MapLayout, "layout" | "placedView"> => {
  const nodes = view.nodes.filter(({ id }) => layout.positions.has(id));
  const ids = new Set(nodes.map(({ id }) => id));
  const present = <T>(places: ReadonlyMap<string, T>) => new Map([...places].filter(([id]) => ids.has(id)));

  return {
    layout:
      ids.size === layout.positions.size
        ? layout
        : { ...layout, positions: present(layout.positions), areas: present(layout.areas) },
    placedView: {
      ...view,
      nodes,
      edges: view.edges.filter(({ source, target }) => ids.has(source) && ids.has(target)),
    },
  };
};

/**
 * Places the nodes of a map. After a change in the cluster, beads that are not concerned by it keep their places.
 *
 * A large group of beads is placed by a worker, which also leads the lines when many have a bead in their way. Until it is
 * ready, the map has its earlier layout.
 */
export const useMapLayout = ({
  view,
  style,
  lanes,
  groupBy,
  maxWidth,
  isNarrowed,
  mapKey,
  pinned,
  resets,
  createBeadWorker,
}: MapLayoutParams): MapLayout => {
  /** The last beads of the whole map and of a narrowed one, so that the way back to the whole map is short. */
  const previous = useRef<Partial<Record<"whole" | "narrowed", { key: string; layout: Layout }>>>({});
  const extent = isNarrowed ? "narrowed" : "whole";
  const previousOfMap = () => {
    const last = previous.current[extent];

    return last?.key === mapKey ? last.layout : undefined;
  };
  // A drag pins the other beads of the frame too, and never takes a pin away.
  const scope = `${pinned.size} ${mapKey}`;
  const [replans, setReplans] = useState(0);
  const plan = useMemo(
    (): LayoutPlan & { layout?: Layout } => {
      const prepared = prepareLayout(view, {
        style,
        lanes,
        groupBy,
        maxWidth,
        previous: previousOfMap(),
        pinned,
      });

      if (!isQuickToPlace(prepared.groups)) return { ...prepared, scope };

      const layout = prepared.finish(placeBeadGroups(prepared.groups));
      const toLead = prepared.toLead(layout);

      // Only the lines are left for the worker.
      if (!isQuickToLead(toLead)) return { groups: new Map(), finish: () => layout, toLead: () => toLead, scope };

      return { ...prepared, scope, layout: { ...layout, lines: leadLines(toLead) } };
    },
    // The lanes can come as a new array with every render of the parent. Moving a bead changes nothing else on the map.
    [view, style, JSON.stringify(lanes), groupBy, maxWidth, mapKey, resets, replans],
  );
  const [arrived, setArrived] = useState<{ plan: LayoutPlan; layout: Layout }>();
  /** The plan whose layout is on the map. Beads that are dragged from then on do not change it. */
  const shownPlan = useRef<LayoutPlan>(undefined);
  /** The user dragged beads since the plan was made, and it would move them back. */
  const isOutdated = plan.scope !== scope && shownPlan.current !== plan;
  const ready = plan.layout ?? (arrived?.plan === plan && !isOutdated ? arrived.layout : undefined);
  const latest = useRef({ plan, scope, mapKey, extent } as const);

  latest.current = { plan, scope, mapKey, extent };

  const [placer] = useState(() =>
    createBeadPlacer(createBeadWorker, (done, layout) => {
      const { plan, scope, mapKey, extent } = latest.current;

      if (done === plan) {
        setArrived({ plan, layout });
      } else if (done.scope === scope) {
        // The cluster changes faster than a layout takes. The map moves on to these places in the meantime.
        previous.current[extent] = { key: mapKey, layout };
        setReplans((count) => count + 1);
      }
    }),
  );

  useEffect(() => placer.stop, [placer]);

  useLayoutEffect(() => {
    if (!ready) return;

    shownPlan.current = plan;
    if (style === "beads") previous.current[extent] = { key: mapKey, layout: ready };
  }, [plan, ready]);

  useEffect(() => {
    if (ready) placer.follow(undefined);
    else if (isOutdated) setReplans((count) => count + 1);
    else placer.follow(plan);
  }, [placer, plan, ready, isOutdated]);

  const earlier = ready ? undefined : ((style === "beads" ? previousOfMap() : undefined) ?? emptyLayout);

  return useMemo(
    () =>
      earlier
        ? { ...placedPartOf(view, earlier), isPlacing: true }
        : { layout: ready as Layout, placedView: view, isPlacing: false },
    [view, ready, earlier],
  );
};
