/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getOperatorLikeQueryFor } from "./operator-provider.injectable";
import { createPrometheusProvider, prometheusProviderInjectionToken } from "./provider";
import { findVictoriaMetricsService, victoriaMetricsOperatorProviderKind } from "./victoria-metrics";

import type { Labels } from "./victoria-metrics";

const isOperated = (labels: Labels) => labels["managed-by"] === "vm-operator";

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
      getService: (lookup) =>
        findVictoriaMetricsService(lookup, {
          isSingleNode: (labels) => isOperated(labels) && labels["app.kubernetes.io/name"] === "vmsingle",
          isVmselect: (labels) => isOperated(labels) && labels["app.kubernetes.io/name"] === "vmselect",
        }),
      getQuery: getOperatorLikeQueryFor({ rateAccuracy: "1m" }),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default victoriaMetricsOperatorProviderInjectable;
