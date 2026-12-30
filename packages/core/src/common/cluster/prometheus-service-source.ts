/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ClusterPrometheusPreferences } from "../cluster-types";

/**
 * Where the Prometheus service of a cluster comes from:
 *
 * - `address`: the address the user set for the chosen provider, used as it is. For OpenShift a direct URL alone is one;
 * - `lookup`: Freelens looks for the service in the namespaces to search;
 * - `none`: the cluster is set to "Auto Detect Prometheus", which is turned off in the preferences of the application.
 */
export type PrometheusServiceSource = "address" | "lookup" | "none";

/**
 * Whether the settings say where the Prometheus of the provider is. The settings of OpenShift can be stored with a direct
 * URL and an empty address, and they stay there when the user chooses another provider, which has no address then.
 */
const hasAddress = (prometheus: ClusterPrometheusPreferences["prometheus"], providerKind: string) =>
  Boolean((prometheus?.namespace && prometheus.service) || (providerKind === "openshift" && prometheus?.directUrl));

export const getPrometheusServiceSource = (
  { prometheus, prometheusProvider }: ClusterPrometheusPreferences,
  autoDetectPrometheus: boolean,
): PrometheusServiceSource => {
  if (prometheusProvider?.type) {
    return hasAddress(prometheus, prometheusProvider.type) ? "address" : "lookup";
  }

  return autoDetectPrometheus ? "lookup" : "none";
};

/**
 * The stored settings of the Prometheus service that apply: the address with its path prefix, HTTPS, direct URL and
 * bearer token. They belong together, so none of them applies to a service that Freelens looks up itself. They stay
 * stored, for when the user goes back to the provider.
 */
export const getAppliedPrometheusSettings = (
  preferences: ClusterPrometheusPreferences,
): ClusterPrometheusPreferences["prometheus"] =>
  // Auto Detect never has an address, turned on or off.
  getPrometheusServiceSource(preferences, false) === "address" ? preferences.prometheus : undefined;
