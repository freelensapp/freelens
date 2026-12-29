/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { object } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { withTimeout } from "../common/fetch/timeout-controller";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import k8sRequestInjectable from "./k8s-request.injectable";

import type { Cluster } from "../common/cluster/cluster";
import type { RequestMetricsParams } from "../common/k8s-api/endpoints/metrics.api/request-metrics.injectable";
import type { ProxyFetch } from "./fetch/proxy-fetch.injectable";

/**
 * How long main waits for the answer of one query, through the proxy of the service and from a direct URL alike.
 *
 * Prometheus and Thanos Query cut a query at two minutes by default (`--query.timeout`), so a query still without an
 * answer after 150 s is not one that the backend would still answer: the connection stalled on its way, and nothing
 * else ends it, because the API server does not apply its request timeout to the proxy of a service. A view refreshes
 * its metrics one request at a time, so a query without a bound would hold back every later refresh. The route does
 * not run a query cut by it again: it repeats no attempt that took 10 s or more.
 */
export const metricsQueryTimeoutMs = 150_000;

export type GetMetrics = (
  cluster: Cluster,
  prometheusPath: string,
  queryParams: RequestMetricsParams & { query: string },
  signal?: AbortSignal,
  prefix?: string,
) => Promise<unknown>;

const restrictedProxyHeaders = new Set(["authorization", "content-length", "content-type", "cookie", "host"]);

function sanitizeProxyHeaders(customHeaders?: Record<string, string>): Record<string, string> {
  if (!customHeaders) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(customHeaders).filter(([key]) => !restrictedProxyHeaders.has(key.toLowerCase())),
  );
}

function buildDirectMetricsUrl(
  directUrl: string,
  prometheusPrefix: string,
  useHttps: boolean | undefined,
  requestMethod: "GET" | "POST",
  params: URLSearchParams,
): string {
  const trimmed = directUrl.trim();
  const normalizedUrl = useHttps ? trimmed.replace(/^http:\/\//i, "https://") : trimmed;
  let parsed: URL;

  try {
    parsed = new URL(normalizedUrl);
  } catch {
    throw new Error(`Invalid Prometheus direct URL: "${directUrl}"`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported Prometheus direct URL protocol: "${parsed.protocol}"`);
  }

  const basePath = parsed.pathname.replace(/\/+$/, "");
  const normalizedPrefix = prometheusPrefix
    ? prometheusPrefix.startsWith("/")
      ? prometheusPrefix
      : `/${prometheusPrefix}`
    : "";

  parsed.pathname = `${basePath}${normalizedPrefix}/api/v1/query_range`;
  parsed.search = requestMethod === "GET" ? params.toString() : "";

  return parsed.toString();
}

/**
 * Fetch metrics directly from a Prometheus-compatible URL, bypassing the K8s
 * service proxy. Used when a directUrl is configured (e.g. OpenShift routes,
 * external Mimir endpoints with custom headers such as X-Scope-OrgID).
 */
async function fetchDirectMetrics(
  proxyFetch: ProxyFetch,
  cluster: Cluster,
  prometheusPrefix: string,
  directUrl: string,
  requestMethod: "GET" | "POST",
  params: URLSearchParams,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const useHttps = cluster.preferences.prometheus?.https;
  const url = buildDirectMetricsUrl(directUrl, prometheusPrefix, useHttps, requestMethod, params);
  const headers: Record<string, string> = {};
  const bearerToken = cluster.preferences.prometheus?.bearerToken;
  const customHeaders = cluster.preferences.prometheus?.customHeaders;

  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  if (customHeaders) {
    Object.assign(headers, customHeaders);
  }

  if (requestMethod === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
  }

  const timeout = withTimeout(metricsQueryTimeoutMs);

  try {
    const response = await proxyFetch(url, {
      method: requestMethod,
      headers,
      body: requestMethod === "POST" ? params.toString() : undefined,
      signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
    });

    if (!response.ok) {
      throw new Error(`Failed to ${requestMethod} ${url} for clusterId=${cluster.id}: ${response.statusText}`, {
        cause: response,
      });
    }

    return await response.json();
  } finally {
    timeout.done();
  }
}

const getMetricsInjectable = getInjectable({
  id: "get-metrics",

  instantiate: (di): GetMetrics => {
    const k8sRequest = di.inject(k8sRequestInjectable);
    const proxyFetch = di.inject(proxyFetchInjectable);

    return async (cluster, prometheusPath, queryParams, signal, prefix) => {
      const prometheusPrefix = prefix ?? cluster.preferences.prometheus?.prefix ?? "";
      const requestMethod = cluster.preferences.prometheusRequestMethod === "GET" ? "GET" : "POST";
      const params = new URLSearchParams();

      for (const [key, value] of object.entries(queryParams)) {
        params.append(key, value.toString());
      }

      const directUrl = cluster.preferences.prometheus?.directUrl;

      if (directUrl) {
        return fetchDirectMetrics(proxyFetch, cluster, prometheusPrefix, directUrl, requestMethod, params, signal);
      }

      const queryRangePath = `/api/v1/namespaces/${prometheusPath}/proxy${prometheusPrefix}/api/v1/query_range`;
      // The service proxy of the Kubernetes API passes these on to the service, e.g. the X-Scope-OrgID tenant that a
      // multi-tenant Mimir needs inside the cluster as well. Restricted headers (such as Authorization or Host) are
      // omitted so they cannot interfere with the Kubernetes API client.
      const customHeaders = sanitizeProxyHeaders(cluster.preferences.prometheus?.customHeaders);

      if (requestMethod === "GET") {
        return k8sRequest(cluster, `${queryRangePath}?${params.toString()}`, {
          timeout: metricsQueryTimeoutMs,
          method: "GET",
          signal,
          headers: { ...customHeaders },
        });
      }

      return k8sRequest(cluster, queryRangePath, {
        timeout: metricsQueryTimeoutMs,
        method: "POST",
        headers: {
          ...customHeaders,
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: params.toString(),
        signal,
      });
    };
  },
});

export default getMetricsInjectable;
