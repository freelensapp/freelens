/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { getAppliedMimirTenant, getAppliedPrometheusSettings } from "../common/cluster/prometheus-service-source";
import { withTimeout } from "../common/fetch/timeout-controller";
import { parseExternalPrometheusUrl } from "../features/cluster/external-prometheus-secret/common/parse-external-url";
import externalPrometheusSecretsInjectable from "../features/cluster/external-prometheus-secret/main/external-prometheus-secrets.injectable";
import openShiftPrometheusTokensInjectable from "../features/cluster/openshift-prometheus-token/main/openshift-prometheus-tokens.injectable";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import k8sRequestInjectable from "./k8s-request.injectable";

import type { Cluster } from "../common/cluster/cluster";
import type { ExternalPrometheusAuth } from "../common/cluster-types";
import type { ProxyFetch } from "./fetch/proxy-fetch.injectable";

export interface PrometheusRequest {
  /**
   * The endpoint of the HTTP API of Prometheus: `query` for one instant, `query_range` for a range of time.
   */
  readonly endpoint: "query" | "query_range";
  readonly params: URLSearchParams;
  /**
   * The path prefix the provider found with the service. The one in the settings of the cluster wins
   * when the settings apply, that is, when the user set the address.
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
 * path prefix, the direct or external URL, and the tenant of Mimir. The prefix and the URLs apply only when the user set
 * the address. `prometheusPath` is the path of the service for the proxy of the API server, which says whether to use HTTPS.
 */
export type RequestPrometheus = (
  cluster: Cluster,
  prometheusPath: string,
  request: PrometheusRequest,
) => Promise<unknown>;

/**
 * Query Prometheus directly at its URL, bypassing the K8s service proxy.
 * Used for environments like OpenShift where Prometheus requires bearer token
 * authentication via kube-rbac-proxy, and for a Prometheus API outside the cluster.
 */
async function requestDirectUrl(
  proxyFetch: ProxyFetch,
  cluster: Cluster,
  apiUrl: string,
  requestMethod: "GET" | "POST",
  authHeaders: Record<string, string> | undefined,
  { params, timeout: timeoutMs, signal }: PrometheusRequest,
): Promise<unknown> {
  const url = requestMethod === "GET" ? `${apiUrl}?${params.toString()}` : apiUrl;
  const headers: Record<string, string> = { ...authHeaders };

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
    const logger = di.inject(loggerInjectionToken);
    const clustersWithUnreadableToken = new Set<string>();

    /**
     * The token for the direct URL: the one that could not be moved out of the settings, otherwise the encrypted one,
     * which is given only for the origin it was typed for. Without one the query goes out without authentication.
     */
    const getBearerToken = async (cluster: Cluster, directUrl: string, tokenInSettings: string | undefined) => {
      if (tokenInSettings) {
        return tokenInSettings;
      }

      try {
        const token = await di.inject(openShiftPrometheusTokensInjectable).get(cluster.id, directUrl);

        clustersWithUnreadableToken.delete(cluster.id);

        return token;
      } catch (error) {
        // Once, as every view of the cluster sends queries. A system without a secret store ends here as well.
        if (!clustersWithUnreadableToken.has(cluster.id)) {
          clustersWithUnreadableToken.add(cluster.id);
          logger.warn(`[REQUEST-PROMETHEUS]: no token for the direct URL of ${cluster.id}: ${error}`);
        }

        return undefined;
      }
    };

    const getExternalAuthHeaders = async (
      cluster: Cluster,
      externalUrl: string,
      auth: ExternalPrometheusAuth | undefined,
    ): Promise<Record<string, string>> => {
      if (!auth) {
        return {};
      }

      // The status is what Prometheus would answer. An error without one counts as transient, and is retried.
      const cause = { status: 401 };
      const secret = await di
        .inject(externalPrometheusSecretsInjectable)
        .get(cluster.id, externalUrl)
        .catch((error) => {
          throw new Error(
            `Could not read the token or password for the external URL of Prometheus for clusterId=${cluster.id}: ${error}`,
            { cause },
          );
        });

      if (secret === undefined) {
        throw new Error(
          `No token or password is stored for the external URL of Prometheus for clusterId=${cluster.id}`,
          { cause },
        );
      }

      return {
        Authorization:
          auth.type === "basic"
            ? `Basic ${Buffer.from(`${auth.username}:${secret}`).toString("base64")}`
            : `Bearer ${secret}`,
      };
    };

    return async (cluster, prometheusPath, request) => {
      const { endpoint, params, prefix, timeout, signal } = request;
      const requestMethod = cluster.preferences.prometheusRequestMethod === "GET" ? "GET" : "POST";
      const settings = getAppliedPrometheusSettings(cluster.preferences);
      const endpointPath = `/api/v1/${endpoint}`;
      const apiPath = `${settings?.prefix || prefix || ""}${endpointPath}`;

      if (settings?.directUrl) {
        const bearerToken = await getBearerToken(cluster, settings.directUrl, settings.bearerToken);

        signal?.throwIfAborted();

        return requestDirectUrl(
          proxyFetch,
          cluster,
          `${settings.directUrl.replace(/\/+$/, "")}${apiPath}`,
          requestMethod,
          bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
          request,
        );
      }

      const tenant = getAppliedMimirTenant(cluster.preferences);
      const tenantHeaders = tenant ? { "X-Scope-OrgID": tenant } : undefined;

      if (settings?.externalUrl) {
        const { origin, pathname } = parseExternalPrometheusUrl(settings.externalUrl);
        const authHeaders = await getExternalAuthHeaders(cluster, settings.externalUrl, settings.externalAuth);

        signal?.throwIfAborted();

        return requestDirectUrl(
          proxyFetch,
          cluster,
          `${origin}${pathname.replace(/\/+$/, "")}${endpointPath}`,
          requestMethod,
          { ...tenantHeaders, ...authHeaders },
          request,
        );
      }

      const proxyPath = `/api/v1/namespaces/${prometheusPath}/proxy${apiPath}`;

      if (requestMethod === "GET") {
        return k8sRequest(cluster, `${proxyPath}?${params.toString()}`, {
          timeout,
          method: "GET",
          headers: tenantHeaders,
          signal,
        });
      }

      return k8sRequest(cluster, proxyPath, {
        timeout,
        method: "POST",
        headers: {
          ...tenantHeaders,
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: params.toString(),
        signal,
      });
    };
  },
});

export default requestPrometheusInjectable;
