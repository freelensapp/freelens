/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MarkerType } from "@xyflow/react";
import { useMemo } from "react";
import { linePathsOf } from "./card-lines";
import { cardSize } from "./layout";
import { MapCard } from "./map-card";
import { MapFrame, type MapFrameData } from "./map-frame";
import { MapLine, type MapLineData } from "./map-line";
import { narrowsMap, opensDetails, type ResourceMapObjectClick } from "./object-click";
import { useUnchanged } from "./use-unchanged";

import type { Edge, Node } from "@xyflow/react";

import type { Layout, Point } from "./layout";
import type { MapNodeData } from "./map-node";
import type { GraphView, ViewNode } from "./select-view";

// `group` is the name of a type of React Flow, which has a style of its own.
export const nodeTypes = { card: MapCard, frame: MapFrame };
export const edgeTypes = { line: MapLine };

export interface MapElementsParams {
  readonly view: GraphView;
  readonly layout: Layout;
  /** The namespaces that the user opened, which can be collapsed again. */
  readonly openedNamespaces: ReadonlySet<string>;
  readonly onCollapse: (namespace: string) => void;
  readonly onSelect: MapNodeData["onSelect"];
  readonly onObjectClick: ResourceMapObjectClick;
  /** The id of the object that the map is narrowed down to. */
  readonly focusedId?: string;
}

/** What a click on a card does, if anything. */
const actionOf = (
  { id, type, selfLink }: ViewNode,
  { onObjectClick, focusedId }: Pick<MapElementsParams, "onObjectClick" | "focusedId">,
) => {
  if (type !== "object") return "Click to show each of them";
  if (narrowsMap(onObjectClick) && id !== focusedId) return "Click to show only what is connected";

  return opensDetails(onObjectClick) && selfLink ? "Click to open the details" : undefined;
};

/** The cards, the frames and the lines of a map, as React Flow takes them. */
export const useMapElements = ({
  view,
  layout,
  openedNamespaces,
  onCollapse,
  onSelect,
  onObjectClick,
  focusedId,
}: MapElementsParams) => {
  const nodes = useMemo(
    (): Node[] => [
      ...layout.groups.map(
        ({ title, lanes, x, y, width, height }): Node<MapFrameData> => ({
          id: `frame:${title}`,
          type: "frame",
          position: { x, y },
          width,
          height,
          zIndex: -1,
          data: { title, lanes, onCollapse: openedNamespaces.has(title) ? onCollapse : undefined },
        }),
      ),
      ...view.nodes.map((node): Node<MapNodeData> => {
        const action = actionOf(node, { onObjectClick, focusedId });

        return {
          id: node.id,
          type: "card",
          position: layout.positions.get(node.id) as Point,
          ...cardSize,
          data: { node, isCurrent: node.id === focusedId, action, onSelect: action ? onSelect : undefined },
        };
      }),
    ],
    [view, layout, openedNamespaces, onCollapse, onSelect, onObjectClick, focusedId],
  );
  const edges = useMemo(() => {
    const paths = linePathsOf(layout, view.edges);

    return view.edges.map(
      ({ id, source, target, label }): Edge<MapLineData> => ({
        id,
        source,
        target,
        type: "line",
        className: label.replaceAll(" ", "-"),
        markerEnd: { type: MarkerType.ArrowClosed, color: "var(--textColorPrimary)" },
        data: { path: paths.get(id) as string },
      }),
    );
  }, [view, layout]);

  return { nodes: useUnchanged(nodes), edges: useUnchanged(edges) };
};
