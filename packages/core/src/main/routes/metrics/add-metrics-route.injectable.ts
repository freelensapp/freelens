/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { isDefined, isRequestError, object } from "@freelensapp/utilities";
import { isObject } from "es-toolkit/compat";
import { runInAction } from "mobx";
import { isMetricsFetchingEnabled } from "../../../common/cluster/metrics-fetching";
import { ClusterMetadataKey, initialFilesystemMountpoints } from "../../../common/cluster-types";
import { apiPrefix } from "../../../common/vars";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import prometheusHandlerInjectable from "../../cluster/prometheus-handler/prometheus-handler.injectable";
import getMetricsInjectable from "../../get-metrics.injectable";
import { clusterRoute } from "../../router/route";
import { getRouteInjectable } from "../../router/router.injectable";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusMetadata } from "../../../common/cluster-types";
import type { GetMetrics } from "../../get-metrics.injectable";

/**
 * The answer for a query the provider has no metric for: what Prometheus returns for a query without series, so
 * the views show it the same way.
 */
const emptyMetricResult = () => ({ status: "success", data: { resultType: "matrix", result: [] } });

/**
 * The parameters of a range query that the route passes on to Prometheus. A client can send others, as the renderer
 * sends `kubernetes_namespace`, which nothing reads: Prometheus ignores an unknown parameter, but the API of Google
 * Cloud Managed Service for Prometheus rejects the whole query with 400 INVALID_ARGUMENT.
 */
const rangeQueryParams = ["start", "end", "step"] as const;

// This is used for backoff retry tracking.
const ATTEMPTS = [false, false, false, false, true];

/**
 * A failed attempt that took at least this long ran into a timeout on its way to Prometheus, or is a query heavy
 * enough that running it again only adds to the load that made it fail.
 */
const longAttemptMs = 10_000;

/**
 * How the proxies and Prometheus describe a query they cut: the API server's "Timeout: request did not complete
 * within the allotted timeout", Prometheus' `"errorType":"timeout"` and "query timed out", Go's "context deadline
 * exceeded".
 */
const timeoutDescription = /\btime(?:d ?)?out\b|deadline exceeded/i;

function statusOf(error: Error): number | undefined {
  if (isRequestError(error) && typeof error.statusCode === "number") {
    return error.statusCode;
  }

  // A request to a direct URL gives the response as the cause, and no status on the error.
  const status = (error.cause as { status?: unknown } | undefined)?.status;

  return typeof status === "number" ? status : undefined;
}

/**
 * Whether a failed attempt is worth repeating: only a fast failure that did not run into a timeout. A query that
 * timed out, or failed only after a long time, would take as long the next time, and every attempt runs the whole
 * query in Prometheus again, after the client has given up on the previous one.
 */
function isTransientFailure(error: unknown, duration: number): boolean {
  // fetch gives up with a DOMException, which is not always an Error.
  const name = isObject(error) ? (error as { name?: unknown }).name : undefined;

  if (name === "AbortError" || name === "TimeoutError") {
    return false;
  }

  if (!(error instanceof Error) || duration >= longAttemptMs || (isRequestError(error) && error.timedOut)) {
    return false;
  }

  const status = statusOf(error);

  // No status: the request did not get an answer at all, as when the connection was refused or reset.
  if (status === undefined) {
    return true;
  }

  if (status < 500 || status === 504) {
    return false;
  }

  const body = isRequestError(error) ? error.error : undefined;

  return !(body && timeoutDescription.test(body));
}

interface MetricsErrorDescription {
  query: string;
  status?: number;
  response?: string;
  message?: string;
}

async function describeError(query: string, error: unknown): Promise<MetricsErrorDescription> {
  if (!(error instanceof Error)) {
    return { query, message: String(error) };
  }

  const cause = error.cause as any;

  // Duck-type check for a Response
  const looksLikeResponse = cause && typeof cause.text === "function" && typeof cause.status === "number";

  if (looksLikeResponse) {
    try {
      const bodyText = await cause.text();

      if (bodyText) {
        return {
          query,
          status: cause.status,
          response: bodyText.trim(),
        };
      }
    } catch {
      // body already consumed or unreadable — fall through
    }
  }

  // k8sRequest reads the body itself, to keep what the proxy explains in it, so the response that it gives as the
  // cause has no body left: the status and the body are on the error.
  if (isRequestError(error) && typeof error.statusCode === "number") {
    return { query, status: error.statusCode, response: error.error ?? error.message };
  }

  return { query, message: error.message };
}

interface ClosingResponse {
  readonly writableEnded: boolean;
  on(event: "close", listener: () => void): unknown;
  off(event: "close", listener: () => void): unknown;
}

function isMetricsErrorDescription(value: unknown): value is MetricsErrorDescription {
  return isObject(value) && typeof (value as { query?: unknown }).query === "string";
}

const loadMetricsFor =
  (getMetrics: GetMetrics) =>
  async (
    promQueries: string[],
    cluster: Cluster,
    prometheusPath: string,
    queryParams: Partial<Record<string, string>>,
    signal?: AbortSignal,
    prefix?: string,
  ): Promise<PromiseSettledResult<any>[]> => {
    const queries = promQueries.map((p) => p.trim());
    const loaders = new Map<string, Promise<any>>();

    async function loadMetric(query: string): Promise<any> {
      async function loadMetricHelper(): Promise<any> {
        for (const [attempt, lastAttempt] of ATTEMPTS.entries()) {
          // A request dropped before this attempt, while the provider was detected or during the delay before a
          // repeat, sends nothing: getMetrics need not honour a signal that aborted before the call.
          signal?.throwIfAborted();

          const startedAt = Date.now();

          try {
            return await getMetrics(cluster, prometheusPath, { query, ...queryParams }, signal, prefix);
          } catch (error) {
            if (lastAttempt || signal?.aborted || !isTransientFailure(error, Date.now() - startedAt)) {
              const description = await describeError(query, error);
              throw new Error("Metrics not available", { cause: description });
            }

            await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1000)); // add delay before repeating request
          }
        }
      }

      return loaders.get(query) ?? loaders.set(query, loadMetricHelper()).get(query);
    }

    return Promise.allSettled(queries.map(loadMetric));
  };

/**
 * The results of queries whose answers are given by position, all or none: the first failure fails them all.
 */
const allOrNone = (results: PromiseSettledResult<any>[]): any[] =>
  results.map((result) => {
    if (result.status === "rejected") {
      throw result.reason;
    }

    return result.value;
  });

const addMetricsRouteInjectable = getRouteInjectable({
  id: "add-metrics-route",

  instantiate: (di) => {
    const getMetrics = di.inject(getMetricsInjectable);
    const loadMetrics = loadMetricsFor(getMetrics);
    const logger = di.inject(loggerInjectionToken);
    const userPreferences = di.inject(userPreferencesStateInjectable);

    const logFailure = (cluster: Cluster, error: unknown) => {
      const description = error instanceof Error && isMetricsErrorDescription(error.cause) ? error.cause : undefined;
      const message = `[METRICS-ROUTE]: failed to get metrics for clusterId=${cluster.id}: ${error}`;

      if (description?.status === 422) {
        logger.warn(`[METRICS-ROUTE]: query failed for clusterId=${cluster.id}`, description);
      } else if (description) {
        logger.warn(message, description);
      } else {
        // The route is polled, and a cluster without Prometheus is common: the errors of the providers would flood
        // the log on every request.
        logger.warn(message);
      }
    };

    return clusterRoute({
      method: "post",
      path: `${apiPrefix}/metrics`,
    })(async ({ cluster, payload, query, raw }) => {
      // The Nodes list and extensions ask for metrics whatever the settings are, so the requests stop here.
      if (!isMetricsFetchingEnabled(cluster.preferences, userPreferences.fetchMetrics)) {
        return { response: {} };
      }

      // The renderer drops the request of a refresh that a newer one replaced. Cancelling the queries closes their
      // requests to Prometheus, which then stops evaluating them, rather than running them to the end for nobody.
      const controller = new AbortController();
      const { signal } = controller;
      // Both kinds of response emit "close", but the overloads of their `on` leave the union without a call signature
      const response: ClosingResponse | undefined = raw?.res;
      const abortWhenDropped = () => {
        if (!response?.writableEnded) {
          controller.abort();
        }
      };

      response?.on("close", abortWhenDropped);

      const queryParams: Partial<Record<string, string>> = Object.fromEntries(
        rangeQueryParams.flatMap((name) => {
          const value = query.get(name);

          return value === null ? [] : [[name, value]];
        }),
      );
      const prometheusMetadata: ClusterPrometheusMetadata = {};
      const prometheusHandler = di.inject(prometheusHandlerInjectable, cluster);
      const mountpoints = cluster.preferences.filesystemMountpoints || initialFilesystemMountpoints;

      try {
        const {
          prometheusPath,
          provider,
          prefix,
          queryOpts: serviceQueryOpts,
        } = await prometheusHandler.getPrometheusDetails();

        prometheusMetadata.provider = provider?.kind;
        prometheusMetadata.autoDetected = !cluster.preferences.prometheusProvider?.type;

        if (!prometheusPath) {
          prometheusMetadata.success = false;

          return { response: {} };
        }

        // return data in same structure as query
        if (typeof payload === "string") {
          const [data] = allOrNone(await loadMetrics([payload], cluster, prometheusPath, queryParams, signal, prefix));

          return { response: data };
        }

        if (Array.isArray(payload)) {
          const data = allOrNone(await loadMetrics(payload, cluster, prometheusPath, queryParams, signal, prefix));

          return { response: data };
        }

        if (isObject(payload)) {
          const data = payload as Record<string, Record<string, string>>;
          const queries = object
            .entries(data)
            .map(([queryName, queryOpts]) =>
              provider.getQuery({ ...queryOpts, mountpoints, ...serviceQueryOpts }, queryName),
            );
          const supportedQueries = queries.filter(isDefined);

          const settled = await loadMetrics(supportedQueries, cluster, prometheusPath, queryParams, signal, prefix);

          if (signal.aborted) {
            return { response: {} };
          }

          const failures = settled.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));

          // A view asks for its metrics together, so one query that Prometheus rejects would leave the view without
          // any of them. Only when every query fails is Prometheus itself taken to be unavailable.
          if (failures.length > 0 && failures.length === settled.length) {
            throw failures[0];
          }

          for (const failure of failures) {
            logFailure(cluster, failure);
          }

          const results = new Map(
            supportedQueries.map((query, i) => {
              const result = settled[i];

              return [query, result.status === "fulfilled" ? result.value : emptyMetricResult()];
            }),
          );
          const response = object.fromEntries(
            object
              .keys(data)
              .map((metricName, i) => [
                metricName,
                queries[i] === undefined ? emptyMetricResult() : results.get(queries[i]),
              ]),
          );

          prometheusMetadata.success = true;

          return { response };
        }

        return { response: {} };
      } catch (error) {
        // Nobody waits for the answer of a dropped request, and its failure says nothing about Prometheus.
        if (signal.aborted) {
          return { response: {} };
        }

        prometheusMetadata.success = false;
        logFailure(cluster, error);

        return { response: {} };
      } finally {
        response?.off("close", abortWhenDropped);

        if (!signal.aborted) {
          runInAction(() => {
            cluster.metadata[ClusterMetadataKey.PROMETHEUS] = prometheusMetadata;
          });
        }
      }
    });
  },
});

export default addMetricsRouteInjectable;
