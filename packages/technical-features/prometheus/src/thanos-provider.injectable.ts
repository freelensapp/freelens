/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { getHelmLikeQueryFor } from "./helm-provider.injectable";
import {
  createPrometheusProvider,
  findFirstNamespacedService,
  nodeFilter,
  nodeFilterAdditive,
  prometheusProviderInjectionToken,
} from "./provider";

import type { PrometheusProvider } from "./provider";

// Thanos aggregates node-exporter / kube-state-metrics series. Across clusters
// the node-exporter relabeling is not consistent: some clusters add a `node`
// label to those series, others expose only `instance`. In both cases, though,
// node-exporter's `instance` IS the node name (not `<ip>:9100`). The Helm/
// operator styles filter and group node-exporter metrics by `node`, so on any
// cluster that omits that label every node metric (CPU, memory, disk) comes
// back empty. We therefore key all node-exporter queries on `instance`, which
// works whether or not `node` is present.
//
// Kube-state-metrics series (capacity/allocatable, `kube_pod_info`) always
// carry a real `node` label, so those keep using `node`.
//
// Two queries also need their source swapped, because the Helm/operator styles
// derive them from kubelet-scraped metrics (cAdvisor / `kubelet_*`) whose
// `instance` is `<node-ip>:10250` and which carry no usable node identifier:
//
//   - `workloadMemoryUsage` feeds the node list/detail memory bar. We derive
//     node memory usage from node-exporter (`MemTotal - MemAvailable`).
//   - `podUsage` feeds the node detail Pods chart. We count pods per node from
//     kube-state-metrics' `kube_pod_info`.
//
// The "cluster" category feeds both the cluster overview and the node detail
// charts, and both read only the first series of each result. Its queries are
// therefore aggregated into a single series, and filter by node only when
// `opts.nodes` is present: the cluster overview omits it to keep the history
// of replaced nodes.
export const getThanosLikeQueryFor = ({ rateAccuracy }: { rateAccuracy: string }): PrometheusProvider["getQuery"] => {
  const getHelmQuery = getHelmLikeQueryFor({ rateAccuracy });

  return (opts, queryName) => {
    switch (opts.category) {
      case "cluster": {
        const instance = nodeFilter(opts, "instance");
        const instanceAdditive = nodeFilterAdditive(opts, "instance");

        switch (queryName) {
          case "memoryUsage":
          case "workloadMemoryUsage":
            return `sum(node_memory_MemTotal_bytes${instance} - node_memory_MemAvailable_bytes${instance})`;
          case "cpuUsage":
            return `sum(rate(node_cpu_seconds_total{mode=~"user|system"${instanceAdditive}}[${rateAccuracy}]))`;
          case "fsSize":
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"${instanceAdditive}})`;
          case "fsUsage":
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"${instanceAdditive}} - node_filesystem_avail_bytes{mountpoint=~"${opts.mountpoints}"${instanceAdditive}})`;
          case "podUsage":
            return `count(kube_pod_info${nodeFilter(opts, "node")})`;
        }
        break;
      }
      case "nodes":
        switch (queryName) {
          case "memoryUsage":
          case "workloadMemoryUsage":
            return `sum(node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes) by (instance)`;
          case "cpuUsage":
            return `sum(rate(node_cpu_seconds_total{mode=~"user|system"}[${rateAccuracy}])) by (instance)`;
          case "fsSize":
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"}) by (instance)`;
          case "fsUsage":
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"} - node_filesystem_avail_bytes{mountpoint=~"${opts.mountpoints}"}) by (instance)`;
          case "podUsage":
            return `count(kube_pod_info) by (node)`;
        }
        break;
    }

    return getHelmQuery(opts, queryName);
  };
};

const thanosPrometheusProviderInjectable = getInjectable({
  id: "thanos-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: "thanos",
      name: "Thanos",
      isConfigurable: true,
      getQuery: getThanosLikeQueryFor({ rateAccuracy: "5m" }),
      getService: (client) =>
        findFirstNamespacedService(
          client,
          "app.kubernetes.io/name=thanos-query",
          "app.kubernetes.io/name=thanos,app.kubernetes.io/component=query",
          "app.kubernetes.io/component=query-layer",
          "app=thanos-query",
        ),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default thanosPrometheusProviderInjectable;
