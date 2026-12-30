/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getHelmLikeQueryFor } from "./helm-provider.injectable";
import { createPrometheusProvider, findFirstNamespacedService, prometheusProviderInjectionToken } from "./provider";

export const mimirProviderKind = "mimir";

/**
 * Where Mimir and its gateway serve the Prometheus API, unless `prometheus_http_prefix` is changed.
 */
export const mimirPathPrefix = "/prometheus";

const component = (name: string) => ({
  "app.kubernetes.io/name": "mimir",
  "app.kubernetes.io/component": name,
});

/**
 * Grafana Mimir in the cluster, as the chart `mimir-distributed` installs it.
 */
const mimirPrometheusProviderInjectable = getInjectable({
  id: "mimir-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: mimirProviderKind,
      name: "Mimir",
      isConfigurable: true,
      // Mimir is a storage that other scrapers write to, often a Prometheus of the same cluster, so that one goes first.
      isFallback: true,
      getQuery: getHelmLikeQueryFor({ rateAccuracy: "5m" }),
      getService: async (lookup) => ({
        ...(await findFirstNamespacedService(
          lookup,
          // The gateway adds the default tenant to a request without one. Older versions of the chart call it `nginx`.
          component("gateway"),
          component("nginx"),
          // It answers without a gateway too, but with multi-tenancy only a request that names its tenant.
          component("query-frontend"),
        )),
        prefix: mimirPathPrefix,
      }),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default mimirPrometheusProviderInjectable;
