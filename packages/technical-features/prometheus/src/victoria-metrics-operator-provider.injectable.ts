/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getOperatorLikeQueryFor } from "./operator-provider.injectable";
import { createPrometheusProvider, prometheusProviderInjectionToken } from "./provider";
import { findVictoriaMetricsService, victoriaMetricsOperatorProviderKind } from "./victoria-metrics";

/**
 * VictoriaMetrics as its operator installs it, for the chart `victoria-metrics-k8s-stack` too: a VMSingle, or the
 * vmselect of a VMCluster. Its scrape objects label the series as the ones of the Prometheus Operator do.
 */
const victoriaMetricsOperatorProviderInjectable = getInjectable({
  id: "victoria-metrics-operator-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: victoriaMetricsOperatorProviderKind,
      name: "VictoriaMetrics Operator",
      isConfigurable: true,
      getService: (client) =>
        findVictoriaMetricsService(client, {
          labelSelector: "managed-by=vm-operator,app.kubernetes.io/name in (vmsingle,vmselect)",
          isSingleNode: (labels) => labels["app.kubernetes.io/name"] === "vmsingle",
          isVmselect: (labels) => labels["app.kubernetes.io/name"] === "vmselect",
        }),
      getQuery: getOperatorLikeQueryFor({ rateAccuracy: "1m" }),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default victoriaMetricsOperatorProviderInjectable;
