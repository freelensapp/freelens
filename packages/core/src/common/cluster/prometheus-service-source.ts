/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ClusterPrometheusPreferences } from "../cluster-types";

/**
 * Where the Prometheus service of a cluster comes from:
 *
 * - `address`: the address the user set for the chosen provider, used as it is;
 * - `lookup`: Freelens looks for the service in the namespaces to search;
 * - `none`: the cluster is set to "Auto Detect Prometheus", which is turned off in the preferences of the application.
 */
export type PrometheusServiceSource = "address" | "lookup" | "none";

export const getPrometheusServiceSource = (
  { prometheus, prometheusProvider }: ClusterPrometheusPreferences,
  autoDetectPrometheus: boolean,
): PrometheusServiceSource => {
  if (prometheusProvider?.type) {
    return prometheus ? "address" : "lookup";
  }

  return autoDetectPrometheus ? "lookup" : "none";
};
