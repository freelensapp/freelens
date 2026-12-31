/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { mimirProviderKind } from "@freelensapp/prometheus";

import type { ClusterPrometheusPreferences } from "../cluster-types";

const openShiftProviderKind = "openshift";

/**
 * Where the Prometheus service of a cluster comes from:
 *
 * - `address`: the address the user set for the chosen provider, used as it is. An external URL alone is one, and for
 *   OpenShift a direct URL;
 * - `lookup`: Freelens looks for the service in the namespaces to search;
 * - `none`: the cluster is set to "Auto Detect Prometheus", which is turned off in the preferences of the application.
 */
export type PrometheusServiceSource = "address" | "lookup" | "none";

/**
 * Whether the settings say where the Prometheus of the provider is. The settings of OpenShift can be stored with a direct
 * URL and an empty address, and they stay there when the user chooses another provider, which has no address then.
 */
const hasAddress = (prometheus: ClusterPrometheusPreferences["prometheus"], providerKind: string) =>
  Boolean(
    (prometheus?.namespace && prometheus.service) ||
      (providerKind === openShiftProviderKind ? prometheus?.directUrl : prometheus?.externalUrl),
  );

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
 * bearer token. They belong together, so none of them applies to a service that Freelens looks up itself. The direct
 * URL and its token apply only to OpenShift, the only provider whose settings show them, and the external URL to every
 * other one, in the place of the address of the service and its prefix, as the URL holds the whole path. What does not
 * apply stays stored, for when the user goes back to the provider.
 */
export const getAppliedPrometheusSettings = (
  preferences: ClusterPrometheusPreferences,
): ClusterPrometheusPreferences["prometheus"] => {
  const { prometheus, prometheusProvider } = preferences;

  // Auto Detect never has an address, turned on or off.
  if (!prometheus || getPrometheusServiceSource(preferences, false) !== "address") {
    return undefined;
  }

  const { directUrl, bearerToken, externalUrl, externalAuth, ...address } = prometheus;

  if (prometheusProvider?.type === openShiftProviderKind) {
    return { ...address, directUrl, bearerToken };
  }

  return externalUrl
    ? { ...address, namespace: "", service: "", port: 0, prefix: "", externalUrl, externalAuth }
    : address;
};

/**
 * The tenant to name in the requests of metrics. It applies only when Mimir is chosen, the only provider whose settings
 * show it, and wherever its service comes from.
 */
export const getAppliedMimirTenant = ({
  mimirTenant,
  prometheusProvider,
}: ClusterPrometheusPreferences): string | undefined =>
  prometheusProvider?.type === mimirProviderKind ? mimirTenant || undefined : undefined;

/**
 * The filter to add to the queries of metrics, which applies as the tenant does.
 */
export const getAppliedMimirClusterFilter = ({
  mimirClusterFilter,
  prometheusProvider,
}: ClusterPrometheusPreferences): ClusterPrometheusPreferences["mimirClusterFilter"] =>
  prometheusProvider?.type === mimirProviderKind ? mimirClusterFilter : undefined;
