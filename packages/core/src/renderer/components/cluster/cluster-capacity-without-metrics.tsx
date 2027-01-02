/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import overviewStyleInjectable from "../../../features/user-preferences/common/overview-style.injectable";
import clusterFrameContextForNamespacedResourcesInjectable from "../../cluster-frame-context/for-namespaced-resources.injectable";
import subscribeStoresInjectable from "../../kube-watch-api/subscribe-stores.injectable";
import activeThemeInjectable from "../../themes/active.injectable";
import nodeStoreInjectable from "../nodes/store.injectable";
import { MetricsDisabled } from "../resource-metrics/metrics-disabled";
import podStoreInjectable from "../workloads-pods/store.injectable";
import { renderPoints } from "./cluster-pie-charts";
import { getCapacityLastPoints } from "./metrics-server-last-points";
import { usePodsOfAllNamespaces } from "./use-pods-of-all-namespaces";

import type { IComputedValue } from "mobx";

import type { OverviewStylePreference } from "../../../features/user-preferences/common/preferences-helpers";
import type { LensTheme } from "../../themes/lens-theme";
import type { NodeStore } from "../nodes/store";
import type { PodsOfAllNamespacesDependencies } from "./use-pods-of-all-namespaces";

interface Dependencies extends PodsOfAllNamespacesDependencies {
  nodeStore: NodeStore;
  activeTheme: IComputedValue<LensTheme>;
  overviewStyle: IComputedValue<OverviewStylePreference>;
}

const NonInjectedClusterCapacityWithoutMetrics = observer(
  ({ nodeStore, activeTheme, overviewStyle, ...podsDependencies }: Dependencies) => {
    const nodes = nodeStore.items.slice();
    const { areAvailable, areLoaded } = usePodsOfAllNamespaces(true, podsDependencies);

    return (
      <div className="flex flex-col" data-testid="cluster-capacity-without-metrics">
        {nodes.length > 0 &&
          areAvailable &&
          renderPoints({
            defaultColor: activeTheme.get().colors.pieChartDefaultColor,
            overviewStyle: overviewStyle.get(),
            lastPoints: getCapacityLastPoints(nodes, areLoaded ? podsDependencies.podStore : undefined),
            isWaiting: () => !areLoaded,
            withUsage: false,
          })}
        <MetricsDisabled />
      </div>
    );
  },
);

/**
 * What the overview shows of the capacity of the cluster when fetching metrics is disabled: the requests, the limits and
 * the running pods on all its nodes, which come from the nodes and the pods themselves. A user who may not watch the
 * pods of every namespace gets the message alone.
 */
export const ClusterCapacityWithoutMetrics = withInjectables<Dependencies>(NonInjectedClusterCapacityWithoutMetrics, {
  getProps: (di) => ({
    nodeStore: di.inject(nodeStoreInjectable),
    podStore: di.inject(podStoreInjectable),
    context: di.inject(clusterFrameContextForNamespacedResourcesInjectable),
    subscribeStores: di.inject(subscribeStoresInjectable),
    activeTheme: di.inject(activeThemeInjectable),
    overviewStyle: di.inject(overviewStyleInjectable),
  }),
});
