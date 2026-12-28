/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MarkerType } from "@xyflow/react";
import { useMemo } from "react";
import { cardSize } from "./layout";
import { MapCard, type MapCardData } from "./map-card";
import { MapFrame, type MapFrameData } from "./map-frame";
import { useUnchanged } from "./use-unchanged";

import type { BuiltInEdge, Node } from "@xyflow/react";

import type { Layout, Point } from "./layout";
import type { GraphView, ViewNode } from "./select-view";

// `group` is the name of a type of React Flow, which has a style of its own.
export const nodeTypes = { card: MapCard, frame: MapFrame };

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

/** Turns a line right after its card, as the middle of a line over several lanes can be under a card. */
const stepOf = (from = 0, to = 0) => {
  const length = to - from - cardSize.width;

  return length > 0 ? Math.min(0.5, 28 / length) : 0.5;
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
  const edges = useMemo(
    () =>
      view.edges.map(
        ({ id, source, target, label }): BuiltInEdge => ({
          id,
          source,
          target,
          type: "smoothstep",
          className: label.replaceAll(" ", "-"),
          markerEnd: { type: MarkerType.ArrowClosed, color: "var(--textColorPrimary)" },
          pathOptions: { stepPosition: stepOf(layout.positions.get(source)?.x, layout.positions.get(target)?.x) },
        }),
      ),
    [view, layout],
  );

  return { nodes: useUnchanged(nodes), edges: useUnchanged(edges) };
};
