/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { clusterKubeconfigContextsChannel } from "../common/channel";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestClusterKubeconfigContexts = ChannelRequester<typeof clusterKubeconfigContextsChannel>;

const requestClusterKubeconfigContextsInjectable = getInjectable({
  id: "request-cluster-kubeconfig-contexts",
  instantiate: (di): RequestClusterKubeconfigContexts => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (clusterId) => requestFromChannel(clusterKubeconfigContextsChannel, clusterId);
  },
});

export default requestClusterKubeconfigContextsInjectable;
