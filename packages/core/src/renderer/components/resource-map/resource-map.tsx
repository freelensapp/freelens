/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./resource-map.scss";

import { Spinner } from "@freelensapp/spinner";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { ReactFlow, ReactFlowProvider } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import apiManagerInjectable from "../../../common/k8s-api/api-manager/manager.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import showDetailsInjectable from "../kube-detail-params/show-details.injectable";
import { type ResourceMapGroupBy, sharedLabels } from "./grouping";
import { layoutView } from "./layout";
import { MapSummary } from "./map-summary";
import { MapToolbar } from "./map-toolbar";
import { selectView } from "./select-view";
import { type ResourceMapKind, resolveKinds } from "./source";
import { canvasMargin, dragToScroll, useMapCanvas, useZoom, zoomLimits } from "./use-map-canvas";
import { type MapDataDependencies, useMapData } from "./use-map-data";
import { nodeTypes, useMapElements } from "./use-map-elements";

import type { MouseEvent } from "react";

import type { ShowDetails } from "../kube-detail-params/show-details.injectable";
import type { ResourceMapLane } from "./lanes";
import type { ViewNode } from "./select-view";

export interface ResourceMapProps {
  /**
   * The kinds on the map: every object of them in the selected namespaces, or those that are connected with another
   * kind.
   */
  kinds: readonly ResourceMapKind[];
  /**
   * The columns of the cards, from left to right, and the kinds in each. By default the columns of the built-in kinds,
   * from Ingress to the pods and what they use. A kind in none of the lanes gets a column of its own by its relations.
   */
  lanes?: readonly ResourceMapLane[];
  /** What the frames hold together until the user chooses another grouping. */
  defaultGroupBy?: ResourceMapGroupBy;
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

interface Dependencies extends MapDataDependencies {
  showDetails: ShowDetails;
}

const namespaceNodePrefix = "namespace:";
const nothingOpened: ReadonlySet<string> = new Set();

const NonInjectedResourceMap = ({
  kinds,
  lanes,
  defaultGroupBy = "namespace",
  maxNodes = 300,
  height = 480,
  className,
  "data-testid": testId = "resource-map",
  showDetails,
  ...dependencies
}: Dependencies & ResourceMapProps) => {
  // The lists can come as new arrays with every render of the parent, so their content decides whether to load again.
  const kindsKey = JSON.stringify(kinds);
  const lanesKey = JSON.stringify(lanes);
  const resolvedKinds = useMemo(() => resolveKinds(kinds), [kindsKey]);
  const { hiddenKinds } = resolvedKinds;
  const data = useMapData(resolvedKinds, dependencies);

  /** The ids of the nodes that the user opened: the pods of a workload, or a namespace. */
  const [expanded, setExpanded] = useState(nothingOpened);
  /** Where the map goes to: to the frame of a namespace, or to its beginning. A new object goes there again. */
  const [target, setTarget] = useState<{ namespace?: string }>({});
  const [chosenGroupBy, setChosenGroupBy] = useState(defaultGroupBy);

  const labels = useMemo(() => sharedLabels(data.graph, hiddenKinds), [data.graph, hiddenKinds]);
  const isOffered = !chosenGroupBy.startsWith("label:") || labels.some((label) => chosenGroupBy === `label:${label}`);
  // The objects with the label can be gone, or in a namespace that is no longer selected.
  const groupBy = isOffered ? chosenGroupBy : "namespace";

  const { canvas, setCanvas, setChosenZoom, maxMapWidth, zoomFor } = useMapCanvas();
  const view = useMemo(
    () => selectView(data.graph, { hiddenKinds, expanded, maxNodes }),
    [data.graph, hiddenKinds, expanded, maxNodes],
  );
  const layout = useMemo(
    () => layoutView(view, { lanes, groupBy, maxWidth: maxMapWidth }),
    [view, lanesKey, groupBy, maxMapWidth],
  );
  const zoom = zoomFor(layout.width);
  const { zoomTo, fit } = useZoom({ canvas, zoom, setChosenZoom });

  const openedNamespaces = useMemo(
    () =>
      view.collapsed && groupBy === "namespace"
        ? new Set(
            [...expanded]
              .filter((id) => id.startsWith(namespaceNodePrefix))
              .map((id) => id.slice(namespaceNodePrefix.length)),
          )
        : nothingOpened,
    [view.collapsed, groupBy, expanded],
  );
  // A namespace that the user opened stays so when the map becomes small enough to show all of them.
  const canCollapse = [...expanded].some((id) => view.collapsed || !id.startsWith(namespaceNodePrefix));
  const onSelect = useCallback(
    (event: MouseEvent, node: ViewNode) => {
      // An open details drawer closes on a click outside it, unless the click is marked as handled.
      event.preventDefault();

      if (node.type === "object") {
        showDetails(node.selfLink, false);

        return;
      }

      setExpanded((current) => new Set(current).add(node.id));
      if (node.type === "namespace") setTarget({ namespace: node.label });
    },
    [showDetails],
  );
  const onCollapse = useCallback((namespace: string) => {
    setExpanded((current) => new Set([...current].filter((id) => id !== `${namespaceNodePrefix}${namespace}`)));
    setTarget({});
  }, []);
  const { nodes, edges } = useMapElements({ view, layout, openedNamespaces, onCollapse, onSelect });

  const latest = useRef({ layout, zoom });

  latest.current = { layout, zoom };

  // Only the user moves the map: with a change in the cluster it would move away under the pointer.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const { layout, zoom } = latest.current;
      const box = layout.groups.find(({ title }) => title === target.namespace);

      canvas?.scrollTo((box?.x ?? 0) * zoom, (box?.y ?? 0) * zoom);
    });

    return () => cancelAnimationFrame(frame);
  }, [canvas, target, data.selection, kindsKey, groupBy]);

  useEffect(() => setChosenZoom(undefined), [kindsKey, groupBy]);

  const headerRef = useRef<HTMLDivElement>(null);
  // A map that is lower than it could be has a canvas that is as low.
  const fitHeight = height === "fill" ? undefined : height - (headerRef.current?.clientHeight ?? 0);

  return (
    <div
      className={cssNames("ResourceMap", { fill: height === "fill" }, className)}
      style={{ maxHeight: height === "fill" ? undefined : height }}
      data-testid={testId}
    >
      <div className="header" ref={headerRef}>
        <MapSummary data={data} view={view} data-testid={`${testId}-summary`} />
        {view.nodes.length > 0 && (
          <MapToolbar
            labels={labels}
            groupBy={groupBy}
            onGroupBy={setChosenGroupBy}
            onCollapseAll={
              canCollapse
                ? () => {
                    setExpanded(nothingOpened);
                    setTarget({});
                  }
                : undefined
            }
            onZoom={(factor) => zoomTo(zoom * factor)}
            onFit={() => fit(layout, fitHeight)}
            data-testid={`${testId}-toolbar`}
          />
        )}
      </div>
      {data.isLoading ? (
        <Spinner center data-testid={`${testId}-spinner`} />
      ) : view.nodes.length === 0 ? (
        <p className="empty">No resources to show</p>
      ) : (
        <div className="canvas" ref={setCanvas} {...dragToScroll}>
          <div
            className="content"
            style={{
              width: layout.width * zoom + 2 * canvasMargin,
              height: layout.height * zoom + 2 * canvasMargin,
            }}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              // The column of a card says what it is, so the cards stay in place.
              nodesDraggable={false}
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

const InjectedResourceMap = withInjectables<Dependencies, ResourceMapProps>(NonInjectedResourceMap, {
  getProps: (di, props) => ({
    ...props,
    apiManager: di.inject(apiManagerInjectable),
    clusterContext: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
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
