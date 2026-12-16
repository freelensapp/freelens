/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import {
  bytesSent,
  createPrometheusProvider,
  findFirstNamespacedService,
  nodeFilterAdditive,
  prometheusProviderInjectionToken,
} from "./provider";

import type { PrometheusProvider } from "./provider";

/**
 * One `kube_pod_info` series per pod, carrying only the labels the join needs.
 * kube-state-metrics can report a pod twice within the queried range: when its
 * IP flaps (#2086), and when a pod that keeps its name (a StatefulSet pod) is
 * recreated on another node, which also changes `uid` and `node`. A duplicate
 * on the "one" side of `group_left` makes Prometheus reject the whole query,
 * so `max by` drops every other label and `topk` keeps a single node while the
 * old and the new pod overlap. The value stays 1, so the join factor does not
 * change.
 */
const podNodeInfo = (selector = ""): string =>
  `topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info${selector}))`;

/**
 * In the Prometheus Operator setup the node-exporter series carry `pod` and
 * `namespace` labels but no node name, so filtering them by node requires a
 * join with `kube_pod_info`. The join is only added when `opts.nodes` is
 * present: without it the query aggregates every node over the time range,
 * including the nodes replaced in the meantime (see #2409).
 */
const nodeExporterJoin = (opts: Record<string, string>): string =>
  opts.nodes ? ` * on (pod,namespace) group_left(node) ${podNodeInfo(`{node=~"${opts.nodes}"}`)}` : "";

export const getOperatorLikeQueryFor =
  ({ rateAccuracy }: { rateAccuracy: string }): PrometheusProvider["getQuery"] =>
  (opts, queryName) => {
    switch (opts.category) {
      case "cluster":
        switch (queryName) {
          case "memoryUsage":
            return `sum((node_memory_MemTotal_bytes - (node_memory_MemFree_bytes + node_memory_Buffers_bytes + node_memory_Cached_bytes))${nodeExporterJoin(opts)})`;
          case "workloadMemoryUsage":
            return `sum(container_memory_working_set_bytes{container!="",image!=""${nodeFilterAdditive(opts, "instance")}}) by (component)`;
          // The phase series only select the pods, so `and` is enough and needs no aggregation.
          case "memoryRequests":
            return `sum(kube_pod_container_resource_requests{resource="memory"${nodeFilterAdditive(opts, "node")}} and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`;
          case "memoryLimits":
            return `sum(kube_pod_container_resource_limits{resource="memory"${nodeFilterAdditive(opts, "node")}} and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`;
          case "memoryCapacity":
            return `sum(kube_node_status_capacity{resource="memory"${nodeFilterAdditive(opts, "node")}})`;
          case "memoryAllocatableCapacity":
            return `sum(kube_node_status_allocatable{resource="memory"${nodeFilterAdditive(opts, "node")}})`;
          case "cpuUsage":
            // Sum per node-exporter pod before the join, so it matches one series per pod
            // instead of one per CPU and mode.
            return opts.nodes
              ? `sum(sum by (pod, namespace) (rate(node_cpu_seconds_total{mode=~"user|system"}[${rateAccuracy}]))${nodeExporterJoin(opts)})`
              : `sum(rate(node_cpu_seconds_total{mode=~"user|system"}[${rateAccuracy}]))`;
          case "cpuRequests":
            return `sum(kube_pod_container_resource_requests{resource="cpu"${nodeFilterAdditive(opts, "node")}} and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`;
          case "cpuLimits":
            return `sum(kube_pod_container_resource_limits{resource="cpu"${nodeFilterAdditive(opts, "node")}} and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1))`;
          case "cpuCapacity":
            return `sum(kube_node_status_capacity{resource="cpu"${nodeFilterAdditive(opts, "node")}})`;
          case "cpuAllocatableCapacity":
            return `sum(kube_node_status_allocatable{resource="cpu"${nodeFilterAdditive(opts, "node")}})`;
          case "podUsage":
            return `sum({__name__=~"kubelet_running_pod_count|kubelet_running_pods"${nodeFilterAdditive(opts, "node")}})`;
          case "podCapacity":
            return `sum(kube_node_status_capacity{resource="pods"${nodeFilterAdditive(opts, "node")}})`;
          case "podAllocatableCapacity":
            return `sum(kube_node_status_allocatable{resource="pods"${nodeFilterAdditive(opts, "node")}})`;
          case "fsSize": {
            const join = nodeExporterJoin(opts);
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"}${join})`;
          }
          case "fsUsage":
            return `sum((node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"} - node_filesystem_avail_bytes{mountpoint=~"${opts.mountpoints}"})${nodeExporterJoin(opts)})`;
        }
        break;
      case "nodes":
        switch (queryName) {
          case "memoryUsage":
            return `sum((node_memory_MemTotal_bytes - (node_memory_MemFree_bytes + node_memory_Buffers_bytes + node_memory_Cached_bytes)) * on (pod, namespace) group_left(node) ${podNodeInfo()}) by (node)`;
          case "workloadMemoryUsage":
            return `sum(container_memory_working_set_bytes{container!="POD", container!=""}) by (node)`;
          case "memoryCapacity":
            return `sum(kube_node_status_capacity{resource="memory"}) by (node)`;
          case "memoryAllocatableCapacity":
            return `sum(kube_node_status_allocatable{resource="memory"}) by (node)`;
          case "cpuUsage":
            return `sum(rate(node_cpu_seconds_total{mode=~"user|system"}[${rateAccuracy}]) * on (pod, namespace) group_left(node) ${podNodeInfo()}) by (node)`;
          case "cpuCapacity":
            return `sum(kube_node_status_allocatable{resource="cpu"}) by (node)`;
          case "cpuAllocatableCapacity":
            return `sum(kube_node_status_allocatable{resource="cpu"}) by (node)`;
          case "fsSize":
            return `sum(node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"} * on (pod,namespace) group_left(node) ${podNodeInfo()}) by (node)`;
          case "fsUsage":
            return `sum((node_filesystem_size_bytes{mountpoint=~"${opts.mountpoints}"} - node_filesystem_avail_bytes{mountpoint=~"${opts.mountpoints}"}) * on (pod, namespace) group_left(node) ${podNodeInfo()}) by (node)`;
        }
        break;
      case "pods":
        switch (queryName) {
          case "cpuUsage":
            return `sum(rate(container_cpu_usage_seconds_total{container!="",image!="", pod=~"${opts.pods}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (${opts.selector})`;
          case "cpuRequests":
            return `sum(kube_pod_container_resource_requests{pod=~"${opts.pods}", resource="cpu", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "cpuLimits":
            return `sum(kube_pod_container_resource_limits{pod=~"${opts.pods}", resource="cpu", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "memoryUsage":
            return `sum(container_memory_working_set_bytes{container!="",image!="", pod=~"${opts.pods}", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "memoryRequests":
            return `sum(kube_pod_container_resource_requests{pod=~"${opts.pods}", resource="memory", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "memoryLimits":
            return `sum(kube_pod_container_resource_limits{pod=~"${opts.pods}", resource="memory", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "fsUsage":
            return `sum(container_fs_usage_bytes{container!="",image!="", pod=~"${opts.pods}", namespace="${opts.namespace}"}) by (${opts.selector})`;
          case "fsWrites":
            return `sum(rate(container_fs_writes_bytes_total{container!="",image!="", pod=~"${opts.pods}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (${opts.selector})`;
          case "fsReads":
            return `sum(rate(container_fs_reads_bytes_total{container!="",image!="", pod=~"${opts.pods}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (${opts.selector})`;
          case "networkReceive":
            return `sum(rate(container_network_receive_bytes_total{pod=~"${opts.pods}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (${opts.selector})`;
          case "networkTransmit":
            return `sum(rate(container_network_transmit_bytes_total{pod=~"${opts.pods}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (${opts.selector})`;
        }
        break;
      case "pvc":
        switch (queryName) {
          case "diskUsage":
            return `sum(kubelet_volume_stats_used_bytes{persistentvolumeclaim="${opts.pvc}", namespace="${opts.namespace}"}) by (persistentvolumeclaim, namespace)`;
          case "diskCapacity":
            return `sum(kubelet_volume_stats_capacity_bytes{persistentvolumeclaim="${opts.pvc}", namespace="${opts.namespace}"}) by (persistentvolumeclaim, namespace)`;
        }
        break;
      case "ingress":
        switch (queryName) {
          case "bytesSentSuccess":
            return bytesSent({
              rateAccuracy,
              ingress: opts.ingress,
              namespace: opts.namespace,
              statuses: "^2\\\\d*",
            });
          case "bytesSentFailure":
            return bytesSent({
              rateAccuracy,
              ingress: opts.ingress,
              namespace: opts.namespace,
              statuses: "^5\\\\d*",
            });
          case "requestDurationSeconds":
            return `sum(rate(nginx_ingress_controller_request_duration_seconds_sum{ingress="${opts.ingress}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (ingress, namespace)`;
          case "responseDurationSeconds":
            return `sum(rate(nginx_ingress_controller_response_duration_seconds_sum{ingress="${opts.ingress}", namespace="${opts.namespace}"}[${rateAccuracy}])) by (ingress, namespace)`;
        }
        break;
    }

    throw new Error(`Unknown queryName="${queryName}" for category="${opts.category}"`);
  };

const operatorPrometheusProviderInjectable = getInjectable({
  id: "operator-prometheus-provider",
  instantiate: () =>
    createPrometheusProvider({
      kind: "operator",
      name: "Prometheus Operator",
      isConfigurable: true,
      getService: (client) => findFirstNamespacedService(client, "operated-prometheus=true"),
      getQuery: getOperatorLikeQueryFor({ rateAccuracy: "1m" }),
    }),
  injectionToken: prometheusProviderInjectionToken,
});

export default operatorPrometheusProviderInjectable;
