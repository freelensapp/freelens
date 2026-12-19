/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import loadKubeconfigInjectable from "../../../../main/cluster/load-kubeconfig.injectable";
import getClusterByIdInjectable from "../../storage/common/get-by-id.injectable";
import { clusterKubeconfigContextsChannel } from "../common/channel";

import type { ClusterKubeconfigContexts } from "../common/channel";

const handleClusterKubeconfigContextsInjectable = getRequestChannelListenerInjectable({
  id: "handle-cluster-kubeconfig-contexts",
  channel: clusterKubeconfigContextsChannel,
  getHandler: (di) => {
    const getClusterById = di.inject(getClusterByIdInjectable);

    return async (clusterId): Promise<ClusterKubeconfigContexts> => {
      const cluster = getClusterById(clusterId);

      if (!cluster) {
        return { currentContext: "", contexts: [], error: `there is no cluster "${clusterId}"` };
      }

      try {
        const { config, error } = await di.inject(loadKubeconfigInjectable, cluster)(true);

        return {
          currentContext: config.currentContext,
          contexts: config.contexts.map(({ name, namespace }) => ({ name, namespace })),
          error: error?.message,
        };
      } catch (error) {
        // The message travels as a value: a rejected request would prefix it
        // with Electron's own text.
        return {
          currentContext: "",
          contexts: [],
          error: error instanceof Error ? error.message : String(error),
        };
      }
    };
  },
});

export default handleClusterKubeconfigContextsInjectable;
