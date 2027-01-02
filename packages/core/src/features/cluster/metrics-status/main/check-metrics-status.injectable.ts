/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { object } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { isMetricsFetchingEnabled } from "../../../../common/cluster/metrics-fetching";
import {
  getAppliedPrometheusSettings,
  getPrometheusServiceSource,
} from "../../../../common/cluster/prometheus-service-source";
import { initialFilesystemMountpoints } from "../../../../common/cluster-types";
import { withTimeout } from "../../../../common/fetch/timeout-controller";
import { PrometheusServiceNotFoundError } from "../../../../main/cluster/prometheus-handler/prometheus-handler";
import prometheusHandlerInjectable from "../../../../main/cluster/prometheus-handler/prometheus-handler.injectable";
import k8sRequestInjectable from "../../../../main/k8s-request.injectable";
import getPrometheusProviderByKindInjectable from "../../../../main/prometheus/get-by-kind.injectable";
import requestPrometheusInjectable from "../../../../main/request-prometheus.injectable";
import userPreferencesStateInjectable from "../../../user-preferences/common/state.injectable";
import { describeFailure } from "./describe-failure";

import type { Cluster } from "../../../../common/cluster/cluster";
import type { PrometheusDetails } from "../../../../main/cluster/prometheus-handler/prometheus-handler";
import type {
  MetricsGroup,
  MetricsServerStatus,
  MetricsStatus,
  PrometheusSource,
  PrometheusStatus,
} from "../common/channel";

/**
 * How long to wait for the answer of one request.
 */
const requestTimeoutMs = 10_000;

/**
 * How long to wait for a query with all that comes before it, as the token read from the secret store of the system,
 * which can wait for the user.
 */
const queryTimeoutMs = 15_000;

/**
 * How long to wait for the service to be found, which may take a query of its own.
 */
const detectionTimeoutMs = 20_000;

/**
 * How many nodes to ask for: enough to tell whether the metrics are of this cluster.
 */
const maxNodes = 50;

/**
 * One query for each group, and none with a rate, as a Prometheus that has just started has no answer for it yet.
 */
const queryOfGroup: Record<MetricsGroup, { category: string; queryName: string }> = {
  nodes: { category: "cluster", queryName: "memoryUsage" },
  containers: { category: "nodes", queryName: "workloadMemoryUsage" },
  requests: { category: "cluster", queryName: "memoryRequests" },
};

const hasSeries = (answer: unknown): boolean => {
  const { status, data } = (answer ?? {}) as { status?: unknown; data?: { result?: unknown } };

  if (status !== "success" || !Array.isArray(data?.result)) {
    throw new Error("The answer is not from the API of Prometheus");
  }

  return data.result.length > 0;
};

async function within<T>(timeoutMs: number, run: () => Promise<T>): Promise<T> {
  const timeout = withTimeout(timeoutMs);
  const timedOut = new Promise<never>((_resolve, reject) => {
    timeout.signal.addEventListener("abort", () => reject(timeout.signal.reason));
  });

  try {
    return await Promise.race([run(), timedOut]);
  } finally {
    timeout.done();
  }
}

export type CheckMetricsStatus = (cluster: Cluster) => Promise<MetricsStatus>;

/**
 * Tries whether a cluster has metrics with its settings of now: finds the Prometheus as the metrics route does, and asks
 * it for some of the metrics that the views show.
 */
const checkMetricsStatusInjectable = getInjectable({
  id: "check-metrics-status",

  instantiate: (di): CheckMetricsStatus => {
    const k8sRequest = di.inject(k8sRequestInjectable);
    const requestPrometheus = di.inject(requestPrometheusInjectable);
    const getPrometheusProviderByKind = di.inject(getPrometheusProviderByKindInjectable);
    const userPreferences = di.inject(userPreferencesStateInjectable);

    /**
     * The names of the nodes for the queries, as the views send them, so that the metrics of other clusters in the same
     * Prometheus do not count. Without a permission to list the nodes, any metrics do.
     */
    const getNodeNames = async (cluster: Cluster): Promise<string | undefined> => {
      try {
        const { items } = (await k8sRequest(cluster, `/api/v1/nodes?limit=${maxNodes}`, {
          timeout: requestTimeoutMs,
          headers: { Accept: "application/json;as=PartialObjectMetadataList;v=v1;g=meta.k8s.io,application/json" },
        })) as { items: { metadata: { name: string } }[] };

        return items.map(({ metadata }) => metadata.name).join("|") || undefined;
      } catch {
        return undefined;
      }
    };

    const getSource = (cluster: Cluster, { provider, prometheusPath }: PrometheusDetails): PrometheusSource => {
      const { directUrl, externalUrl } = getAppliedPrometheusSettings(cluster.preferences) ?? {};

      return {
        provider: provider.name,
        address: directUrl || externalUrl || prometheusPath.replace("/services/", "/").replace("/https:", "/"),
        isAutoDetected: !cluster.preferences.prometheusProvider?.type,
      };
    };

    const queryGroups = async (cluster: Cluster, details: PrometheusDetails): Promise<PrometheusStatus> => {
      const { provider, prometheusPath, prefix, queryOpts } = details;
      const source = getSource(cluster, details);
      const nodes = await getNodeNames(cluster);
      const mountpoints = cluster.preferences.filesystemMountpoints || initialFilesystemMountpoints;
      const groups = object.keys(queryOfGroup);
      const results = await Promise.allSettled(
        groups.map(async (group) => {
          const { category, queryName } = queryOfGroup[group];
          const opts = { category, mountpoints, ...(nodes ? { nodes } : {}), ...queryOpts };
          const query = provider.getQuery(opts, queryName);

          return (
            query !== undefined &&
            hasSeries(
              await within(queryTimeoutMs, () =>
                requestPrometheus(cluster, prometheusPath, {
                  endpoint: "query",
                  params: new URLSearchParams({ query: query.trim() }),
                  prefix,
                  timeout: requestTimeoutMs,
                }),
              ),
            )
          );
        }),
      );
      const groupsWith = (hasData: boolean) =>
        groups.filter((_, i) => {
          const result = results[i];

          return result.status === "fulfilled" && result.value === hasData;
        });
      const rejected = results.find((result) => result.status === "rejected");
      const failure = rejected && (await describeFailure(rejected.reason));

      return failure && results.every(({ status }) => status === "rejected")
        ? { state: "failed", source, failure }
        : { state: "answered", source, withData: groupsWith(true), withoutData: groupsWith(false), failure };
    };

    const checkPrometheus = async (cluster: Cluster): Promise<PrometheusStatus> => {
      const { preferences } = cluster;

      if (getPrometheusServiceSource(preferences, userPreferences.autoDetectPrometheus) === "none") {
        return { state: "auto-detection-off" };
      }

      try {
        const handler = di.inject(prometheusHandlerInjectable, cluster);

        return await queryGroups(cluster, await within(detectionTimeoutMs, () => handler.getPrometheusDetails()));
      } catch (error) {
        if (error instanceof PrometheusServiceNotFoundError && !error.listingFailure) {
          const kind = preferences.prometheusProvider?.type;

          return {
            state: "not-found",
            provider: kind && getPrometheusProviderByKind(kind).name,
            namespaces: [...error.namespaces],
            forbiddenNamespaces: [...error.forbiddenNamespaces],
          };
        }

        return {
          state: "failed",
          failure: await describeFailure(
            error instanceof PrometheusServiceNotFoundError ? error.listingFailure : error,
          ),
        };
      }
    };

    const checkMetricsServer = async (cluster: Cluster): Promise<MetricsServerStatus> => {
      try {
        await k8sRequest(cluster, "/apis/metrics.k8s.io/v1beta1/nodes", { timeout: requestTimeoutMs });

        return { state: "answered" };
      } catch (error) {
        const failure = await describeFailure(error);

        return failure.httpStatus === 404 ? { state: "not-installed" } : { state: "failed", failure };
      }
    };

    return async (cluster) => {
      if (!isMetricsFetchingEnabled(cluster.preferences, userPreferences.fetchMetrics)) {
        return { state: "fetching-disabled" };
      }

      // A request to a cluster that is not connected would connect it.
      if (!cluster.available.get()) {
        return { state: "disconnected" };
      }

      const [prometheus, metricsServer] = await Promise.all([checkPrometheus(cluster), checkMetricsServer(cluster)]);

      return { state: "checked", prometheus, metricsServer };
    };
  },
});

export default checkMetricsStatusInjectable;
