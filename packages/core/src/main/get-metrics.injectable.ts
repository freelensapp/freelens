/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { azurePrometheusProviderKind, validateAzurePrometheusDirectUrl } from "@freelensapp/prometheus";
import { object } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import k8sRequestInjectable from "./k8s-request.injectable";
import azurePrometheusTokenProviderInjectable from "./prometheus/get-azure-prometheus-token.injectable";

import type { Cluster } from "../common/cluster/cluster";
import type { RequestMetricsParams } from "../common/k8s-api/endpoints/metrics.api/request-metrics.injectable";
import type { ProxyFetch } from "./fetch/proxy-fetch.injectable";
import type { AzurePrometheusTokenProvider } from "./prometheus/get-azure-prometheus-token.injectable";

export type GetMetrics = (
  cluster: Cluster,
  prometheusPath: string,
  queryParams: RequestMetricsParams & { query: string },
) => Promise<unknown>;

const supportsDirectUrlProvider = (providerKind: string | undefined): boolean =>
  providerKind === "openshift" || providerKind === azurePrometheusProviderKind;

const createInvalidConfigError = (message: string): Error =>
  Object.assign(new Error(message), { statusCode: 400, error: message });

function buildDirectQueryRangeUrl(
  directUrl: string,
  prometheusPrefix: string,
  isAzure: boolean,
): { url: URL; normalizedDirectUrl: string } {
  let baseUrl: URL;

  try {
    if (isAzure) {
      baseUrl = validateAzurePrometheusDirectUrl(directUrl);
    } else {
      baseUrl = new URL(directUrl);

      if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
        throw new Error("Prometheus direct URL must use HTTP or HTTPS");
      }
    }
  } catch (error) {
    throw createInvalidConfigError(error instanceof Error ? error.message : "Invalid Prometheus direct URL");
  }

  const normalizedDirectUrl = directUrl.replace(/\/+$/, "");
  const trimmedPrefix = prometheusPrefix.trim();
  const normalizedPrefix = trimmedPrefix
    ? (trimmedPrefix.startsWith("/") ? trimmedPrefix : `/${trimmedPrefix}`).replace(/\/+$/, "")
    : "";
  const basePath = baseUrl.pathname.replace(/\/+$/, "");

  baseUrl.pathname = `${basePath}${normalizedPrefix}/api/v1/query_range`;

  return { url: baseUrl, normalizedDirectUrl };
}

/**
 * Fetch metrics directly from a Prometheus URL, bypassing the K8s service proxy.
 * Used for OpenShift (kube-rbac-proxy with a static bearer token) and Azure Monitor
 * Managed Service for Prometheus (automatic Microsoft Entra ID bearer tokens).
 */
async function fetchDirectMetrics(
  proxyFetch: ProxyFetch,
  azureTokenProvider: AzurePrometheusTokenProvider,
  cluster: Cluster,
  prometheusPrefix: string,
  directUrl: string,
  isAzure: boolean,
  requestMethod: "GET" | "POST",
  params: URLSearchParams,
): Promise<unknown> {
  const { url: targetUrl, normalizedDirectUrl } = buildDirectQueryRangeUrl(directUrl, prometheusPrefix, isAzure);

  if (requestMethod === "GET") {
    targetUrl.search = params.toString();
  }

  const urlString = targetUrl.toString();
  const staticBearerToken = isAzure ? undefined : cluster.preferences.prometheus?.bearerToken?.trim() || undefined;

  const executeRequest = async (bearerToken: string | undefined) => {
    const headers: Record<string, string> = {};

    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }

    if (requestMethod === "POST") {
      headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
    }

    return proxyFetch(urlString, {
      method: requestMethod,
      headers,
      body: requestMethod === "POST" ? params.toString() : undefined,
      ...(isAzure ? { redirect: "error" as const } : {}),
    });
  };

  const initialToken = isAzure ? await azureTokenProvider.getToken(cluster, normalizedDirectUrl) : staticBearerToken;
  let response = await executeRequest(initialToken);

  if (response.status === 401 && isAzure && initialToken) {
    await response.body?.cancel().catch(() => {});
    const refreshedToken = await azureTokenProvider.refreshToken(cluster, normalizedDirectUrl, initialToken);

    response = await executeRequest(refreshedToken);
  }

  if (!response.ok) {
    const body = (await response.text().catch(() => "")).trim();
    const reason = body || response.statusText || String(response.status);

    throw Object.assign(
      new Error(`Failed to ${requestMethod} ${urlString} for clusterId=${cluster.id}: ${reason}`, {
        cause: response,
      }),
      { statusCode: response.status, error: reason },
    );
  }

  return response.json();
}

const getMetricsInjectable = getInjectable({
  id: "get-metrics",

  instantiate: (di): GetMetrics => {
    const k8sRequest = di.inject(k8sRequestInjectable);
    const proxyFetch = di.inject(proxyFetchInjectable);
    const azureTokenProvider = di.inject(azurePrometheusTokenProviderInjectable);

    return async (cluster, prometheusPath, queryParams) => {
      const prometheusPrefix = cluster.preferences.prometheus?.prefix || "";
      const requestMethod = cluster.preferences.prometheusRequestMethod === "GET" ? "GET" : "POST";
      const params = new URLSearchParams();

      for (const [key, value] of object.entries(queryParams)) {
        params.append(key, value.toString());
      }

      const providerKind = cluster.preferences.prometheusProvider?.type;
      const directUrl = cluster.preferences.prometheus?.directUrl?.trim();

      if (directUrl && supportsDirectUrlProvider(providerKind)) {
        return fetchDirectMetrics(
          proxyFetch,
          azureTokenProvider,
          cluster,
          prometheusPrefix,
          directUrl,
          providerKind === azurePrometheusProviderKind,
          requestMethod,
          params,
        );
      }

      const queryRangePath = `/api/v1/namespaces/${prometheusPath}/proxy${prometheusPrefix}/api/v1/query_range`;

      if (requestMethod === "GET") {
        return k8sRequest(cluster, `${queryRangePath}?${params.toString()}`, {
          timeout: 0,
          method: "GET",
        });
      }

      return k8sRequest(cluster, queryRangePath, {
        timeout: 0,
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: params.toString(),
      });
    };
  },
});

export default getMetricsInjectable;
