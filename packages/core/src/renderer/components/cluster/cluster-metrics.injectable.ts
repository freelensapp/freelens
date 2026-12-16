/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { now } from "mobx-utils";
import requestClusterMetricsByNodeNamesInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import { metricsComputed } from "../resource-metrics/metrics-computed";
import selectedMetricsTimeRangeInjectable from "./overview/selected-metrics-time-range.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";

import type { ClusterMetricData } from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { IAsyncComputed } from "../../../common/utils/async-computed";

const everyMinute = 60 * 1000;

const clusterOverviewMetricsInjectable = getInjectable({
  id: "cluster-overview-metrics",
  instantiate: (di): IAsyncComputed<Partial<ClusterMetricData> | undefined> => {
    const requestClusterMetricsByNodeNames = di.inject(requestClusterMetricsByNodeNamesInjectable);
    const selectedNodeRoleForMetrics = di.inject(selectedNodeRoleForMetricsInjectable);
    const selectedMetricsTimeRange = di.inject(selectedMetricsTimeRangeInjectable);

    return metricsComputed({
      // The user's choices: a change of them replaces a refresh that is still running.
      getSelection: () => ({
        role: selectedNodeRoleForMetrics.value.get(),
        timeRange: selectedMetricsTimeRange.value.get(),
      }),

      getRequest: () => {
        // The node name filter is built from the nodes alive right now, while
        // the time range can reach days back: on clusters with node churn the
        // samples of the replaced nodes would be filtered out (see #2409).
        // When the cluster has nodes of a single role the selected role covers
        // every node, so the filter is skipped and the query aggregates the
        // whole cluster over the time range. When both roles are present the
        // filter is kept to honour the Master/Worker choice.
        const bothRolesPresent =
          selectedNodeRoleForMetrics.hasMasterNodes.get() && selectedNodeRoleForMetrics.hasWorkerNodes.get();
        // Sorted, so that only a change of the set of names asks again, not one of their order. The node store gives
        // new objects on every change of a node, which leaves the names as they were.
        const nodeNames = bothRolesPresent
          ? selectedNodeRoleForMetrics.nodes
              .get()
              .map((node) => node.getName())
              .sort()
          : [];
        const { start, end, range } = selectedMetricsTimeRange.timestamps.get();

        // Refreshes a custom time range too, whose timestamps do not move.
        return { nodeNames, start, end, range, tick: now(everyMinute) };
      },

      request: ({ nodeNames, start, end, range }, signal) =>
        requestClusterMetricsByNodeNames(nodeNames, {
          start,
          end,
          range,
          signal,
        }),
    });
  },
  lifecycle: lifecycleEnum.singleton,
});

export default clusterOverviewMetricsInjectable;
