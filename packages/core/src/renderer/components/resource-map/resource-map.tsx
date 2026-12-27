/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./resource-map.scss";

import { Icon } from "@freelensapp/icon";
import { KubeObject } from "@freelensapp/kube-object";
import { loggerInjectionToken } from "@freelensapp/logger";
import { Spinner } from "@freelensapp/spinner";
import { cssNames, noop } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { Handle, MarkerType, Position, ReactFlow, ReactFlowProvider } from "@xyflow/react";
import { compareShallow, compareStructural, reaction } from "mobx";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import createCustomResourceStoreInjectable from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { buildGraph, nodeId } from "./build-graph";
import { type ResourceMapGroupBy, sharedLabels } from "./grouping";
import { kindKeyOf } from "./kind-key";
import { contentOf } from "./kinds";
import { type LaneHeading, layoutView, nodeSizes, type ResourceMapStyle } from "./layout";
import { moveBead, noMovedBeads, placeMovedBeads, scrollSpeedOf } from "./moved-beads";
import { reach, reachFrom } from "./reach";
import { selectView } from "./select-view";
import { shortKindOf } from "./short-kind";
import { namespacesOf, referenceKinds, resolveApis, resolveKinds, resolveStores } from "./source";

import type { Logger } from "@freelensapp/logger";

import type { Edge, Node, NodeProps, OnNodeDrag, OnNodesChange } from "@xyflow/react";
import type { MouseEvent, PointerEvent } from "react";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { CreateCustomResourceStore } from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { ResourceMapKind } from "./kinds";
import type { ResourceMapLane } from "./lanes";
import type { Layout, Point } from "./layout";
import type { ResourceMapExpand } from "./reach";
import type { ViewNode } from "./select-view";
import type { ResourceGraph, ResourceMapObjectRef } from "./types";

export interface ResourceMapProps {
  /**
   * The kinds on the map: every object of them in the selected namespaces, or those that are connected with another
   * kind. A custom resource says here how it is connected, and how to read its status.
   */
  kinds?: readonly ResourceMapKind[];
  /**
   * The objects on the map, in place of every object of `kinds`. They are shown in any namespace, also one that is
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
   * from Ingress to the pods and what they use. A kind in none of the lanes gets a column of its own by its relations.
   */
  lanes?: readonly ResourceMapLane[];
  /** What the frames hold together until the user chooses another grouping. The namespaces by default, and
   * nothing for a map of `objects`, so that those of any namespace stand around the one that connects them. */
  defaultGroupBy?: ResourceMapGroupBy;
  /**
   * Whether a click on an object opens its details. By default it does, except on a map of `objects`: that one stands
   * in the details of an object, which a click would replace. What is collapsed opens in either case.
   */
  opensDetails?: boolean;
  /** The most nodes to show at once. */
  maxNodes?: number;
  /** The most height the map takes, in pixels. A higher map scrolls, and a lower one takes only what it needs.
   * With `fill`, it takes the height that is left in its parent, a flex column. */
  height?: number | "fill";
  className?: string;
  "data-testid"?: string;
}

interface Dependencies {
  apiManager: ApiManager;
  createStore: CreateCustomResourceStore;
  subscribeStores: SubscribeStores;
  showDetails: ShowDetails;
  logger: Logger;
}

interface MapData {
  readonly graph: ResourceGraph;
  readonly isLoading: boolean;
  readonly failedKinds: readonly string[];
}

const updateInterval = 500;
const keyOfApi = (api: { kind: string; apiVersionWithGroup: string }) =>
  kindKeyOf({ kind: api.kind, apiVersion: api.apiVersionWithGroup });
const emptyData: MapData = { graph: { nodes: new Map(), edges: [] }, isLoading: true, failedKinds: [] };

const toRef = (object: ResourceMapObjectRef | KubeObject): ResourceMapObjectRef =>
  object instanceof KubeObject
    ? { apiVersion: object.apiVersion, kind: object.kind, name: object.getName(), namespace: object.getNs() }
    : object;

const placeholderText = {
  reference: undefined,
  missing: "Not found",
  unreadable: "Could not be read",
};

/** Without `onSelect`, a click on the node does nothing. */
type MapNodeData = {
  node: ViewNode;
  shortKind: string;
  isCurrent: boolean;
  onSelect?: (event: MouseEvent, node: ViewNode) => void;
};

/**
 * The hash of the content that the generators of Kustomize put after the name of a ConfigMap or a Secret. It tells one
 * generation from the next, so it stays visible when the name is too long.
 */
const generatorHash = /-[bcdfghkmt2456789]{10}$/;

const NodeName = ({ node: { kind, label } }: { node: ViewNode }) => {
  const hash = kind === "ConfigMap" || kind === "Secret" ? generatorHash.exec(label)?.[0] : undefined;

  return (
    <span className="name">
      <span className="base">{hash ? label.slice(0, -hash.length) : label}</span>
      {hash && <span className="hash">{hash}</span>}
    </span>
  );
};

/** The start of a line to a card below or above, on the side of its end, so that it does not go around the cards. */
const sameLane = "same-lane";

const ResourceMapNode = memo(({ data: { node, isCurrent, onSelect } }: NodeProps<Node<MapNodeData>>) => {
  const status = node.placeholder ? placeholderText[node.placeholder] : node.status;

  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button
        type="button"
        className={cssNames("ResourceMapNode nopan", node.type, node.health, node.placeholder, { current: isCurrent })}
        aria-current={isCurrent || undefined}
        style={nodeSizes.cards}
        disabled={!onSelect}
        title={[`${node.kind} ${node.label}`, node.namespace, status].filter(Boolean).join("\n")}
        aria-label={[node.kind, node.label, status].filter(Boolean).join(", ")}
        data-testid={`resource-map-node-${node.id}`}
        onClick={(event) => onSelect?.(event, node)}
      >
        <span className="kind">{node.kind}</span>
        <span className="status">{status}</span>
        <NodeName node={node} />
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
      <Handle id={sameLane} type="source" position={Position.Left} isConnectable={false} />
    </>
  );
});

const ResourceMapBead = memo(({ data: { node, shortKind, isCurrent, onSelect } }: NodeProps<Node<MapNodeData>>) => {
  const status = node.placeholder ? placeholderText[node.placeholder] : node.status;
  // A disabled button would keep the pointer from the node, which could not be dragged then.
  const [Bead, props] = onSelect
    ? (["button", { type: "button", onClick: (event: MouseEvent) => onSelect(event, node) }] as const)
    : (["div", { role: "img" }] as const);

  return (
    <Bead
      {...props}
      className={cssNames("ResourceMapBead nopan", node.type, node.health, node.placeholder, { current: isCurrent })}
      aria-current={isCurrent || undefined}
      style={nodeSizes.beads}
      title={[`${node.kind} ${node.label}`, node.namespace, status].filter(Boolean).join("\n")}
      aria-label={[node.kind, node.label, status].filter(Boolean).join(", ")}
      data-testid={`resource-map-node-${node.id}`}
    >
      <span className={cssNames("bead", { long: shortKind.length > 3 })}>
        {shortKind}
        <Handle type="target" position={Position.Top} isConnectable={false} />
        <Handle type="source" position={Position.Top} isConnectable={false} />
      </span>
      <NodeName node={node} />
    </Bead>
  );
});

type MapGroupData = { title: string; lanes: readonly LaneHeading[]; onCollapse?: () => void };

const ResourceMapGroup = memo(({ data: { title: group, lanes, onCollapse } }: NodeProps<Node<MapGroupData>>) => (
  <div className="ResourceMapGroup">
    <div className="title">
      {group}
      {onCollapse && <Icon material="unfold_less" small tooltip="Collapse" onClick={onCollapse} />}
    </div>
    {lanes.map(({ title, x }) => (
      <div key={x} className="lane" style={{ left: x, width: nodeSizes.cards.width }} title={title}>
        {title}
      </div>
    ))}
  </div>
));

// Not `group`, for which the library has a style of its own.
const nodeTypes = { cards: ResourceMapNode, beads: ResourceMapBead, namespace: ResourceMapGroup };

/** Turns a line right after its card, as the middle of a line over several lanes can be under a card. */
const stepOf = (from = 0, to = 0) => {
  const length = to - from - nodeSizes.cards.width;

  return length > 0 ? Math.min(0.5, 28 / length) : 0.5;
};

/** The space around the map in its canvas. */
const margin = 12;
const zoomLimits = { min: 0.05, max: 1.5 };
/** The cards and the beads are hard to read below this. A map that is wider scrolls instead. */
const readableZoom = 0.8;

const pointerOf = (event: globalThis.MouseEvent | globalThis.TouchEvent): Point => {
  const { clientX: x, clientY: y } = "clientX" in event ? event : event.changedTouches[0];

  return { x, y };
};

/**
 * Gives the elements that did not change as the same objects as before. The library renders and measures every new
 * object again, and a change in the cluster makes all of them new.
 */
const useUnchanged = <T extends { id: string }>(items: T[]): T[] => {
  const previous = useRef<ReadonlyMap<string, T>>(new Map());
  const kept = useMemo(
    () =>
      items.map((item) => {
        const before = previous.current.get(item.id);

        return before && compareStructural(before, item) ? before : item;
      }),
    [items],
  );

  useEffect(() => {
    previous.current = new Map(kept.map((item) => [item.id, item]));
  }, [kept]);

  return kept;
};

const limitZoom = (zoom: number) => Math.min(zoomLimits.max, Math.max(zoomLimits.min, zoom));

const NonInjectedResourceMap = ({
  kinds: entries = [],
  objects,
  expand = "none",
  current,
  exclude,
  defaultStyle = objects ? "beads" : "cards",
  lanes: ownLanes,
  defaultGroupBy = objects ? "none" : "namespace",
  opensDetails = !objects,
  maxNodes = 300,
  height = 480,
  className,
  "data-testid": testId = "resource-map",
  apiManager,
  createStore,
  subscribeStores,
  showDetails,
  logger,
}: Dependencies & ResourceMapProps) => {
  const canvasRef = useRef<HTMLDivElement>(null);
  /** The namespace that the user opened last, which the map moves to. */
  const [opened, setOpened] = useState<string>();
  const [data, setData] = useState(emptyData);
  const [style, setStyle] = useState(defaultStyle);
  const [groupBy, setGroupBy] = useState(defaultGroupBy);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  // The lists come as new arrays with every render of the parent, so their content decides whether to load again.
  const refs = objects?.map(toRef);
  const failedReaders = useRef(new Set<string>());
  const content = contentOf(entries, {
    lanes: ownLanes,
    onError: (reader, error) => {
      if (failedReaders.current.has(reader)) return;

      failedReaders.current.add(reader);
      logger.error(`[RESOURCE-MAP]: ${reader} failed: ${String(error)}`);
    },
  });
  const { mainKinds, connectedKinds, lanes } = content;
  const kinds = [...mainKinds, ...connectedKinds];
  const sourceKey = JSON.stringify([content.key, refs, expand]);
  const contentRef = useRef(content);

  contentRef.current = content;

  useEffect(() => {
    let stop = noop;
    const show = (apis: ReturnType<typeof resolveApis>) => {
      const stores = resolveStores(apis, { apiManager, createStore, isOwn: Boolean(refs) });
      const loadedKinds = new Set(stores.map((store) => keyOfApi(store.api)));
      const unsubscribe = subscribeStores(stores, { namespaces: refs && namespacesOf(refs), onLoadFailure: noop });
      const stopReaction = reaction(
        (): MapData => {
          if (stores.some((store) => !store.isLoaded && !store.failedLoading)) return emptyData;

          const failed = stores.filter((store) => store.loadErrors.length > 0).map((store) => store.api);
          const failedKinds = new Set(failed.map(keyOfApi));
          const graph = buildGraph({
            objects: stores.flatMap((store) => (refs ? store.items.slice() : store.contextItems)),
            refs,
            referenceKinds: refs ? referenceKinds : referenceKinds.intersection(new Set(kinds.map(kindKeyOf))),
            linkOf: (ref) => apiManager.lookupApiLink(ref),
            relations: contentRef.current.relations,
            statuses: contentRef.current.statuses,
            isListed: (key) => loadedKinds.has(key) && !failedKinds.has(key),
          });

          return {
            // The graph is reached from every seed through the hidden kinds, which the view leaves out afterwards.
            graph: refs ? reach(graph, refs, expand) : reachFrom(graph, mainKinds),
            isLoading: false,
            failedKinds: failed.map((api) => api.kind),
          };
        },
        setData,
        // Every event of a watch changes the items: a busy cluster would otherwise rebuild the map many times a second.
        { delay: updateInterval, fireImmediately: true },
      );

      return () => {
        stopReaction();
        unsubscribe();
      };
    };

    // The API of a custom resource is known only once its definition is loaded, which can be after the map shows up.
    const stopApis = reaction(
      () => resolveApis({ kinds, objects: refs, expand, apiManager }),
      (apis) => {
        stop();
        setData(emptyData);
        stop = show(apis);
      },
      { equals: compareShallow, fireImmediately: true },
    );

    return () => {
      stopApis();
      stop();
    };
  }, [sourceKey]);

  const excludedKey = exclude?.map((object) => nodeId(toRef(object))).join("\n");
  const view = useMemo(() => {
    const { hiddenKinds } = resolveKinds({ kinds, objects: refs, expand });

    return selectView(data.graph, {
      hiddenKinds,
      collapsePods: style === "cards",
      excluded: excludedKey ? new Set(excludedKey.split("\n")) : undefined,
      expanded,
      maxNodes,
    });
  }, [data.graph, excludedKey, expanded, maxNodes, sourceKey, style]);

  const toggle = useCallback((id: string) => {
    setExpanded((current) => {
      const next = new Set(current);

      if (!next.delete(id)) next.add(id);

      return next;
    });
  }, []);

  const onSelect = useCallback(
    (event: MouseEvent, node: ViewNode) => {
      // An open details drawer closes on a click outside it, unless the click is marked as handled.
      event.preventDefault();

      if (node.type === "object") {
        showDetails(node.selfLink, false);
      } else {
        toggle(node.id);
        if (node.type === "namespace") setOpened(node.label);
      }
    },
    [showDetails, toggle],
  );

  const [canvasWidth, setCanvasWidth] = useState(0);
  /** Where the user dragged beads to, for as long as the map is open and looks the same. */
  const [moves, setMoves] = useState({ layoutKey: "", beads: noMovedBeads });
  const [resets, setResets] = useState(0);
  const layoutKey = `${resets} ${sourceKey}`;
  const movedBeads = moves.layoutKey === layoutKey ? moves.beads : noMovedBeads;
  const resetLayout = () => setResets((count) => count + 1);
  /** With the scrollbar, so that the layout does not depend on whether there is one. */
  const [outerWidth, setOuterWidth] = useState(0);
  const previousLayout = useRef<Layout>(undefined);
  const layout = useMemo(
    () =>
      layoutView(view, {
        style,
        lanes,
        groupBy,
        maxWidth: Math.max(1, outerWidth - 4 * margin) / readableZoom,
        pinned: movedBeads,
        previous: previousLayout.current,
      }),
    // Not with every move of a bead, which changes nothing else on the map.
    [view, style, content.key, groupBy, outerWidth, layoutKey],
  );

  previousLayout.current = layout;

  const currentId = current && nodeId(toRef(current));
  const laidOutNodes = useMemo(
    (): Node[] => [
      ...layout.groups.map(({ title, lanes: headings, x, y, width, height }) => ({
        id: `group:${title}`,
        type: "namespace",
        position: { x, y },
        width,
        height,
        draggable: false,
        zIndex: -1,
        data: {
          title,
          lanes: headings,
          onCollapse:
            view.collapsed && groupBy === "namespace"
              ? () => {
                  toggle(`namespace:${title}`);
                  setOpened(undefined);
                }
              : undefined,
        },
      })),
      ...view.nodes.map((node) => ({
        id: node.id,
        type: style as string,
        position: layout.positions.get(node.id) as { x: number; y: number },
        ...nodeSizes[style],
        style: { pointerEvents: "none" as const },
        data: {
          node,
          shortKind: shortKindOf(node.kind, content.shortNames.get(kindKeyOf(node))),
          isCurrent: node.id === currentId,
          onSelect:
            node.type !== "object" || (opensDetails && node.selfLink && node.id !== currentId) ? onSelect : undefined,
        },
      })),
    ],
    [view, layout, style, content.key, groupBy, currentId, opensDetails, onSelect, toggle],
  );

  const placed = useMemo(() => placeMovedBeads(layout, movedBeads), [layout, movedBeads]);
  const placedNodes = useMemo(
    (): Node[] =>
      laidOutNodes.map((node) => {
        const position = placed.positions.get(node.id);

        // With its size, the library keeps the ends of the lines; it would measure them again with every move.
        return position ? { ...node, position, measured: nodeSizes.beads } : node;
      }),
    [laidOutNodes, placed],
  );

  const nodes = useUnchanged(placedNodes);

  const viewEdges = useMemo(
    (): Edge[] =>
      view.edges.map(({ id, source, target, label }) => {
        const [from, to] = [layout.positions.get(source)?.x, layout.positions.get(target)?.x];

        return {
          id,
          source,
          target,
          className: label.replaceAll(" ", "-"),
          ...(style === "cards"
            ? {
                type: "smoothstep",
                markerEnd: { type: MarkerType.ArrowClosed, color: "var(--textColorPrimary)" },
                ...(from === to
                  ? { sourceHandle: sameLane, pathOptions: { offset: 14 } }
                  : { pathOptions: { stepPosition: stepOf(from, to) } }),
              }
            : { type: "straight" }),
        };
      }),
    [view, layout, style],
  );

  const edges = useUnchanged(viewEdges);

  // The map goes to its beginning when it shows up, when the user opens or closes a part of it, and when it gets other
  // namespaces, but not with every change in the cluster: it would move away under the pointer.
  const namespacesKey = [...new Set(view.nodes.map((node) => node.namespace ?? node.id))].sort().join(" ");
  const isEmpty = view.nodes.length === 0;

  const labels = useMemo(() => sharedLabels(data.graph), [data.graph]);
  const groupings: { value: ResourceMapGroupBy; label: string }[] = [
    { value: "none", label: "No groups" },
    { value: "namespace", label: "Namespace" },
    ...(style === "beads" ? [{ value: "kind" as const, label: "Kind" }] : []),
    ...labels.map((label) => ({ value: `label:${label}` as const, label })),
  ];

  /** The zoom that the user chose. Until then it follows the width of the canvas. */
  const [chosenZoom, setChosenZoom] = useState<number>();
  const zoom =
    chosenZoom ?? Math.min(1, Math.max(readableZoom, (canvasWidth - 2 * margin) / Math.max(1, layout.width)));

  /** The bead under the pointer: its position as the library has it, and where the canvas was scrolled to before. */
  const dragRef = useRef<{ id: string; position: Point; pointer: Point; left: number; top: number; frame: number }>(
    undefined,
  );

  /** The library does not know that the canvas can scroll under the pointer. */
  const placeDraggedBead = () => {
    const [canvas, drag] = [canvasRef.current, dragRef.current];

    if (!canvas || !drag) return;

    const { id } = drag;
    const position = {
      x: drag.position.x + (canvas.scrollLeft - drag.left) / zoom,
      y: drag.position.y + (canvas.scrollTop - drag.top) / zoom,
    };
    const map = {
      width: Math.max(placed.width, (canvas.clientWidth - 2 * margin) / zoom),
      height: Math.max(placed.height, (canvas.clientHeight - 2 * margin) / zoom),
    };

    setMoves((current) => ({
      layoutKey,
      beads: moveBead(current.layoutKey === layoutKey ? current.beads : noMovedBeads, layout, { id, position, map }),
    }));
  };

  /** Scrolls the canvas while the bead is held at its edge. Every scroll places the bead again. */
  const scrollAtEdge = (elapsed: number) => {
    const [canvas, drag] = [canvasRef.current, dragRef.current];
    const bead = drag && placed.positions.get(drag.id);

    if (!canvas || !drag || !bead) return;

    const { left, top } = canvas.getBoundingClientRect();
    const x = margin + bead.x * zoom - canvas.scrollLeft;
    const y = margin + bead.y * zoom - canvas.scrollTop;
    const { width, height: beadHeight } = nodeSizes.beads;

    canvas.scrollBy(
      elapsed * scrollSpeedOf(canvas.clientWidth, drag.pointer.x - left, x, x + width * zoom),
      elapsed * scrollSpeedOf(canvas.clientHeight, drag.pointer.y - top, y, y + beadHeight * zoom),
    );
  };

  const scrollAtEdgeRef = useRef(scrollAtEdge);

  scrollAtEdgeRef.current = scrollAtEdge;

  const stopDrag = useCallback(() => {
    if (dragRef.current) cancelAnimationFrame(dragRef.current.frame);
    dragRef.current = undefined;
  }, []);

  useEffect(() => stopDrag, [stopDrag]);

  // The library does not tell when it gives up a drag because the node is gone.
  useEffect(() => {
    if (dragRef.current && !layout.positions.has(dragRef.current.id)) stopDrag();
  }, [layout, stopDrag]);

  const onNodeDragStart: OnNodeDrag = (event, { id, position }) => {
    const { scrollLeft: left = 0, scrollTop: top = 0 } = canvasRef.current ?? {};
    let before = performance.now();
    const onFrame = (now: number) => {
      if (!dragRef.current) return;

      scrollAtEdgeRef.current(Math.min(50, Math.max(0, now - before)));
      before = now;
      dragRef.current.frame = requestAnimationFrame(onFrame);
    };

    stopDrag();
    dragRef.current = { id, position, pointer: pointerOf(event), left, top, frame: requestAnimationFrame(onFrame) };
  };

  const onNodeDrag: OnNodeDrag = (event) => {
    if (dragRef.current) dragRef.current.pointer = pointerOf(event);
  };

  const onNodesChange: OnNodesChange = (changes) => {
    for (const change of changes) {
      if (change.type !== "position" || !change.position || change.id !== dragRef.current?.id) continue;

      dragRef.current.position = change.position;
      placeDraggedBead();
    }
  };

  /** Zooms around a point of the canvas, its middle by default. */
  const zoomTo = (next: number, point?: { x: number; y: number }) => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const { x, y } = point ?? { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 };
    const limited = limitZoom(next);
    const scale = limited / zoom;
    const [left, top] = [canvas.scrollLeft, canvas.scrollTop];

    // The canvas can scroll as far as the new size only once that is rendered.
    flushSync(() => setChosenZoom(limited));
    canvas.scrollTo((left + x - margin) * scale - x + margin, (top + y - margin) * scale - y + margin);
  };

  const fitAll = () => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    // The canvas is as low as the map, so the height it could take counts.
    const canvasHeight =
      height === "fill"
        ? canvas.clientHeight
        : height - (canvas.parentElement?.querySelector(".header")?.clientHeight ?? 0);

    zoomTo(Math.min(1, (canvas.clientWidth - 2 * margin) / placed.width, (canvasHeight - 2 * margin) / placed.height));
  };

  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const observer = new ResizeObserver(() => {
      setCanvasWidth(canvas.clientWidth);
      setOuterWidth(canvas.offsetWidth);
    });

    observer.observe(canvas);

    return () => observer.disconnect();
  }, [isEmpty]);

  const zoomToRef = useRef(zoomTo);
  const zoomRef = useRef(zoom);

  zoomToRef.current = zoomTo;
  zoomRef.current = zoom;

  // The wheel scrolls; with Ctrl or a pinch it zooms. React listens passively, which cannot keep the page from zooming.
  useEffect(() => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;

      const { left, top } = canvas.getBoundingClientRect();

      event.preventDefault();
      zoomToRef.current(zoomRef.current * 2 ** (-event.deltaY * 0.01), {
        x: event.clientX - left,
        y: event.clientY - top,
      });
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => canvas.removeEventListener("wheel", onWheel);
  }, [isEmpty]);

  /** Dragging the background scrolls too. */
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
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
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const canvas = event.currentTarget;

    if (canvas.hasPointerCapture(event.pointerId)) canvas.scrollBy(-event.movementX, -event.movementY);
  };

  useEffect(() => setChosenZoom(undefined), [sourceKey, style, groupBy]);

  useEffect(() => {
    if (isEmpty) return;

    const frame = requestAnimationFrame(() => {
      const box = layout.groups.find((group) => group.title === opened);

      canvasRef.current?.scrollTo((box?.x ?? 0) * zoomRef.current, (box?.y ?? 0) * zoomRef.current);
    });

    return () => cancelAnimationFrame(frame);
  }, [isEmpty, expanded, namespacesKey, sourceKey, style, groupBy]);

  return (
    <div
      className={cssNames("ResourceMap", { fill: height === "fill" }, className)}
      style={{ maxHeight: height === "fill" ? undefined : height }}
      data-testid={testId}
    >
      <div className="header">
        <p className="summary" data-testid={`${testId}-summary`}>
          {!data.isLoading && `${view.total} objects`}
          {view.omitted > 0 && `, ${view.omitted} not shown: select fewer namespaces to see them`}
          {data.failedKinds.length > 0 && (
            <span className="failed">{`Could not list: ${data.failedKinds.join(", ")}`}</span>
          )}
        </p>
        {!isEmpty && (
          <div className="toolbar">
            <select
              aria-label="Group by"
              title="Group by"
              value={groupings.some(({ value }) => value === groupBy) ? groupBy : "namespace"}
              onChange={(event) => {
                setGroupBy(event.target.value as ResourceMapGroupBy);
                resetLayout();
              }}
              data-testid={`${testId}-group-by`}
            >
              {groupings.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <Icon
              material={style === "cards" ? "bubble_chart" : "view_agenda"}
              small
              tooltip={style === "cards" ? "Show as beads" : "Show as cards"}
              onClick={() => {
                setStyle(style === "cards" ? "beads" : "cards");
                resetLayout();
              }}
              data-testid={`${testId}-style`}
            />
            {expanded.size > 0 && (
              <Icon material="unfold_less" small tooltip="Collapse all" onClick={() => setExpanded(new Set())} />
            )}
            {placed.positions.size > 0 && (
              <Icon
                material="restart_alt"
                small
                tooltip="Reset layout"
                onClick={resetLayout}
                data-testid={`${testId}-reset-layout`}
              />
            )}
            <Icon material="add" small tooltip="Zoom in" onClick={() => zoomTo(zoom * 1.2)} />
            <Icon material="remove" small tooltip="Zoom out" onClick={() => zoomTo(zoom / 1.2)} />
            <Icon material="fit_screen" small tooltip="Fit" onClick={fitAll} />
          </div>
        )}
      </div>
      {data.isLoading ? (
        <Spinner center />
      ) : isEmpty ? (
        <p className="empty">No resources to show</p>
      ) : (
        <div
          className="canvas"
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onScroll={placeDraggedBead}
        >
          <div
            className="content"
            style={{ width: placed.width * zoom + 2 * margin, height: placed.height * zoom + 2 * margin }}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              // The column of a card says what it is, so the cards stay in place.
              nodesDraggable={style === "beads"}
              nodeDragThreshold={4}
              onNodeDragStart={onNodeDragStart}
              onNodeDrag={onNodeDrag}
              onNodeDragStop={stopDrag}
              // It would move the viewport, but the canvas scrolls here.
              autoPanOnNodeDrag={false}
              nodesConnectable={false}
              nodesFocusable={false}
              edgesFocusable={false}
              elementsSelectable={false}
              // The canvas scrolls and zooms, so that it has scrollbars and passes the wheel on at its edges.
              viewport={{ x: margin, y: margin, zoom }}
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

const InjectedResourceMap = withInjectables<Dependencies, ResourceMapProps>(NonInjectedResourceMap, {
  getProps: (di, props) => ({
    ...props,
    apiManager: di.inject(apiManagerInjectable),
    createStore: di.inject(createCustomResourceStoreInjectable),
    subscribeStores: di.inject(subscribeStoresInjectable),
    showDetails: di.inject(showDetailsInjectable),
    logger: di.inject(loggerInjectionToken),
  }),
});

/** A map of objects of the cluster and the relations between them. */
export const ResourceMap = (props: ResourceMapProps) => (
  <ReactFlowProvider>
    <InjectedResourceMap {...props} />
  </ReactFlowProvider>
);
