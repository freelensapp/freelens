/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { now } from "mobx-utils";
import requestClusterMetricsByNodeNamesInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import { metricPartsComputed } from "../resource-metrics/metrics-computed";
import selectedMetricsTimeRangeInjectable from "./overview/selected-metrics-time-range.injectable";
import selectedNodeRoleForMetricsInjectable from "./overview/selected-node-role-for-metrics.injectable";
import { createMetricsTimeRangeKey } from "./overview/time-range-key";

import type { IComputedValue } from "mobx";

import type {
  ClusterMetricData,
  ClusterMetricKey,
} from "../../../common/k8s-api/endpoints/metrics.api/request-cluster-metrics-by-node-names.injectable";
import type { IAsyncComputed } from "../../../common/utils/async-computed";

const everyMinute = 60 * 1000;

/**
 * The metrics of each resource the overview has a chart and a card of.
 */
export const clusterOverviewResourceMetrics = {
  cpu: ["cpuUsage", "cpuRequests", "cpuLimits", "cpuCapacity", "cpuAllocatableCapacity"],
  memory: ["memoryUsage", "memoryRequests", "memoryLimits", "memoryCapacity", "memoryAllocatableCapacity"],
  pods: ["podUsage", "podCapacity", "podAllocatableCapacity"],
} as const satisfies Record<string, readonly ClusterMetricKey[]>;

export type ClusterOverviewResource = keyof typeof clusterOverviewResourceMetrics;

/**
 * The parts of a refresh, requested apart: one per resource, as each chart and card of the overview is. A part also
 * carries the capacity of its resource, a cheap query, so that a part whose heavy queries all time out is not taken
 * by the metrics route for a Prometheus that is not there.
 */
const parts: readonly (readonly ClusterMetricKey[])[] = Object.values(clusterOverviewResourceMetrics);

export interface ClusterOverviewMetrics extends IAsyncComputed<Partial<ClusterMetricData> | undefined> {
  /**
   * The metrics answered for the time range now selected. A metric whose latest value is of another time range is
   * left out until the refresh answers it, as its points would not fit the axis.
   */
  visible: IComputedValue<Partial<ClusterMetricData>>;

  /**
   * Whether a view of these metrics has to wait for the running refresh: one of them is yet to be answered, and has
   * no value of the selected time range to show meanwhile.
   */
  waitsFor: (keys: readonly ClusterMetricKey[]) => boolean;
}

const clusterOverviewMetricsInjectable = getInjectable({
  id: "cluster-overview-metrics",
  instantiate: (di): ClusterOverviewMetrics => {
    const requestClusterMetricsByNodeNames = di.inject(requestClusterMetricsByNodeNamesInjectable);
    const selectedNodeRoleForMetrics = di.inject(selectedNodeRoleForMetricsInjectable);
    const selectedMetricsTimeRange = di.inject(selectedMetricsTimeRangeInjectable);

    const metrics = metricPartsComputed({
      // The user's choices: a change of them replaces a refresh that is still running.
      getSelection: () => ({
        role: selectedNodeRoleForMetrics.value.get(),
        timeRange: createMetricsTimeRangeKey(selectedMetricsTimeRange.value.get()),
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

      parts,

      requestPart: ({ nodeNames, start, end, range }, keys, signal) =>
        requestClusterMetricsByNodeNames(nodeNames, {
          start,
          end,
          range,
          signal,
          metrics: [...keys],
        }),
    });

    const visible = computed(() => {
      const timeRange = createMetricsTimeRangeKey(selectedMetricsTimeRange.value.get());

      return Object.fromEntries(
        Object.entries(metrics.value.get() ?? {}).filter(
          ([key]) => metrics.selectionOf(key as ClusterMetricKey)?.timeRange === timeRange,
        ),
      ) as Partial<ClusterMetricData>;
    });

    return {
      ...metrics,
      visible,
      waitsFor: (keys) => {
        const pendingKeys = metrics.pendingKeys.get();
        const shown = visible.get();

        return keys.some((key) => pendingKeys.has(key) && shown[key] === undefined);
      },
    };
  },
  lifecycle: lifecycleEnum.singleton,
});

export default clusterOverviewMetricsInjectable;
