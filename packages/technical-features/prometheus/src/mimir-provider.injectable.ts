/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getHelmLikeQueryFor } from "./helm-provider.injectable";
import { createPrometheusProvider, findFirstNamespacedService, prometheusProviderInjectionToken } from "./provider";

import type { GetPrometheusQuery } from "./provider";

export const mimirFilterLabelOpt = "mimirFilterLabel";
export const mimirFilterValueOpt = "mimirFilterValue";

// These are the metric names used by the Helm query templates. Keep the list explicit: a new metric must not
// silently escape the cluster filter. The kubelet running-pods query uses an __name__ selector instead.
const metricNames = new Set([
  "container_cpu_usage_seconds_total",
  "container_fs_reads_bytes_total",
  "container_fs_usage_bytes",
  "container_fs_writes_bytes_total",
  "container_memory_working_set_bytes",
  "container_network_receive_bytes_total",
  "container_network_transmit_bytes_total",
  "kube_node_status_allocatable",
  "kube_node_status_capacity",
  "kube_pod_container_resource_limits",
  "kube_pod_container_resource_requests",
  "kube_pod_status_phase",
  "kubelet_volume_stats_capacity_bytes",
  "kubelet_volume_stats_used_bytes",
  "nginx_ingress_controller_bytes_sent_sum",
  "nginx_ingress_controller_request_duration_seconds_sum",
  "nginx_ingress_controller_response_duration_seconds_sum",
  "node_cpu_seconds_total",
  "node_filesystem_avail_bytes",
  "node_filesystem_size_bytes",
  "node_memory_Buffers_bytes",
  "node_memory_Cached_bytes",
  "node_memory_MemFree_bytes",
  "node_memory_MemTotal_bytes",
]);
const queryWords = new Set(["sum", "rate", "max", "by", "on", "and", "group_left"]);
const groupingWords = new Set(["by", "on", "group_left"]);

/** Apply a matcher to every vector selector in a generated Helm query, not to arbitrary user PromQL. */
export function filterMimirQuery(query: string, label: string, value: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(label) || label === "__name__" || !value) {
    throw new Error("Invalid Mimir cluster label filter");
  }

  const matcher = `${label}=${JSON.stringify(value)}`;
  const tokens = /"(?:\\.|[^"\\])*"|[0-9]+(?:\.[0-9]+)?(?:ms|s|m|h|d|w|y)?|[a-zA-Z_:][a-zA-Z0-9_:]*|[{}()]/g;
  let result = "";
  let offset = 0;
  let inSelector = false;
  let pendingGrouping = false;
  let inGrouping = false;

  for (const token of query.matchAll(tokens)) {
    const word = token[0];
    const start = token.index;

    if (start < offset) continue;
    result += query.slice(offset, start);
    offset = start + word.length;

    if (word === "{") {
      if (!/^\s*__name__\s*[!=~]/.test(query.slice(offset))) {
        throw new Error("Unknown selector in Mimir query");
      }
      inSelector = true;
      result += `{${matcher},`;
    } else if (word === "}") {
      inSelector = false;
      result += word;
    } else if (!inSelector && word === "(" && pendingGrouping) {
      pendingGrouping = false;
      inGrouping = true;
      result += word;
    } else if (!inSelector && word === ")" && inGrouping) {
      inGrouping = false;
      result += word;
    } else if (!inSelector && !inGrouping && metricNames.has(word)) {
      if (query[offset] === "{") {
        result += `${word}{${matcher},`;
        offset += 1;
        inSelector = true;
      } else {
        result += `${word}{${matcher}}`;
      }
    } else {
      if (!inSelector && !inGrouping && /^[a-zA-Z_:]/.test(word)) {
        if (!queryWords.has(word)) throw new Error(`Unknown identifier in Mimir query: ${word}`);
        pendingGrouping = groupingWords.has(word);
      }
      result += word;
    }
  }

  return result + query.slice(offset);
}

const helmQuery = getHelmLikeQueryFor({ rateAccuracy: "5m" });
export const getMimirQuery: GetPrometheusQuery = (opts, queryName) => {
  const query = helmQuery(opts, queryName);
  const label = opts[mimirFilterLabelOpt];
  const value = opts[mimirFilterValueOpt];

  if (label === undefined && value === undefined) return query;
  if (!query || !label || !value) throw new Error("Invalid Mimir cluster label filter");

  return filterMimirQuery(query, label, value);
};

const mimirPrometheusProviderInjectable = getInjectable({
  id: "mimir-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: "mimir",
      name: "Mimir",
      isConfigurable: true,
      getQuery: getMimirQuery,
      getService: async (client) => ({
        ...(await findFirstNamespacedService(
          client,
          "app.kubernetes.io/name=mimir,app.kubernetes.io/component=query-frontend",
          "app.kubernetes.io/name=mimir",
          "app=mimir,component=query-frontend",
        )),
        prefix: "/prometheus",
      }),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default mimirPrometheusProviderInjectable;
