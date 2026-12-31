/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { isMetricsFetchingEnabled } from "../../common/cluster/metrics-fetching";
import userPreferencesStateInjectable from "../../features/user-preferences/common/state.injectable";
import hostedClusterInjectable from "./hosted-cluster.injectable";

const hostedClusterMetricsFetchingEnabledInjectable = getInjectable({
  id: "hosted-cluster-metrics-fetching-enabled",

  instantiate: (di) => {
    const cluster = di.inject(hostedClusterInjectable);
    const userPreferences = di.inject(userPreferencesStateInjectable);

    return computed(() => isMetricsFetchingEnabled(cluster?.preferences ?? {}, userPreferences.fetchMetrics));
  },
});

export default hostedClusterMetricsFetchingEnabledInjectable;
