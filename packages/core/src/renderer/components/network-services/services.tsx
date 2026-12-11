/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./services.scss";

import { buildNetworkGraph } from "@freelensapp/kube-object";
import { withInjectables } from "@ogre-tools/injectable-react";
import { reaction } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import toggleKubeDetailsPaneInjectable from "../kube-detail-params/toggle-details.injectable";
import { KubeObjectAge } from "../kube-object/age";
import { KubeObjectListLayout } from "../kube-object-list-layout";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectBadge } from "../namespaces/namespace-select-badge";
import endpointSliceStoreInjectable from "../network-endpoint-slices/store.injectable";
import { MapErrorBoundary } from "../network-topology/map-error-boundary";
import { NetworkTopologyMap } from "../network-topology/network-topology-map";
import { parseNetworkViewMode, ViewModeToggle } from "../network-topology/view-mode-toggle";
import networkViewModeUrlParamInjectable from "../network-topology/view-mode-url-param.injectable";
import { WithTooltip } from "../with-tooltip";
import podStoreInjectable from "../workloads-pods/store.injectable";
import serviceStoreInjectable from "./store.injectable";

import type { NetworkGraphNode, Service } from "@freelensapp/kube-object";

import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { PageParam } from "../../navigation/page-param";
import type { ToggleKubeDetailsPane } from "../kube-detail-params/toggle-details.injectable";
import type { EndpointSliceStore } from "../network-endpoint-slices/store";
import type { PodStore } from "../workloads-pods/store";
import type { ServiceStore } from "./store";

enum columnId {
  name = "name",
  namespace = "namespace",
  type = "type",
  clusterIp = "cluster-ip",
  externalIp = "external-ip",
  ports = "port",
  endpoints = "endpoints",
  age = "age",
  status = "status",
}

const formatExternalIps = (service: Service) => {
  const externalIps = service.getExternalIps();

  if (externalIps.length > 0) {
    return externalIps.join(", ");
  }

  if (service.spec?.externalName) {
    return service.spec.externalName;
  }

  return "-";
};

interface Dependencies {
  serviceStore: ServiceStore;
  endpointSliceStore: EndpointSliceStore;
  podStore: PodStore;
  subscribeStores: SubscribeStores;
  viewModeParam: PageParam<string>;
  toggleKubeDetailsPane: ToggleKubeDetailsPane;
}

@observer
class NonInjectedServices extends React.Component<Dependencies> {
  private readonly disposers: (() => void)[] = [];
  private mapSubscription?: () => void;

  componentDidMount() {
    const { viewModeParam, subscribeStores, serviceStore, endpointSliceStore, podStore } = this.props;

    // The extra stores the map needs are watched only while the map is
    // mounted, so the legacy list pays nothing for them. The list itself
    // watches the EndpointSlice store for its Endpoints column through
    // `dependentStores` below.
    this.disposers.push(
      reaction(
        () => parseNetworkViewMode(viewModeParam.get()),
        (mode) => {
          this.mapSubscription?.();
          this.mapSubscription =
            mode === "map" ? subscribeStores([serviceStore, endpointSliceStore, podStore], {}) : undefined;
        },
        { fireImmediately: true },
      ),
    );
  }

  componentWillUnmount() {
    this.mapSubscription?.();
    this.disposers.forEach((dispose) => dispose());
  }

  private endpointCounts(service: Service) {
    const slices = this.props.endpointSliceStore.getByOwnerReference(
      service.apiVersion,
      service.kind,
      service.getName(),
      service.getNs(),
    );

    return slices.reduce(
      (acc, slice) => {
        const counts = slice.getEndpointCounts();

        acc.ready += counts.ready;
        acc.total += counts.total;

        return acc;
      },
      { ready: 0, total: 0 },
    );
  }

  private renderList() {
    return (
      <KubeObjectListLayout
        isConfigurable
        tableId="network_services"
        className="Services"
        store={this.props.serviceStore}
        dependentStores={[this.props.endpointSliceStore]}
        sortingCallbacks={{
          [columnId.name]: (service) => service.getName(),
          [columnId.namespace]: (service) => service.getNs(),
          [columnId.ports]: (service) => (service.spec.ports || []).map(({ port }) => port)[0],
          [columnId.clusterIp]: (service) => service.getClusterIp(),
          [columnId.type]: (service) => service.getType(),
          [columnId.endpoints]: (service) => this.endpointCounts(service).ready,
          [columnId.age]: (service) => -service.getCreationTimestamp(),
          [columnId.status]: (service) => service.getStatus(),
        }}
        searchFilters={[
          (service) => service.getSearchFields(),
          (service) => service.getSelector().join(" "),
          (service) => service.getPorts().join(" "),
        ]}
        renderHeaderTitle="Services"
        renderTableHeader={[
          { title: "Name", className: "name", sortBy: columnId.name, id: columnId.name },
          { title: "Namespace", className: "namespace", sortBy: columnId.namespace, id: columnId.namespace },
          { title: "Type", className: "type", sortBy: columnId.type, id: columnId.type },
          { title: "Cluster IP", className: "clusterIp", sortBy: columnId.clusterIp, id: columnId.clusterIp },
          { title: "External IP", className: "externalIp", id: columnId.externalIp },
          { title: "Ports", className: "ports", sortBy: columnId.ports, id: columnId.ports },
          { title: "Endpoints", className: "endpoints", sortBy: columnId.endpoints, id: columnId.endpoints },
          { title: "Age", className: "age", sortBy: columnId.age, id: columnId.age },
          { title: "Status", className: "status", sortBy: columnId.status, id: columnId.status },
        ]}
        renderTableContents={(service) => {
          const { ready, total } = this.endpointCounts(service);

          return [
            <WithTooltip>{service.getName()}</WithTooltip>,
            <NamespaceSelectBadge key="namespace" namespace={service.getNs()} />,
            service.getType(),
            <WithTooltip>{service.getClusterIp()}</WithTooltip>,
            <WithTooltip>{formatExternalIps(service)}</WithTooltip>,
            <WithTooltip>{service.getPorts().join(", ")}</WithTooltip>,
            {
              title: total === 0 ? "-" : `${ready}/${total} ready`,
              className: total > 0 && ready === 0 ? "warning" : undefined,
            },
            <KubeObjectAge key="age" object={service} />,
            { title: service.getStatus(), className: service.getStatus().toLowerCase() },
          ];
        }}
      />
    );
  }

  private openNodeDetails = (node: NetworkGraphNode) => {
    const { serviceStore, endpointSliceStore, podStore, toggleKubeDetailsPane } = this.props;
    const stores = { Service: serviceStore, EndpointSlice: endpointSliceStore, Pod: podStore };
    const object = stores[node.kind].getByName(node.name, node.namespace);

    if (object) {
      toggleKubeDetailsPane(object.selfLink);
    }
  };

  private renderMap() {
    const { serviceStore, endpointSliceStore, podStore } = this.props;
    const graph = buildNetworkGraph({
      services: serviceStore.contextItems,
      endpointSlices: endpointSliceStore.contextItems,
      pods: podStore.contextItems,
    });

    return <NetworkTopologyMap graph={graph} onSelectNode={this.openNodeDetails} />;
  }

  render() {
    const mode = parseNetworkViewMode(this.props.viewModeParam.get());

    return (
      <SiblingsInTabLayout>
        <div className="flex justify-end p-2">
          <ViewModeToggle mode={mode} onChange={(next) => this.props.viewModeParam.set(next)} />
        </div>
        {mode === "map" ? (
          <MapErrorBoundary fallback={this.renderList()} resetKey={mode}>
            {this.renderMap()}
          </MapErrorBoundary>
        ) : (
          this.renderList()
        )}
      </SiblingsInTabLayout>
    );
  }
}

export const Services = withInjectables<Dependencies>(NonInjectedServices, {
  getProps: (di, props) => ({
    ...props,
    serviceStore: di.inject(serviceStoreInjectable),
    endpointSliceStore: di.inject(endpointSliceStoreInjectable),
    podStore: di.inject(podStoreInjectable),
    subscribeStores: di.inject(subscribeStoresInjectable),
    viewModeParam: di.inject(networkViewModeUrlParamInjectable),
    toggleKubeDetailsPane: di.inject(toggleKubeDetailsPaneInjectable),
  }),
});
