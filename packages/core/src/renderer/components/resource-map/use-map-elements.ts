/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { MarkerType } from "@xyflow/react";
import { useMemo } from "react";
import { linePathsOf } from "./card-lines";
import { kindKeyOf } from "./kind-key";
import { nodeSizes, type ResourceMapStyle } from "./layout";
import { withLitLines } from "./lit-lines";
import { MapBead } from "./map-bead";
import { MapCard } from "./map-card";
import { MapFrame, type MapFrameData } from "./map-frame";
import { MapLine, type MapLineData } from "./map-line";
import { narrowsMap, opensDetails, type ResourceMapObjectClick } from "./object-click";
import { useUnchanged } from "./use-unchanged";

import type { Edge, Node } from "@xyflow/react";

import type { LedLines } from "./bead-lines";
import type { Layout, Point } from "./layout";
import type { MapNodeData } from "./map-node";
import type { PlacedBeads } from "./moved-beads";
import type { GraphView, ViewNode } from "./select-view";

// `group` is the name of a type of React Flow, which has a style of its own.
export const nodeTypes = { cards: MapCard, beads: MapBead, frame: MapFrame };
export const edgeTypes = { line: MapLine };

export interface MapElementsParams {
  readonly view: GraphView;
  readonly layout: Layout;
  /** Where the user dragged beads to. */
  readonly placed: PlacedBeads;
  /** The lines that go around beads. The others between beads are straight. */
  readonly ledLines: LedLines;
  readonly style: ResourceMapStyle;
  /** The letters of the beads that the kinds give, by the keys of the kinds. */
  readonly shortNames: ReadonlyMap<string, string>;
  /** The namespaces that the user opened, which can be collapsed again. */
  readonly openedNamespaces: ReadonlySet<string>;
  readonly onCollapse: (namespace: string) => void;
  readonly onSelect: MapNodeData["onSelect"];
  readonly onObjectClick: ResourceMapObjectClick;
  /** The id of the object that the map is narrowed down to. */
  readonly focusedId?: string;
  /** The id of the object whose details the map is in. */
  readonly currentId?: string;
  /** The id of the node under the pointer, or that has the focus. */
  readonly litId?: string;
}

/** What a click on a node does, if anything. */
const actionOf = (
  { id, type, selfLink }: ViewNode,
  { onObjectClick, focusedId, currentId }: Pick<MapElementsParams, "onObjectClick" | "focusedId" | "currentId">,
) => {
  if (type !== "object") return "Click to show each of them";
  if (id === currentId) return undefined;
  if (narrowsMap(onObjectClick) && id !== focusedId) return "Click to show only what is connected";

  return opensDetails(onObjectClick) && selfLink ? "Click to open the details" : undefined;
};

/** The cards or the beads, the frames and the lines of a map, as React Flow takes them. */
export const useMapElements = ({
  view,
  layout,
  placed,
  ledLines,
  style,
  shortNames,
  openedNamespaces,
  onCollapse,
  onSelect,
  onObjectClick,
  focusedId,
  currentId,
  litId,
}: MapElementsParams) => {
  const laidOutNodes = useMemo(
    (): Node[] => [
      ...layout.groups.map(
        ({ title, lanes, x, y, width, height }): Node<MapFrameData> => ({
          id: `frame:${title}`,
          type: "frame",
          position: { x, y },
          width,
          height,
          draggable: false,
          zIndex: -1,
          data: { title, lanes, onCollapse: openedNamespaces.has(title) ? onCollapse : undefined },
        }),
      ),
      ...view.nodes.map((node): Node<MapNodeData> => {
        const action = actionOf(node, { onObjectClick, focusedId, currentId });

        return {
          id: node.id,
          type: style,
          position: layout.positions.get(node.id) as Point,
          ...nodeSizes[style],
          // A node that can be dragged would take the pointer in the empty space around the bead too.
          style: { pointerEvents: "none" },
          data: {
            node,
            shortName: shortNames.get(kindKeyOf(node)),
            isCurrent: node.id === focusedId || node.id === currentId,
            action,
            onSelect: action ? onSelect : undefined,
          },
        };
      }),
    ],
    [view, layout, style, shortNames, openedNamespaces, onCollapse, onSelect, onObjectClick, focusedId, currentId],
  );
  const nodes = useMemo(
    () =>
      laidOutNodes.map((node) => {
        const position = placed.positions.get(node.id);

        // With its size, React Flow keeps the ends of the lines; it would measure them again with every move.
        return position ? { ...node, position, measured: nodeSizes.beads } : node;
      }),
    [laidOutNodes, placed],
  );
  const edges = useMemo(() => {
    // The columns of the cards say where a line leads to, and the lines go around the cards. Beads are placed so that a
    // straight line in a frame is in nobody's way.
    const paths = style === "cards" ? linePathsOf(layout, view.edges) : undefined;
    const markerEnd = { type: MarkerType.ArrowClosed, color: "var(--textColorPrimary)" };
    const names = new Map(view.nodes.map(({ id, kind, label }) => [id, `${kind} ${label}`]));

    return view.edges.map(({ id, source, target, label, isDescribed }): Edge => {
      const edge = {
        id,
        source,
        target,
        // The label of a relation that a kind describes can be any text, also the name of a class of React Flow.
        className: isDescribed ? "described" : label.replaceAll(" ", "-"),
        ariaLabel: `${names.get(source)} ${label} ${names.get(target)}`,
      };

      const path = paths ? (paths.get(id) as string) : ledLines.get(id)?.path;

      if (path === undefined) return { ...edge, type: "straight" };

      return { ...edge, type: "line", ...(paths && { markerEnd }), data: { path } satisfies MapLineData };
    });
  }, [view, layout, ledLines, style]);

  const unchangedEdges = useUnchanged(edges);
  // The lines of the object that the map is narrowed down to stand out for as long as nothing else has the attention. A
  // node that had the focus can be gone from the map, which takes it away without a word.
  const litEdges = useMemo(() => {
    const isOnMap = view.nodes.some(({ id }) => id === litId);

    return withLitLines(unchangedEdges, isOnMap ? litId : focusedId);
  }, [unchangedEdges, view, litId, focusedId]);

  return { nodes: useUnchanged(nodes), edges: litEdges };
};
