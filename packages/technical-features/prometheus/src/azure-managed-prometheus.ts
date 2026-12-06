/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

/*
 * Constants and helpers for the Azure Monitor Managed Service for Prometheus provider,
 * kept apart from the provider so that renderer cluster settings can import them cleanly.
 */

/**
 * The kind of the provider that reads AKS and Azure Arc cluster, node, pod and volume metrics
 * from Azure Monitor Managed Service for Prometheus (ama-metrics).
 */
export const azurePrometheusProviderKind = "azure";

/**
 * Microsoft Learn documentation for Azure Monitor Managed Service for Prometheus.
 */
export const azureManagedPrometheusDocumentationUrl =
  "https://learn.microsoft.com/en-us/azure/azure-monitor/metrics/prometheus-metrics-overview";

/**
 * The query option that carries the optional cluster name (`cluster` label filter)
 * when multiple clusters share a single Azure Monitor workspace.
 */
export const azureClusterNameQueryOpt = "azureClusterName";

/**
 * Default Microsoft Entra ID resource audience for Azure Monitor Managed Service for Prometheus.
 */
export const azurePrometheusDefaultResource = "https://prometheus.monitor.azure.com";

const azurePrometheusCloudAudiences: ReadonlyArray<readonly [suffix: string, resource: string]> = [
  [".prometheus.monitor.azure.us", "https://prometheus.monitor.azure.us"],
  [".prometheus.monitor.azure.cn", "https://prometheus.monitor.azure.cn"],
  [".prometheus.monitor.azure.com", azurePrometheusDefaultResource],
];

const azureEnvironmentAudiences: Readonly<Record<string, string>> = {
  azurepubliccloud: azurePrometheusDefaultResource,
  azureusgovernment: "https://prometheus.monitor.azure.us",
  azureusgovernmentcloud: "https://prometheus.monitor.azure.us",
  azurechinacloud: "https://prometheus.monitor.azure.cn",
};

/**
 * Validates that a direct URL points to an official HTTPS Azure Monitor Managed Service for
 * Prometheus query endpoint without embedded credentials, query parameters or fragment.
 */
export function validateAzurePrometheusDirectUrl(directUrl: string): URL {
  const trimmed = directUrl.trim();
  let parsed: URL;

  try {
    parsed = new globalThis.URL(trimmed);
  } catch {
    throw new Error("Invalid Azure Monitor workspace query endpoint URL");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Azure Monitor workspace query endpoint must use HTTPS");
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(
      "Azure Monitor workspace query endpoint must not contain credentials, query parameters or fragment",
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  const isOfficialHost = azurePrometheusCloudAudiences.some(([suffix]) => hostname.endsWith(suffix));

  if (!isOfficialHost) {
    throw new Error(
      "Azure Monitor workspace query endpoint host must end with .prometheus.monitor.azure.com, .azure.us, or .azure.cn",
    );
  }

  return parsed;
}

/**
 * Derives the Microsoft Entra ID token resource audience matching an Azure Monitor workspace
 * query endpoint URL, falling back to an optional Azure cloud environment name and finally
 * to Azure Public Cloud.
 */
export function getAzurePrometheusResourceForUrl(directUrl: string, azureEnvironment?: string): string {
  try {
    const hostname = new globalThis.URL(directUrl.trim()).hostname.toLowerCase();

    for (const [suffix, resource] of azurePrometheusCloudAudiences) {
      if (hostname.endsWith(suffix)) {
        return resource;
      }
    }
  } catch {
    // Fall through to environment or default audience if the URL cannot be parsed.
  }

  const normalizedEnv = azureEnvironment?.trim().toLowerCase();

  if (normalizedEnv && Object.hasOwn(azureEnvironmentAudiences, normalizedEnv)) {
    return azureEnvironmentAudiences[normalizedEnv];
  }

  return azurePrometheusDefaultResource;
}
