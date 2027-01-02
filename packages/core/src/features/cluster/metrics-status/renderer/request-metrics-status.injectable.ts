/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { metricsStatusChannel } from "../common/channel";

import type { ClusterId } from "../../../../common/cluster-types";
import type { MetricsStatus } from "../common/channel";

export type RequestMetricsStatus = (clusterId: ClusterId) => Promise<MetricsStatus>;

const requestMetricsStatusInjectable = getInjectable({
  id: "request-metrics-status",
  instantiate: (di): RequestMetricsStatus => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (clusterId) => requestFromChannel(metricsStatusChannel, clusterId);
  },
});

export default requestMetricsStatusInjectable;
