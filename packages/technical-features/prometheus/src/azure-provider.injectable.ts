/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { azureClusterNameQueryOpt, azurePrometheusProviderKind } from "./azure-managed-prometheus";
import { createPrometheusProvider, prometheusProviderInjectionToken } from "./provider";

import type { GetPrometheusQuery } from "./provider";

const rateAccuracy = "5m";

const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

const clusterMatchers = (opts: Record<string, string>): string[] => {
  const clusterName = opts[azureClusterNameQueryOpt]?.trim();

  return clusterName ? [`cluster=${quote(clusterName)}`] : [];
};

const selector = (matchers: string[]): string => (matchers.length > 0 ? `{${matchers.join(",")}}` : "");

const metric = (name: string, opts: Record<string, string>, matchers: string[] = []): string =>
  `${name}${selector([...matchers, ...clusterMatchers(opts)])}`;

const nodeMatchers = (opts: Record<string, string>, label: "instance" | "node"): string[] =>
  opts.nodes ? [`${label}=~"${opts.nodes}"`] : [];

const byInstanceAsNode = (expr: string): string =>
  `sum by (node) (label_replace(sum by (instance) (${expr}), "node", "$1", "instance", "(.*)"))`;

const sumBySelector = (expr: string, rawSelector: string | undefined): string => {
  const labels = (rawSelector ?? "")
    .split(",")
    .map((label) => label.trim())
    .filter(Boolean);

  return `sum by (${labels.join(", ")}) (${expr})`;
};

const podContainerMatchers = (opts: Record<string, string>, includeImageFilter: boolean): string[] => {
  const matchers: string[] = [];

  if (opts.container) {
    matchers.push(`container=${quote(opts.container)}`);
  } else if (includeImageFilter) {
    matchers.push('container!="POD"', 'container!=""');
  }

  if (includeImageFilter) {
    matchers.push('image!=""');
  }

  matchers.push(`pod=~"${opts.pods}"`, `namespace="${opts.namespace}"`);

  return matchers;
};

/**
 * Builds PromQL queries compatible with Azure Monitor Managed Service for Prometheus (`ama-metrics`).
 *
 * Key differences compared to stock Prometheus Operator:
 * - Node-exporter, cAdvisor and kubelet series carry the node name directly in `instance` (no `pod`/`namespace`
 *   join with `kube_pod_info` is required, and node-grouped views rename `instance` to `node`).
 * - Azure Managed Prometheus rejects regex matchers on `__name__`, so pod usage queries `kubelet_running_pods`
 *   directly instead of `{__name__=~"kubelet_running_pod_count|kubelet_running_pods"}`.
 * - Every metric emitted by `ama-metrics` carries the `cluster` label, allowing optional cluster isolation when
 *   multiple AKS clusters share one Azure Monitor workspace.
 */
export const getAzureQuery: GetPrometheusQuery = (opts, queryName) => {
  switch (opts.category) {
    case "cluster": {
      const nodeInstance = nodeMatchers(opts, "instance");
      const ksmNode = nodeMatchers(opts, "node");
      const activePodJoin = `* on (cluster, namespace, pod) group_left() max by (cluster, namespace, pod) (${metric("kube_pod_status_phase", opts, ['phase=~"Pending|Running"'])} == 1)`;

      switch (queryName) {
        case "memoryUsage":
          return `sum(${metric("node_memory_MemTotal_bytes", opts, nodeInstance)} - (${metric("node_memory_MemFree_bytes", opts, nodeInstance)} + ${metric("node_memory_Buffers_bytes", opts, nodeInstance)} + ${metric("node_memory_Cached_bytes", opts, nodeInstance)}))`;
        case "workloadMemoryUsage":
          return `sum(${metric("container_memory_working_set_bytes", opts, ['container!="POD"', 'container!=""', 'image!=""', ...nodeInstance])})`;
        case "memoryRequests":
          return `sum(${metric("kube_pod_container_resource_requests", opts, ['resource="memory"', ...ksmNode])} ${activePodJoin})`;
        case "memoryLimits":
          return `sum(${metric("kube_pod_container_resource_limits", opts, ['resource="memory"', ...ksmNode])} ${activePodJoin})`;
        case "memoryCapacity":
          return `sum(${metric("kube_node_status_capacity", opts, ['resource="memory"', ...ksmNode])})`;
        case "memoryAllocatableCapacity":
          return `sum(${metric("kube_node_status_allocatable", opts, ['resource="memory"', ...ksmNode])})`;
        case "cpuUsage":
          return `sum(rate(${metric("node_cpu_seconds_total", opts, ['mode=~"user|system"', ...nodeInstance])}[${rateAccuracy}]))`;
        case "cpuRequests":
          return `sum(${metric("kube_pod_container_resource_requests", opts, ['resource="cpu"', ...ksmNode])} ${activePodJoin})`;
        case "cpuLimits":
          return `sum(${metric("kube_pod_container_resource_limits", opts, ['resource="cpu"', ...ksmNode])} ${activePodJoin})`;
        case "cpuCapacity":
          return `sum(${metric("kube_node_status_capacity", opts, ['resource="cpu"', ...ksmNode])})`;
        case "cpuAllocatableCapacity":
          return `sum(${metric("kube_node_status_allocatable", opts, ['resource="cpu"', ...ksmNode])})`;
        case "podUsage":
          return `sum(${metric("kubelet_running_pods", opts, nodeInstance)})`;
        case "podCapacity":
          return `sum(${metric("kube_node_status_capacity", opts, ['resource="pods"', ...ksmNode])})`;
        case "podAllocatableCapacity":
          return `sum(${metric("kube_node_status_allocatable", opts, ['resource="pods"', ...ksmNode])})`;
        case "fsSize":
          return `sum(${metric("node_filesystem_size_bytes", opts, [`mountpoint=~"${opts.mountpoints}"`, ...nodeInstance])})`;
        case "fsUsage":
          return `sum(${metric("node_filesystem_size_bytes", opts, [`mountpoint=~"${opts.mountpoints}"`, ...nodeInstance])} - ${metric("node_filesystem_avail_bytes", opts, [`mountpoint=~"${opts.mountpoints}"`, ...nodeInstance])})`;
      }
      break;
    }

    case "nodes": {
      const mountpointMatcher = [`mountpoint=~"${opts.mountpoints}"`];

      switch (queryName) {
        case "memoryUsage":
          return byInstanceAsNode(
            `${metric("node_memory_MemTotal_bytes", opts)} - (${metric("node_memory_MemFree_bytes", opts)} + ${metric("node_memory_Buffers_bytes", opts)} + ${metric("node_memory_Cached_bytes", opts)})`,
          );
        case "workloadMemoryUsage":
          return byInstanceAsNode(
            metric("container_memory_working_set_bytes", opts, ['container!="POD"', 'container!=""', 'image!=""']),
          );
        case "memoryCapacity":
          return `sum by (node) (${metric("kube_node_status_capacity", opts, ['resource="memory"'])})`;
        case "memoryAllocatableCapacity":
          return `sum by (node) (${metric("kube_node_status_allocatable", opts, ['resource="memory"'])})`;
        case "cpuUsage":
          return byInstanceAsNode(
            `rate(${metric("node_cpu_seconds_total", opts, ['mode=~"user|system"'])}[${rateAccuracy}])`,
          );
        case "cpuCapacity":
          return `sum by (node) (${metric("kube_node_status_capacity", opts, ['resource="cpu"'])})`;
        case "cpuAllocatableCapacity":
          return `sum by (node) (${metric("kube_node_status_allocatable", opts, ['resource="cpu"'])})`;
        case "fsSize":
          return byInstanceAsNode(metric("node_filesystem_size_bytes", opts, mountpointMatcher));
        case "fsUsage":
          return byInstanceAsNode(
            `${metric("node_filesystem_size_bytes", opts, mountpointMatcher)} - ${metric("node_filesystem_avail_bytes", opts, mountpointMatcher)}`,
          );
      }
      break;
    }

    case "pods": {
      const containerSeries = podContainerMatchers(opts, true);
      const ksmMatchers = (resource: "cpu" | "memory") => [
        ...podContainerMatchers(opts, false),
        `resource="${resource}"`,
      ];
      const podNetworkMatchers = [`pod=~"${opts.pods}"`, `namespace="${opts.namespace}"`];

      switch (queryName) {
        case "cpuUsage":
          return sumBySelector(
            `rate(${metric("container_cpu_usage_seconds_total", opts, containerSeries)}[${rateAccuracy}])`,
            opts.selector,
          );
        case "cpuRequests":
          return sumBySelector(metric("kube_pod_container_resource_requests", opts, ksmMatchers("cpu")), opts.selector);
        case "cpuLimits":
          return sumBySelector(metric("kube_pod_container_resource_limits", opts, ksmMatchers("cpu")), opts.selector);
        case "memoryUsage":
          return sumBySelector(metric("container_memory_working_set_bytes", opts, containerSeries), opts.selector);
        case "memoryRequests":
          return sumBySelector(
            metric("kube_pod_container_resource_requests", opts, ksmMatchers("memory")),
            opts.selector,
          );
        case "memoryLimits":
          return sumBySelector(
            metric("kube_pod_container_resource_limits", opts, ksmMatchers("memory")),
            opts.selector,
          );
        case "fsUsage":
          return sumBySelector(metric("container_fs_usage_bytes", opts, containerSeries), opts.selector);
        case "fsWrites":
          return sumBySelector(
            `rate(${metric("container_fs_writes_bytes_total", opts, containerSeries)}[${rateAccuracy}])`,
            opts.selector,
          );
        case "fsReads":
          return sumBySelector(
            `rate(${metric("container_fs_reads_bytes_total", opts, containerSeries)}[${rateAccuracy}])`,
            opts.selector,
          );
        case "networkReceive":
          return sumBySelector(
            `rate(${metric("container_network_receive_bytes_total", opts, podNetworkMatchers)}[${rateAccuracy}])`,
            opts.selector,
          );
        case "networkTransmit":
          return sumBySelector(
            `rate(${metric("container_network_transmit_bytes_total", opts, podNetworkMatchers)}[${rateAccuracy}])`,
            opts.selector,
          );
      }
      break;
    }

    case "pvc": {
      // A ReadWriteMany claim (e.g. Azure Files) mounted on multiple nodes emits identical stats
      // from each kubelet, so use max rather than sum to avoid multiplying usage and capacity.
      const pvcMatchers = [`persistentvolumeclaim="${opts.pvc}"`, `namespace="${opts.namespace}"`];

      switch (queryName) {
        case "diskUsage":
          return `max by (persistentvolumeclaim, namespace) (${metric("kubelet_volume_stats_used_bytes", opts, pvcMatchers)})`;
        case "diskCapacity":
          return `max by (persistentvolumeclaim, namespace) (${metric("kubelet_volume_stats_capacity_bytes", opts, pvcMatchers)})`;
      }
      break;
    }

    case "ingress": {
      const ingressMatchers = [`ingress="${opts.ingress}"`, `namespace="${opts.namespace}"`];

      switch (queryName) {
        case "bytesSentSuccess":
          return `sum by (ingress, namespace) (rate(${metric("nginx_ingress_controller_bytes_sent_sum", opts, [...ingressMatchers, 'status=~"^2\\\\d*"'])}[${rateAccuracy}]))`;
        case "bytesSentFailure":
          return `sum by (ingress, namespace) (rate(${metric("nginx_ingress_controller_bytes_sent_sum", opts, [...ingressMatchers, 'status=~"^5\\\\d*"'])}[${rateAccuracy}]))`;
        case "requestDurationSeconds":
          return `sum by (ingress, namespace) (rate(${metric("nginx_ingress_controller_request_duration_seconds_sum", opts, ingressMatchers)}[${rateAccuracy}]))`;
        case "responseDurationSeconds":
          return `sum by (ingress, namespace) (rate(${metric("nginx_ingress_controller_response_duration_seconds_sum", opts, ingressMatchers)}[${rateAccuracy}]))`;
      }
      break;
    }
  }

  throw new Error(`Unknown queryName="${queryName}" for category="${opts.category}"`);
};

const azurePrometheusProviderInjectable = getInjectable({
  id: "azure-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: azurePrometheusProviderKind,
      name: "Azure Managed Prometheus",
      isConfigurable: true,
      isFallback: true,
      getQuery: getAzureQuery,
      getService: async () => {
        throw new Error(
          "Azure Managed Prometheus requires configuring the Azure Monitor workspace query endpoint or a service address",
        );
      },
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default azurePrometheusProviderInjectable;
