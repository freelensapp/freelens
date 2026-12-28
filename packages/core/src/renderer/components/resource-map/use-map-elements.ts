/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MarkerType } from "@xyflow/react";
import { useMemo } from "react";
import { linePathsOf } from "./card-lines";
import { cardSize } from "./layout";
import { MapCard, type MapCardData } from "./map-card";
import { MapFrame, type MapFrameData } from "./map-frame";
import { MapLine, type MapLineData } from "./map-line";
import { useUnchanged } from "./use-unchanged";

import type { Edge, Node } from "@xyflow/react";

import type { Layout, Point } from "./layout";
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
  readonly onSelect: MapCardData["onSelect"];
}

/** What a click on a card does, if anything. */
const actionOf = ({ type, selfLink }: ViewNode) => {
  if (type !== "object") return "Click to show each of them";

  return selfLink ? "Click to open the details" : undefined;
};

/** The cards, the frames and the lines of a map, as React Flow takes them. */
export const useMapElements = ({ view, layout, openedNamespaces, onCollapse, onSelect }: MapElementsParams) => {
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
      ...view.nodes.map((node): Node<MapCardData> => {
        const action = actionOf(node);

        return {
          id: node.id,
          type: "card",
          position: layout.positions.get(node.id) as Point,
          ...cardSize,
          data: { node, action, onSelect: action ? onSelect : undefined },
        };
      }),
    ],
    [view, layout, openedNamespaces, onCollapse, onSelect],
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
