/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import clustersStateInjectable from "../../storage/common/state.injectable";
import { metricsStatusChannel } from "../common/channel";
import checkMetricsStatusInjectable from "./check-metrics-status.injectable";

const metricsStatusListenerInjectable = getRequestChannelListenerInjectable({
  id: "cluster-metrics-status-listener",
  channel: metricsStatusChannel,
  getHandler: (di) => {
    const checkMetricsStatus = di.inject(checkMetricsStatusInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    return async (clusterId) => {
      const cluster = clustersState.get(clusterId);

      return cluster ? checkMetricsStatus(cluster) : { state: "disconnected" };
    };
  },
});

export default metricsStatusListenerInjectable;
