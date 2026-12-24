/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./resource-map.scss";

import { Icon } from "@freelensapp/icon";
import { KubeObject } from "@freelensapp/kube-object";
import { Spinner } from "@freelensapp/spinner";
import { cssNames, noop } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { reaction } from "mobx";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import createCustomResourceStoreInjectable from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { buildGraph, nodeId } from "./build-graph";
import { type ResourceMapGroupBy, sharedLabels } from "./grouping";
import { type Box, type LaneHeading, layoutView, nodeSizes, type ResourceMapStyle } from "./layout";
import { reach } from "./reach";
import { selectView } from "./select-view";
import { namespacesOf, referenceKinds, resolveKinds, resolveStores } from "./source";

import type { Edge, Node, NodeProps } from "@xyflow/react";
import type { MouseEvent } from "react";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { CreateCustomResourceStore } from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { ResourceMapLane } from "./lanes";
import type { ResourceMapExpand } from "./reach";
import type { ViewNode } from "./select-view";
import type { ResourceGraph, ResourceMapKindRef, ResourceMapObjectRef, ResourceMapRelation } from "./types";

export interface ResourceMapProps {
  /** The kinds on the map: every object of them in the selected namespaces. */
  kinds?: readonly ResourceMapKindRef[];
  /**
   * The objects on the map, in place of every object of `kinds`. They are shown in any namespace, also one that is
   * not selected.
   */
  objects?: readonly (ResourceMapObjectRef | KubeObject)[];
  /** How far a map of `objects` goes from them. `none` by default. */
  expand?: ResourceMapExpand;
  /** Objects to leave out. */
  exclude?: readonly (ResourceMapObjectRef | KubeObject)[];
  /** The relations of custom resources, which the map does not know. */
  relations?: readonly ResourceMapRelation[];
  /** How the map looks until the user switches it. `cards` by default. */
  defaultStyle?: ResourceMapStyle;
  /**
   * The columns of the cards, from left to right, and the kinds in each. By default the columns of the built-in kinds,
   * from Ingress to the pods and what they use. A kind in none of the lanes gets a column of its own by its relations.
   */
  lanes?: readonly ResourceMapLane[];
  /** What the frames hold together until the user chooses another grouping. The namespaces by default. */
  defaultGroupBy?: ResourceMapGroupBy;
  /** The most nodes to show at once. */
  maxNodes?: number;
  /** The height of the map in pixels. */
  height?: number;
  className?: string;
  "data-testid"?: string;
}

interface Dependencies {
  apiManager: ApiManager;
  createStore: CreateCustomResourceStore;
  subscribeStores: SubscribeStores;
  showDetails: ShowDetails;
}

interface MapData {
  readonly graph: ResourceGraph;
  readonly isLoading: boolean;
  readonly failedKinds: readonly string[];
}

const updateInterval = 500;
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

type MapNodeData = { node: ViewNode; onSelect: (event: MouseEvent, node: ViewNode) => void };

const ResourceMapNode = memo(({ data: { node, onSelect } }: NodeProps<Node<MapNodeData>>) => {
  const status = node.placeholder ? placeholderText[node.placeholder] : node.status;
  const isAction = node.type !== "object" || Boolean(node.selfLink);

  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <button
        type="button"
        className={cssNames("ResourceMapNode nopan", node.type, node.health, node.placeholder)}
        style={nodeSizes.cards}
        disabled={!isAction}
        title={[`${node.kind} ${node.label}`, node.namespace, status].filter(Boolean).join("\n")}
        aria-label={[node.kind, node.label, status].filter(Boolean).join(", ")}
        data-testid={`resource-map-node-${node.id}`}
        onClick={(event) => onSelect(event, node)}
      >
        <span className="kind">{node.kind}</span>
        <span className="status">{status}</span>
        <span className="name">{node.label}</span>
      </button>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </>
  );
});

/** The letters of a bead: the capitals of the kind, such as `CM` of a ConfigMap. */
const initialsOf = (kind: string) => kind.replaceAll(/[^A-Z]/g, "").slice(0, 3) || kind.slice(0, 1).toUpperCase();

const ResourceMapBead = memo(({ data: { node, onSelect } }: NodeProps<Node<MapNodeData>>) => {
  const status = node.placeholder ? placeholderText[node.placeholder] : node.status;

  return (
    <button
      type="button"
      className={cssNames("ResourceMapBead nopan", node.type, node.health, node.placeholder)}
      style={nodeSizes.beads}
      disabled={node.type === "object" && !node.selfLink}
      title={[`${node.kind} ${node.label}`, node.namespace, status].filter(Boolean).join("\n")}
      aria-label={[node.kind, node.label, status].filter(Boolean).join(", ")}
      data-testid={`resource-map-node-${node.id}`}
      onClick={(event) => onSelect(event, node)}
    >
      <span className="bead">
        {initialsOf(node.kind)}
        <Handle type="target" position={Position.Top} isConnectable={false} />
        <Handle type="source" position={Position.Top} isConnectable={false} />
      </span>
      <span className="name">{node.label}</span>
    </button>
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

/** Shows the box as large as it fits, or its beginning when it would be too small to read. */
const viewportOf = (box: Box, canvas: { clientWidth: number; clientHeight: number }) => {
  const margin = 12;
  const [width, height] = [canvas.clientWidth - 2 * margin, canvas.clientHeight - 2 * margin];
  const zoom = Math.min(1, Math.max(0.45, Math.min(width / box.width, height / box.height)));

  return {
    x: margin + Math.max(0, (width - box.width * zoom) / 2) - box.x * zoom,
    y: margin + Math.max(0, (height - box.height * zoom) / 2) - box.y * zoom,
    zoom,
  };
};

const NonInjectedResourceMap = ({
  kinds,
  objects,
  expand = "none",
  exclude,
  relations,
  defaultStyle = "cards",
  lanes,
  defaultGroupBy = "namespace",
  maxNodes = 300,
  height = 480,
  className,
  "data-testid": testId = "resource-map",
  apiManager,
  createStore,
  subscribeStores,
  showDetails,
}: Dependencies & ResourceMapProps) => {
  const flow = useReactFlow();
  const canvasRef = useRef<HTMLDivElement>(null);
  /** The namespace that the user opened last, which the map moves to. */
  const [opened, setOpened] = useState<string>();
  const [data, setData] = useState(emptyData);
  const [style, setStyle] = useState(defaultStyle);
  const [groupBy, setGroupBy] = useState(defaultGroupBy);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  // The lists come as new arrays with every render of the parent, so their content decides whether to load again.
  const refs = objects?.map(toRef);
  const sourceKey = JSON.stringify([kinds, refs, expand]);
  const relationsRef = useRef(relations);

  relationsRef.current = relations;

  useEffect(() => {
    const stores = resolveStores({ kinds: kinds ?? [], objects: refs, expand, apiManager, createStore });
    const loadedKinds = new Set(stores.map((store) => store.api.kind));

    setData(emptyData);

    const unsubscribe = subscribeStores(stores, { namespaces: refs && namespacesOf(refs), onLoadFailure: noop });
    const stopReaction = reaction(
      (): MapData => {
        if (stores.some((store) => !store.isLoaded && !store.failedLoading)) return emptyData;

        const failedKinds = stores.filter((store) => store.loadErrors.length > 0).map((store) => store.api.kind);
        const graph = buildGraph({
          objects: stores.flatMap((store) => (refs ? store.items.slice() : store.contextItems)),
          refs,
          referenceKinds: refs || kinds?.some((ref) => referenceKinds.has(ref.kind)) ? referenceKinds : new Set(),
          relations: relationsRef.current ?? [],
          isListed: (kind) => loadedKinds.has(kind) && !failedKinds.includes(kind),
        });
        // The graph is reached from every seed through the hidden kinds, which the view leaves out afterwards.
        return { graph: refs ? reach(graph, refs, expand) : graph, isLoading: false, failedKinds };
      },
      setData,
      // Every event of a watch changes the items: a busy cluster would otherwise rebuild the map many times a second.
      { delay: updateInterval, fireImmediately: true },
    );

    return () => {
      stopReaction();
      unsubscribe();
    };
  }, [sourceKey]);

  const excludedKey = exclude?.map((object) => nodeId(toRef(object))).join("\n");
  const view = useMemo(() => {
    const { hiddenKinds } = resolveKinds({ kinds: kinds ?? [], objects: refs, expand });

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

  const lanesKey = JSON.stringify(lanes);
  const layout = useMemo(() => layoutView(view, { style, lanes, groupBy }), [view, style, lanesKey, groupBy]);

  const nodes = useMemo(
    () => [
      ...layout.groups.map(({ title, lanes: headings, x, y, width, height }) => ({
        id: `group:${title}`,
        type: "namespace",
        position: { x, y },
        width,
        height,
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
        data: { node, onSelect },
      })),
    ],
    [view, layout, style, groupBy, onSelect, toggle],
  );

  const edges = useMemo(
    (): Edge[] =>
      view.edges.map(({ id, source, target, label }) => ({
        id,
        source,
        target,
        className: label.replaceAll(" ", "-"),
        ...(style === "cards"
          ? {
              type: "smoothstep",
              markerEnd: { type: MarkerType.ArrowClosed, color: "var(--textColorPrimary)" },
              pathOptions: { stepPosition: stepOf(layout.positions.get(source)?.x, layout.positions.get(target)?.x) },
            }
          : { type: "straight" }),
      })),
    [view, layout, style],
  );

  // The map is fitted when it shows up, when the user opens or closes a part of it, and when it gets other
  // namespaces, but not with every change in the cluster: it would move away under the pointer.
  const namespacesKey = [...new Set(view.nodes.map((node) => node.namespace ?? node.id))].sort().join(" ");
  const isEmpty = view.nodes.length === 0;

  const labels = useMemo(() => sharedLabels(data.graph), [data.graph]);
  const groupings: { value: ResourceMapGroupBy; label: string }[] = [
    { value: "namespace", label: "Namespace" },
    ...(style === "beads" ? [{ value: "kind" as const, label: "Kind" }] : []),
    ...labels.map((label) => ({ value: `label:${label}` as const, label })),
  ];

  const fit = (box: Box = { x: 0, y: 0, ...layout }) => {
    if (canvasRef.current) void flow.setViewport(viewportOf(box, canvasRef.current));
  };

  useEffect(() => {
    if (isEmpty) return;

    const frame = requestAnimationFrame(() => fit(layout.groups.find((group) => group.title === opened)));

    return () => cancelAnimationFrame(frame);
  }, [flow, isEmpty, expanded, namespacesKey, sourceKey, style, groupBy]);

  return (
    <div className={cssNames("ResourceMap", className)} style={{ height }} data-testid={testId}>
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
              onChange={(event) => setGroupBy(event.target.value as ResourceMapGroupBy)}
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
              onClick={() => setStyle(style === "cards" ? "beads" : "cards")}
              data-testid={`${testId}-style`}
            />
            {expanded.size > 0 && (
              <Icon material="unfold_less" small tooltip="Collapse all" onClick={() => setExpanded(new Set())} />
            )}
            <Icon material="add" small tooltip="Zoom in" onClick={() => void flow.zoomIn()} />
            <Icon material="remove" small tooltip="Zoom out" onClick={() => void flow.zoomOut()} />
            <Icon material="fit_screen" small tooltip="Fit" onClick={() => fit()} />
          </div>
        )}
      </div>
      {data.isLoading ? (
        <Spinner center />
      ) : isEmpty ? (
        <p className="empty">No resources to show</p>
      ) : (
        <div className="canvas" ref={canvasRef}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            onlyRenderVisibleElements
            minZoom={0.05}
            maxZoom={1.5}
            // The wheel scrolls the page the map is on; with Ctrl or a pinch it zooms.
            zoomOnScroll={false}
            preventScrolling={false}
          />
        </div>
      )}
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
  }),
});

/** A map of objects of the cluster and the relations between them. */
export const ResourceMap = (props: ResourceMapProps) => (
  <ReactFlowProvider>
    <InjectedResourceMap {...props} />
  </ReactFlowProvider>
);
