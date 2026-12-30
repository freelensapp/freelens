/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { withTimeout } from "../common/fetch/timeout-controller";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import k8sRequestInjectable from "./k8s-request.injectable";

import type { Cluster } from "../common/cluster/cluster";
import type { ProxyFetch } from "./fetch/proxy-fetch.injectable";

export interface PrometheusRequest {
  /**
   * The endpoint of the HTTP API of Prometheus: `query` for one instant, `query_range` for a range of time.
   */
  readonly endpoint: "query" | "query_range";
  readonly params: URLSearchParams;
  /**
   * The path prefix the provider found with the service. The one in the settings of the cluster wins.
   */
  readonly prefix?: string;
  /**
   * How long to wait for the answer, in milliseconds.
   */
  readonly timeout: number;
  readonly signal?: AbortSignal;
}

/**
 * Sends a query to the Prometheus of a cluster, with the settings of the cluster for such requests: GET or POST, the
 * path prefix, and the direct URL. `prometheusPath` is the path of the service for the proxy of the API server, which
 * says whether to use HTTPS.
 */
export type RequestPrometheus = (
  cluster: Cluster,
  prometheusPath: string,
  request: PrometheusRequest,
) => Promise<unknown>;

/**
 * Query Prometheus directly at its URL, bypassing the K8s service proxy.
 * Used for environments like OpenShift where Prometheus requires bearer token
 * authentication via kube-rbac-proxy.
 */
async function requestDirectUrl(
  proxyFetch: ProxyFetch,
  cluster: Cluster,
  apiUrl: string,
  requestMethod: "GET" | "POST",
  { params, timeout: timeoutMs, signal }: PrometheusRequest,
): Promise<unknown> {
  const url = requestMethod === "GET" ? `${apiUrl}?${params.toString()}` : apiUrl;
  const headers: Record<string, string> = {};
  const bearerToken = cluster.preferences.prometheus?.bearerToken;

  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }

  if (requestMethod === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded;charset=UTF-8";
  }

  const timeout = withTimeout(timeoutMs);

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

const requestPrometheusInjectable = getInjectable({
  id: "request-prometheus",

  instantiate: (di): RequestPrometheus => {
    const k8sRequest = di.inject(k8sRequestInjectable);
    const proxyFetch = di.inject(proxyFetchInjectable);

    return async (cluster, prometheusPath, request) => {
      const { endpoint, params, prefix, timeout, signal } = request;
      const requestMethod = cluster.preferences.prometheusRequestMethod === "GET" ? "GET" : "POST";
      const apiPath = `${cluster.preferences.prometheus?.prefix || prefix || ""}/api/v1/${endpoint}`;
      const directUrl = cluster.preferences.prometheus?.directUrl;

      if (directUrl) {
        return requestDirectUrl(
          proxyFetch,
          cluster,
          `${directUrl.replace(/\/+$/, "")}${apiPath}`,
          requestMethod,
          request,
        );
      }

      const proxyPath = `/api/v1/namespaces/${prometheusPath}/proxy${apiPath}`;

      if (requestMethod === "GET") {
        return k8sRequest(cluster, `${proxyPath}?${params.toString()}`, { timeout, method: "GET", signal });
      }

      return k8sRequest(cluster, proxyPath, {
        timeout,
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

export default requestPrometheusInjectable;
