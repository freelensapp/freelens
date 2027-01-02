/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import assert from "node:assert";
import {
  nodeApiInjectable,
  nodeMetricsApiInjectable,
  storesAndApisCanBeCreatedInjectionToken,
} from "@freelensapp/kube-api-specifics";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { kubeObjectStoreInjectionToken } from "../../../common/k8s-api/api-manager/kube-object-store-token";
import clusterFrameContextForClusterScopedResourcesInjectable from "../../cluster-frame-context/for-cluster-scoped-resources.injectable";
import hostedClusterMetricsFetchingEnabledInjectable from "../../cluster-frame-context/hosted-cluster-metrics-fetching-enabled.injectable";
import watchReconnectInjectable from "../../k8s/watch-reconnect/watch-reconnect.injectable";
import { NodeStore } from "./store";

const nodeStoreInjectable = getInjectable({
  id: "node-store",
  instantiate: (di) => {
    assert(di.inject(storesAndApisCanBeCreatedInjectionToken), "nodeStore is only available in certain environments");

    const api = di.inject(nodeApiInjectable);

    return new NodeStore(
      {
        context: di.inject(clusterFrameContextForClusterScopedResourcesInjectable),
        watchReconnect: di.inject(watchReconnectInjectable),
        logger: di.inject(loggerInjectionToken),
        nodeMetricsApi: di.inject(nodeMetricsApiInjectable),
        metricsFetchingEnabled: di.inject(hostedClusterMetricsFetchingEnabledInjectable),
      },
      api,
    );
  },
  injectionToken: kubeObjectStoreInjectionToken,
});

export default nodeStoreInjectable;
