/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable, lifecycleEnum } from "@ogre-tools/injectable";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import getPrometheusProviderByKindInjectable from "../../prometheus/get-by-kind.injectable";
import prometheusProvidersInjectable from "../../prometheus/providers.injectable";
import requestPrometheusInjectable from "../../request-prometheus.injectable";
import loadProxyKubeconfigInjectable from "../load-proxy-kubeconfig.injectable";
import { createClusterPrometheusHandler } from "./prometheus-handler";

import type { Cluster } from "../../../common/cluster/cluster";

const prometheusHandlerInjectable = getInjectable({
  id: "prometheus-handler",

  instantiate: (di, cluster) => {
    const userPreferences = di.inject(userPreferencesStateInjectable);

    return createClusterPrometheusHandler(
      {
        getPrometheusProviderByKind: di.inject(getPrometheusProviderByKindInjectable),
        prometheusProviders: di.inject(prometheusProvidersInjectable),
        logger: di.inject(loggerInjectionToken),
        loadProxyKubeconfig: di.inject(loadProxyKubeconfigInjectable, cluster),
        requestPrometheus: di.inject(requestPrometheusInjectable),
        isAutoDetectionEnabled: () => userPreferences.autoDetectPrometheus,
      },
      cluster,
    );
  },
  lifecycle: lifecycleEnum.keyedSingleton({
    getInstanceKey: (di, cluster: Cluster) => cluster.id,
  }),
});

export default prometheusHandlerInjectable;
