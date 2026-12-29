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

/**
 * Fetch metrics directly from a Prometheus URL, bypassing the K8s service proxy.
 * Used for environments like OpenShift where Prometheus requires bearer token
 * authentication via kube-rbac-proxy.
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
  const queryRangePath = `${directUrl.replace(/\/+$/, "")}${prometheusPrefix}/api/v1/query_range`;
  const url = requestMethod === "GET" ? `${queryRangePath}?${params.toString()}` : queryRangePath;
  const headers: Record<string, string> = {};
  const bearerToken = cluster.preferences.prometheus?.bearerToken;

  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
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
      const prometheusPrefix = cluster.preferences.prometheus?.prefix || prefix || "";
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

      if (requestMethod === "GET") {
        return k8sRequest(cluster, `${queryRangePath}?${params.toString()}`, {
          timeout: metricsQueryTimeoutMs,
          method: "GET",
          signal,
        });
      }

      return k8sRequest(cluster, queryRangePath, {
        timeout: metricsQueryTimeoutMs,
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: params.toString(),
        signal,
      });
    };
  },
});

export default getMetricsInjectable;
