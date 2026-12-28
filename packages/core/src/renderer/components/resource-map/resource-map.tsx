/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./resource-map.scss";

import { loggerInjectionToken } from "@freelensapp/logger";
import { Spinner } from "@freelensapp/spinner";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import createCustomResourceStoreInjectable from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import createObjectNamesInjectable from "../../../features/object-names/renderer/create-object-names.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import createBeadWorkerInjectable from "./create-bead-worker.injectable";
import { isToCheck } from "./gaps";
import { type ResourceMapGroupBy, sharedLabels } from "./grouping";
import { type KindChoice, useKindChoice } from "./kind-choice";
import { kindKeyOf } from "./kind-key";
import { addToLanes, defaultLanes, type ResourceMapLane } from "./lanes";
import { nodeSizes, type ResourceMapStyle } from "./layout";
import { mapObjectsOf, toRef } from "./map-objects";
import { MapSummary } from "./map-summary";
import { MapToolbar } from "./map-toolbar";
import { noMovedBeads, placeMovedBeads } from "./moved-beads";
import { narrowsMap, type ResourceMapObjectClick } from "./object-click";
import { nodeId } from "./object-ref";
import { selectView } from "./select-view";
import { shownKindsOf } from "./shown-kinds";
import { type ResourceMapKind, resolveKinds } from "./source";
import { useBeadDrag } from "./use-bead-drag";
import { useBeadLines } from "./use-bead-lines";
import { useKindReaders } from "./use-kind-readers";
import { useLitNode } from "./use-lit-node";
import { canvasMargin, dragToScroll, useMapCanvas, useZoom, zoomLimits } from "./use-map-canvas";
import { useMapClicks } from "./use-map-clicks";
import { type MapDataDependencies, useMapData } from "./use-map-data";
import { edgeTypes, nodeTypes, useMapElements } from "./use-map-elements";
import { useMapLayout } from "./use-map-layout";
import { useMapTarget } from "./use-map-target";
import { useMovedBeads } from "./use-moved-beads";
import { type MapFocus, useNarrowedGraph } from "./use-narrowed-graph";

import type { KubeObject } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { MouseEvent } from "react";

import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { CreateBeadWorker } from "./bead-worker";
import type { Point } from "./layout";
import type { ResourceMapExpand } from "./reach";
import type { ResourceMapObjectRef } from "./types";

export interface ResourceMapProps {
  /**
   * The kinds on the map: every object of them in the selected namespaces, or those that are connected with another
   * kind. On a map of `objects`, the kinds that `expand` finds others in.
   */
  kinds?: readonly ResourceMapKind[];
  /**
   * The objects on the map, in place of every object of `kinds`. They are shown in any namespace, also in one that is
   * not selected.
   */
  objects?: readonly (ResourceMapObjectRef | KubeObject)[];
  /** How far a map of `objects` goes from them. `none` by default. */
  expand?: ResourceMapExpand;
  /** The object whose details the map is in. It stands out on the map, and a click on it does nothing. */
  current?: ResourceMapObjectRef | KubeObject;
  /** Objects to leave out. */
  exclude?: readonly (ResourceMapObjectRef | KubeObject)[];
  /**
   * How the map looks until the user switches it. By default `beads` for a map of `objects`, which stands in the narrow
   * details of one of them, and `cards` for a map of kinds.
   */
  defaultStyle?: ResourceMapStyle;
  /**
   * The columns of the cards, from left to right, and the kinds in each. By default the columns of the built-in kinds,
   * from Ingress to the pods and what they use. The `lane` of a kind adds a column to those that it has here. A kind
   * without any gets one of its own by its relations.
   */
  lanes?: readonly ResourceMapLane[];
  /**
   * What the frames hold together until the user chooses another grouping. The namespaces by default, and nothing for a
   * map of `objects`, so that those of any namespace stand around the one that connects them.
   */
  defaultGroupBy?: ResourceMapGroupBy;
  /**
   * What a click on an object does. `narrow-then-details` by default, and `none` for a map of `objects`, which is narrow
   * already.
   */
  onObjectClick?: ResourceMapObjectClick;
  /** The most nodes to show at once. */
  maxNodes?: number;
  /**
   * The most height the map takes, in pixels. A higher map scrolls, and a lower one takes only what it needs. With
   * `fill`, it takes the height that is left in its parent, a flex column.
   */
  height?: number | "fill";
  className?: string;
  "data-testid"?: string;
}

export interface ResourceMapWithChoiceProps extends ResourceMapProps {
  kindChoice: KindChoice;
}

interface Dependencies extends MapDataDependencies {
  showDetails: ShowDetails;
  createBeadWorker: CreateBeadWorker;
  logger: Logger;
}

const namespaceNodePrefix = "namespace:";
const nothing: ReadonlySet<string> = new Set();
const noKinds: readonly ResourceMapKind[] = [];

/** Where the pointer is on the canvas. A click of the keyboard has none, so the middle of the node stands for it. */
const pointerOf = ({ detail, clientX, clientY, currentTarget }: MouseEvent, canvas: HTMLDivElement | null): Point => {
  const { left = 0, top = 0 } = canvas?.getBoundingClientRect() ?? {};
  const node = currentTarget.getBoundingClientRect();
  const [x, y] = detail > 0 ? [clientX, clientY] : [node.left + node.width / 2, node.top + node.height / 2];

  return { x: x - left, y: y - top };
};

const NonInjectedResourceMap = ({
  kinds = noKinds,
  objects,
  expand = "none",
  current,
  exclude,
  defaultStyle = objects ? "beads" : "cards",
  lanes = defaultLanes,
  defaultGroupBy = objects ? "none" : "namespace",
  onObjectClick = objects ? "none" : "narrow-then-details",
  maxNodes = 300,
  height = 480,
  className,
  "data-testid": testId = "resource-map",
  kindChoice,
  showDetails,
  createBeadWorker,
  logger,
  ...dependencies
}: Dependencies & ResourceMapWithChoiceProps) => {
  // The lists can come as new arrays with every render of the parent, so their content decides whether to load again.
  const latestObjects = objects && mapObjectsOf(objects, expand);
  const objectsKey = JSON.stringify(latestObjects);
  const mapObjects = useMemo(() => latestObjects, [objectsKey]);
  const latestKinds = resolveKinds(kinds, mapObjects);
  const sourceKey = JSON.stringify([
    latestKinds.loadedKinds,
    [...latestKinds.referenceKinds],
    [...latestKinds.hiddenKinds],
    objectsKey,
  ]);
  const resolvedKinds = useMemo(() => latestKinds, [sourceKey]);
  const { hiddenKinds } = resolvedKinds;
  const readers = useKindReaders(kinds, logger);
  const data = useMapData(resolvedKinds, readers, mapObjects, dependencies);
  // The first entry of a kind wins, as the last one of a key does in a Map.
  const shortNamesKey = JSON.stringify(
    kinds.flatMap((entry) => (entry.shortName ? [[kindKeyOf(entry), entry.shortName]] : [])).reverse(),
  );
  const shortNames = useMemo((): ReadonlyMap<string, string> => new Map(JSON.parse(shortNamesKey)), [shortNamesKey]);
  const currentId = current && nodeId(toRef(current));
  const excludedKey = JSON.stringify(exclude?.map((object) => nodeId(toRef(object))) ?? []);
  const excluded = useMemo((): ReadonlySet<string> => new Set(JSON.parse(excludedKey)), [excludedKey]);

  /** The ids of the nodes that the user opened: the pods of a workload, or a namespace. */
  const [expanded, setExpanded] = useState(nothing);
  const [focus, setFocus] = useState<MapFocus>();
  const { graph, isNarrowed, focused } = useNarrowedGraph(data.graph, focus);
  /** The keys of the kinds that the user hid. */
  const { hidden: filteredKinds } = kindChoice;
  const [style, setStyle] = useState(defaultStyle);
  const [chosenGroupBy, setChosenGroupBy] = useState(defaultGroupBy);

  const labels = useMemo(() => sharedLabels(data.graph, hiddenKinds), [data.graph, hiddenKinds]);
  // The objects with the label can be gone, or in a namespace that is no longer selected.
  const isOffered =
    chosenGroupBy === "kind"
      ? style === "beads"
      : !chosenGroupBy.startsWith("label:") || labels.some((label) => chosenGroupBy === `label:${label}`);
  const groupBy = isOffered ? chosenGroupBy : objects ? "none" : "namespace";

  const { canvas, setCanvas, chosenZoom, setChosenZoom, isMeasured, maxMapWidth, zoomFor } = useMapCanvas();
  const view = useMemo(
    () =>
      selectView(graph, {
        hiddenKinds: hiddenKinds.union(filteredKinds),
        excluded,
        collapsePods: style === "cards",
        expanded,
        maxNodes,
        focusedId: focused?.id,
      }),
    [graph, hiddenKinds, filteredKinds, excluded, style, expanded, maxNodes, focused?.id],
  );
  const shownKinds = useMemo(
    () => shownKindsOf({ graph: data.graph, part: graph, hiddenKinds, excluded }),
    [data.graph, graph, hiddenKinds, excluded],
  );
  /** Of the whole map, so that narrowing it down does not hide them. */
  const toCheckIds = useMemo(
    () =>
      [...data.graph.nodes.values()]
        .filter((node) => isToCheck(node) && !filteredKinds.has(kindKeyOf(node)) && !excluded.has(node.id))
        .map(({ id }) => id),
    [data.graph, filteredKinds, excluded],
  );
  const focusedGroup = isNarrowed && focus && "reason" in focus ? focus : undefined;
  /** All that is to check is what the map is narrowed down to. */
  const isOnToCheck =
    focusedGroup?.reason === "to-check" && new Set(toCheckIds).isSubsetOf(new Set(focusedGroup.objectIds));
  /** The object that the map is narrowed down to is shown although its kind is hidden. */
  const shownOfHidden = focused && filteredKinds.has(kindKeyOf(focused)) ? 1 : 0;
  const hiddenCount =
    shownKinds.reduce((sum, { key, count }) => sum + (filteredKinds.has(key) ? count : 0), 0) - shownOfHidden;
  const mapKey = JSON.stringify([sourceKey, groupBy, isNarrowed && focus]);
  const { moved, pinned, resets, isResetting, ...movedBeads } = useMovedBeads(mapKey);
  const { layout, placedView, isPlacing } = useMapLayout({
    view,
    style,
    lanes: addToLanes(lanes, kinds),
    groupBy,
    maxWidth: maxMapWidth,
    isNarrowed,
    mapKey,
    pinned,
    resets,
    createBeadWorker,
  });
  const isReset = isResetting && !isPlacing;
  const placed = useMemo(() => placeMovedBeads(layout, isReset ? noMovedBeads : moved), [layout, moved, isReset]);
  const zoom = zoomFor(layout.width);
  const { zoomTo, fit, fitArrived, holdZoom } = useZoom({
    canvas,
    zoom,
    mapKey: JSON.stringify([style, mapKey]),
    isPlacing,
    setChosenZoom,
  });
  const contentKey = [data.selection, sourceKey, style, groupBy].join("\n");
  const drag = useBeadDrag({
    canvas,
    zoom,
    layout,
    placed,
    onStart: () => {
      // The map grows with a bead that is dragged out of it, and would get smaller under the pointer.
      holdZoom();
      // It would take the bead away from where the user puts it.
      movedBeads.cancelReset();
    },
    onMove: movedBeads.move,
  });
  const ledLines = useBeadLines({ view: placedView, layout, placed, draggedId: drag.draggedId, createBeadWorker });
  const goTo = useMapTarget({ canvas, layout, isPlacing, placed, nodeSize: nodeSizes[style], zoom, contentKey });

  useEffect(() => {
    if (isReset) movedBeads.finishReset();
  }, [isReset]);

  /** How the whole map was scrolled and zoomed when the user narrowed it down, for the way back. */
  const wholeMap = useRef<{ place: Point; zoom?: number }>(undefined);

  // The place is that of something else on another map.
  useEffect(() => {
    wholeMap.current = undefined;
  }, [contentKey]);

  const leaveWholeMap = () => {
    if (isNarrowed) return;

    wholeMap.current = { place: { x: canvas?.scrollLeft ?? 0, y: canvas?.scrollTop ?? 0 }, zoom: chosenZoom };
    // The user can have zoomed out to see all of the map, and the narrowed one is much smaller.
    setChosenZoom(undefined);
  };
  const showWholeMap = () => {
    const { place, zoom } = wholeMap.current ?? {};

    setFocus(undefined);
    setChosenZoom(zoom);
    goTo(place ? { place } : {});
  };

  /** Narrows the map down to several objects. */
  const showObjects = (objectIds: readonly string[], reason: "problems" | "to-check") => {
    leaveWholeMap();
    setFocus({ objectIds, reason });
    goTo({});
  };
  const narrowedTo = focused
    ? `${focused.kind} ${focused.name}`
    : focusedGroup && { problems: "Problems", "to-check": "To check" }[focusedGroup.reason];

  // What the map was narrowed down to was deleted, or its namespace is no longer selected.
  useEffect(() => {
    if (focus && !isNarrowed && !data.isLoading) showWholeMap();
  }, [focus, isNarrowed, data.isLoading]);

  const openedNamespaces = useMemo(
    () =>
      groupBy === "namespace"
        ? new Set(
            [...view.opened]
              .filter((id) => id.startsWith(namespaceNodePrefix))
              .map((id) => id.slice(namespaceNodePrefix.length)),
          )
        : nothing,
    [view.opened, groupBy],
  );
  const { onSelect, onFind, onClickCapture } = useMapClicks({
    onObjectClick,
    focusedId: focused?.id,
    onNarrow: (objectId, event) => {
      leaveWholeMap();
      setFocus({ objectId });
      goTo({ objectId, pointer: event && pointerOf(event, canvas) });
    },
    onExpand: ({ id, type, label }) => {
      setExpanded((current) => new Set(current).add(id));
      if (type === "namespace") goTo({ namespace: label });
    },
    onShowDetails: (selfLink) => showDetails(selfLink, false),
  });
  const onCollapse = useCallback((namespace: string) => {
    setExpanded((current) => new Set([...current].filter((id) => id !== `${namespaceNodePrefix}${namespace}`)));
    goTo({});
  }, []);
  const { litId, handlers: litHandlers } = useLitNode(canvas);
  const { nodes, edges } = useMapElements({
    view: placedView,
    layout,
    placed,
    ledLines,
    style,
    shortNames,
    openedNamespaces,
    onCollapse,
    onSelect,
    onObjectClick,
    focusedId: focused?.id,
    currentId,
    litId,
  });

  useEffect(() => setChosenZoom(undefined), [sourceKey, style, groupBy]);

  const requiredKinds = new Set([focused, current].flatMap((object) => (object ? [kindKeyOf(object)] : [])));
  const flowId = useId();
  const headerRef = useRef<HTMLDivElement>(null);
  // A map that is lower than it could be has a canvas that is as low.
  const fitHeight = height === "fill" ? undefined : height - (headerRef.current?.clientHeight ?? 0);

  useLayoutEffect(() => {
    if (isMeasured) fitArrived(placed, fitHeight);
  }, [isMeasured, isPlacing]);

  return (
    <div
      className={cssNames("ResourceMap", { fill: height === "fill" }, className)}
      style={{ maxHeight: height === "fill" ? undefined : height }}
      data-testid={testId}
      onClickCapture={onClickCapture}
    >
      <div className="header" ref={headerRef}>
        <MapSummary
          data={data}
          view={view}
          followsSelection={!objects}
          hiddenCount={hiddenCount}
          placingCount={placedView.nodes.length > 0 ? view.nodes.length - placedView.nodes.length : 0}
          toCheckCount={isOnToCheck ? 0 : toCheckIds.length}
          onShowToCheck={() => showObjects(toCheckIds, "to-check")}
          onShowProblems={() => showObjects(view.omittedProblems, "problems")}
          data-testid={`${testId}-summary`}
        />
        {data.graph.nodes.size > 0 && (
          <MapToolbar
            narrowedTo={narrowedTo}
            onShowWholeMap={showWholeMap}
            finder={
              narrowsMap(onObjectClick)
                ? { graph: data.graph, hiddenKinds, filteredKinds, excluded, shortNames, onFind }
                : undefined
            }
            kindFilter={{
              kinds: shownKinds,
              choice: kindChoice,
              required: requiredKinds,
            }}
            style={style}
            onStyle={(next) => {
              setStyle(next);
              movedBeads.forget();
            }}
            labels={labels}
            groupBy={groupBy}
            onGroupBy={(next) => {
              setChosenGroupBy(next);
              movedBeads.forget();
            }}
            onCollapseAll={
              view.opened.size > 0
                ? () => {
                    setExpanded(nothing);
                    goTo({});
                  }
                : undefined
            }
            onResetLayout={placed.positions.size > 0 ? movedBeads.reset : undefined}
            onZoom={(factor) => zoomTo(zoom * factor)}
            onFit={() => fit(placed, fitHeight)}
            data-testid={`${testId}-toolbar`}
          />
        )}
      </div>
      {data.isLoading ? (
        <Spinner center data-testid={`${testId}-spinner`} />
      ) : view.nodes.length === 0 ? (
        <p className="empty">{hiddenCount > 0 ? "All kinds are hidden" : "No resources to show"}</p>
      ) : placedView.nodes.length === 0 ? (
        <div className="placing" role="status" data-testid={`${testId}-placing`}>
          <Spinner />
          {`Placing ${view.nodes.length} beads`}
        </div>
      ) : (
        <div className="canvas" ref={setCanvas} onScroll={drag.onScroll} {...dragToScroll} {...litHandlers}>
          <div
            className="content"
            style={{
              width: placed.width * zoom + 2 * canvasMargin,
              height: placed.height * zoom + 2 * canvasMargin,
            }}
          >
            <ReactFlow
              // There can be one in the details over another one.
              id={flowId}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              // The column of a card says what it is, so the cards stay in place.
              nodesDraggable={style === "beads"}
              // Less is a click that slipped.
              nodeDragThreshold={4}
              onNodesChange={drag.onNodesChange}
              onNodeDragStart={drag.onNodeDragStart}
              onNodeDrag={drag.onNodeDrag}
              onNodeDragStop={drag.onNodeDragStop}
              // It would move the viewport of React Flow, but the canvas scrolls here.
              autoPanOnNodeDrag={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              // The canvas scrolls and zooms.
              viewport={{ x: canvasMargin, y: canvasMargin, zoom }}
              minZoom={zoomLimits.min}
              maxZoom={zoomLimits.max}
              panOnDrag={false}
              zoomOnScroll={false}
              zoomOnPinch={false}
              zoomOnDoubleClick={false}
              preventScrolling={false}
              // It would scroll away with the map. The link below stays.
              proOptions={{ hideAttribution: true }}
            />
          </div>
        </div>
      )}
      <a className="attribution" href="https://reactflow.dev" target="_blank" rel="noopener noreferrer">
        React Flow
      </a>
    </div>
  );
};

const InjectedResourceMap = withInjectables<Dependencies, ResourceMapWithChoiceProps>(NonInjectedResourceMap, {
  getProps: (di, props) => ({
    ...props,
    apiManager: di.inject(apiManagerInjectable),
    createStore: di.inject(createCustomResourceStoreInjectable),
    clusterContext: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
    subscribeStores: di.inject(subscribeStoresInjectable),
    createObjectNames: di.inject(createObjectNamesInjectable),
    showDetails: di.inject(showDetailsInjectable),
    createBeadWorker: di.inject(createBeadWorkerInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});

/** A map whose parent keeps the kinds that the user hides. */
export const ResourceMapWithChoice = (props: ResourceMapWithChoiceProps) => (
  <ReactFlowProvider>
    <InjectedResourceMap {...props} />
  </ReactFlowProvider>
);

/** A map of objects of the cluster and the relations between them. */
export const ResourceMap = (props: ResourceMapProps) => (
  <ResourceMapWithChoice {...props} kindChoice={useKindChoice()} />
);
