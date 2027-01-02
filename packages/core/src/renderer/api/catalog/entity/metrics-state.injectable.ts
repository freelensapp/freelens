/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { isMetricsFetchingEnabled } from "../../../../common/cluster/metrics-fetching";
import userPreferencesStateInjectable from "../../../../features/user-preferences/common/state.injectable";
import activeEntityInternalClusterInjectable from "./get-active-cluster-entity.injectable";

import type { ClusterMetricsResourceType } from "../../../../common/cluster-types";

/**
 * - `shown`: the metrics are fetched and shown,
 * - `disabled`: they are not fetched, which the views say in their place,
 * - `hidden`: the user does not want to see them, so there is nothing in their place, whether they are fetched or not.
 */
export type MetricsState = "shown" | "disabled" | "hidden";

const metricsStateInjectable = getInjectable({
  id: "metrics-state",
  instantiate: (di, kind) => {
    const activeEntityInternalCluster = di.inject(activeEntityInternalClusterInjectable);
    const userPreferences = di.inject(userPreferencesStateInjectable);

    return computed((): MetricsState => {
      const cluster = activeEntityInternalCluster.get();

      if (!cluster) {
        return "shown";
      }

      if (cluster.preferences.hiddenMetrics?.includes(kind)) {
        return "hidden";
      }

      return isMetricsFetchingEnabled(cluster.preferences, userPreferences.fetchMetrics) ? "shown" : "disabled";
    });
  },
  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, kind: ClusterMetricsResourceType) => kind,
  }),
});

export default metricsStateInjectable;
