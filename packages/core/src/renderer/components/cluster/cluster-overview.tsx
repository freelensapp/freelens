/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { clusterOverviewUIBlockInjectionToken } from "@freelensapp/metrics";
import { Spinner } from "@freelensapp/spinner";
import { byOrderNumber } from "@freelensapp/utilities";
import { computedInjectManyInjectionToken } from "@ogre-tools/injectable-extension-for-mobx";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import React from "react";
import { ClusterMetricsResourceType } from "../../../common/cluster-types";
import metricsStateInjectable from "../../api/catalog/entity/metrics-state.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import eventStoreInjectable from "../events/store.injectable";
import { TabLayout } from "../layout/tab-layout";
import nodeStoreInjectable from "../nodes/store.injectable";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { ClusterCapacityWithoutMetrics } from "./cluster-capacity-without-metrics";
import { ClusterInfoStrip } from "./cluster-info-strip";
import { ClusterIssues } from "./cluster-issues";
import styles from "./cluster-overview.module.scss";

import type { ClusterOverviewUIBlock } from "@freelensapp/metrics";

import type { IComputedValue } from "mobx";

import type { MetricsState } from "../../api/catalog/entity/metrics-state.injectable";
import type { SubscribeStores } from "../../kube-watch-api/kube-watch-api";
import type { EventStore } from "../events/store";
import type { NodeStore } from "../nodes/store";
import type { PodStore } from "../workloads-pods/store";

interface Dependencies {
  subscribeStores: SubscribeStores;
  podStore: PodStore;
  eventStore: EventStore;
  nodeStore: NodeStore;
  clusterMetricsState: IComputedValue<MetricsState>;
  uiBlocks: IComputedValue<ClusterOverviewUIBlock[]>;
}

@observer
class NonInjectedClusterOverview extends React.Component<Dependencies> {
  private readonly disposers: (() => void)[] = [];

  componentDidMount() {
    this.disposers.push(this.props.subscribeStores([this.props.podStore, this.props.eventStore, this.props.nodeStore]));
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  renderWithMetrics() {
    return (
      <>
        {[...this.props.uiBlocks.get()].sort(byOrderNumber).map((block) => (
          <block.Component key={block.id} />
        ))}
        <ClusterIssues />
      </>
    );
  }

  render() {
    const { eventStore, nodeStore, clusterMetricsState } = this.props;
    const metricsState = clusterMetricsState.get();

    const isLoaded = nodeStore.isLoaded && eventStore.isLoaded;

    return (
      <TabLayout scrollable>
        <div className={styles.page}>
          {isLoaded && <ClusterInfoStrip />}
          {isLoaded && metricsState === "disabled" && <ClusterCapacityWithoutMetrics />}
          <div className={styles.ClusterOverview} data-testid="cluster-overview-page">
            {!isLoaded ? (
              <Spinner center />
            ) : metricsState === "shown" ? (
              this.renderWithMetrics()
            ) : (
              <ClusterIssues className="OnlyClusterIssues" />
            )}
          </div>
        </div>
      </TabLayout>
    );
  }
}

export const ClusterOverview = withInjectables<Dependencies>(NonInjectedClusterOverview, {
  getProps: (di) => ({
    subscribeStores: di.inject(subscribeStoresInjectable),
    clusterMetricsState: di.inject(metricsStateInjectable, ClusterMetricsResourceType.Cluster),
    podStore: di.inject(podStoreInjectable),
    eventStore: di.inject(eventStoreInjectable),
    nodeStore: di.inject(nodeStoreInjectable),
    uiBlocks: di.inject(computedInjectManyInjectionToken)(clusterOverviewUIBlockInjectionToken),
  }),
});
