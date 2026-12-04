/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  azureClusterNameQueryOpt,
  azurePrometheusDefaultResource,
  azurePrometheusProviderKind,
  getAzurePrometheusResourceForUrl,
  validateAzurePrometheusDirectUrl,
} from "@freelensapp/prometheus";
import azurePrometheusProviderInjectable, {
  getAzureQuery,
} from "@freelensapp/prometheus/src/azure-provider.injectable";
import { createContainer } from "@ogre-tools/injectable";
import { describe, expect, it } from "vitest";

import type { CoreV1Api } from "@kubernetes/client-node";

const clusterOpts = { category: "cluster", mountpoints: "/" };
const nodesOpts = { category: "nodes", mountpoints: "/" };
const podsOpts = {
  category: "pods",
  pods: "web-.*",
  namespace: "shop",
  selector: "pod, namespace",
  mountpoints: "/",
};

describe("the Azure Managed Prometheus provider", () => {
  describe("metadata and service discovery", () => {
    it("registers as a configurable fallback provider with kind 'azure'", () => {
      const di = createContainer("azure-provider-test");

      di.register(azurePrometheusProviderInjectable);

      const provider = di.inject(azurePrometheusProviderInjectable);

      expect(provider.kind).toBe(azurePrometheusProviderKind);
      expect(provider.name).toBe("Azure Managed Prometheus");
      expect(provider.isConfigurable).toBe(true);
      expect(provider.isFallback).toBe(true);
    });

    it("rejects auto-detection when no workspace endpoint or service address is configured", async () => {
      const di = createContainer("azure-provider-detect-test");

      di.register(azurePrometheusProviderInjectable);

      const provider = di.inject(azurePrometheusProviderInjectable);

      await expect(provider.getPrometheusService({} as CoreV1Api)).rejects.toThrow(
        'Failed to find Prometheus provider for "Azure Managed Prometheus"',
      );
    });
  });

  describe("resource audience resolution", () => {
    it.each([
      [
        "https://amw-demo-abc123.westeurope.prometheus.monitor.azure.com",
        undefined,
        "https://prometheus.monitor.azure.com",
      ],
      [
        "https://amw-gov-abc123.usgovvirginia.prometheus.monitor.azure.us",
        undefined,
        "https://prometheus.monitor.azure.us",
      ],
      [
        "https://amw-cn-abc123.chinanorth3.prometheus.monitor.azure.cn",
        undefined,
        "https://prometheus.monitor.azure.cn",
      ],
      ["https://prom-proxy.internal.example.com", "AzureUSGovernmentCloud", "https://prometheus.monitor.azure.us"],
      ["https://prom-proxy.internal.example.com", "AzureChinaCloud", "https://prometheus.monitor.azure.cn"],
      ["https://prom-proxy.internal.example.com", undefined, azurePrometheusDefaultResource],
      ["https://prom-proxy.internal.example.com", "constructor", azurePrometheusDefaultResource],
      ["not-a-valid-url", undefined, azurePrometheusDefaultResource],
    ])("resolves %s (env=%s) to %s", (directUrl, azureEnvironment, expectedResource) => {
      expect(getAzurePrometheusResourceForUrl(directUrl, azureEnvironment)).toBe(expectedResource);
    });

    it("validates official HTTPS Azure Monitor endpoints and rejects untrusted/HTTP/userinfo URLs", () => {
      expect(
        validateAzurePrometheusDirectUrl("  https://amw-demo.westeurope.prometheus.monitor.azure.com  ").hostname,
      ).toBe("amw-demo.westeurope.prometheus.monitor.azure.com");
      expect(() => validateAzurePrometheusDirectUrl("http://amw-demo.westeurope.prometheus.monitor.azure.com")).toThrow(
        /HTTPS/,
      );
      expect(() => validateAzurePrometheusDirectUrl("https://evil.example.com")).toThrow(
        /\.prometheus\.monitor\.azure\.com/,
      );
      expect(() =>
        validateAzurePrometheusDirectUrl("https://amw.westeurope.prometheus.monitor.azure.com@evil.example.com"),
      ).toThrow(/credentials/);
      expect(() =>
        validateAzurePrometheusDirectUrl("https://amw-demo.westeurope.prometheus.monitor.azure.com?foo=bar"),
      ).toThrow(/query parameters/);
    });
  });

  describe("queries", () => {
    const activePodJoin =
      '* on (cluster, namespace, pod) group_left() max by (cluster, namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1)';

    it.each([
      [
        "memoryUsage",
        "sum(node_memory_MemTotal_bytes - (node_memory_MemFree_bytes + node_memory_Buffers_bytes + node_memory_Cached_bytes))",
      ],
      ["workloadMemoryUsage", 'sum(container_memory_working_set_bytes{container!="POD",container!="",image!=""})'],
      ["memoryRequests", `sum(kube_pod_container_resource_requests{resource="memory"} ${activePodJoin})`],
      ["memoryLimits", `sum(kube_pod_container_resource_limits{resource="memory"} ${activePodJoin})`],
      ["memoryCapacity", 'sum(kube_node_status_capacity{resource="memory"})'],
      ["memoryAllocatableCapacity", 'sum(kube_node_status_allocatable{resource="memory"})'],
      ["cpuUsage", 'sum(rate(node_cpu_seconds_total{mode=~"user|system"}[5m]))'],
      ["cpuRequests", `sum(kube_pod_container_resource_requests{resource="cpu"} ${activePodJoin})`],
      ["cpuLimits", `sum(kube_pod_container_resource_limits{resource="cpu"} ${activePodJoin})`],
      ["cpuCapacity", 'sum(kube_node_status_capacity{resource="cpu"})'],
      ["cpuAllocatableCapacity", 'sum(kube_node_status_allocatable{resource="cpu"})'],
      ["podUsage", "sum(kubelet_running_pods)"],
      ["podCapacity", 'sum(kube_node_status_capacity{resource="pods"})'],
      ["podAllocatableCapacity", 'sum(kube_node_status_allocatable{resource="pods"})'],
      ["fsSize", 'sum(node_filesystem_size_bytes{mountpoint=~"/"})'],
      ["fsUsage", 'sum(node_filesystem_size_bytes{mountpoint=~"/"} - node_filesystem_avail_bytes{mountpoint=~"/"})'],
    ])("builds the cluster query %s", (queryName, expected) => {
      expect(getAzureQuery(clusterOpts, queryName)).toBe(expected);
    });

    it("filters cluster queries by instance for node/cadvisor/kubelet metrics and node for ksm metrics", () => {
      const opts = { ...clusterOpts, nodes: "aks-node-1|aks-node-2" };

      expect(getAzureQuery(opts, "cpuUsage")).toBe(
        'sum(rate(node_cpu_seconds_total{mode=~"user|system",instance=~"aks-node-1|aks-node-2"}[5m]))',
      );
      expect(getAzureQuery(opts, "podUsage")).toBe('sum(kubelet_running_pods{instance=~"aks-node-1|aks-node-2"})');
      expect(getAzureQuery(opts, "workloadMemoryUsage")).toBe(
        'sum(container_memory_working_set_bytes{container!="POD",container!="",image!="",instance=~"aks-node-1|aks-node-2"})',
      );
      expect(getAzureQuery(opts, "cpuCapacity")).toBe(
        'sum(kube_node_status_capacity{resource="cpu",node=~"aks-node-1|aks-node-2"})',
      );
      expect(getAzureQuery(opts, "memoryRequests")).toContain(
        'kube_pod_container_resource_requests{resource="memory",node=~"aks-node-1|aks-node-2"}',
      );
    });

    it("renames instance to node for node-level queries from node-exporter and cAdvisor", () => {
      const byNode = (expr: string) =>
        `sum by (node) (label_replace(sum by (instance) (${expr}), "node", "$1", "instance", "(.*)"))`;

      expect(getAzureQuery(nodesOpts, "memoryUsage")).toBe(
        byNode(
          "node_memory_MemTotal_bytes - (node_memory_MemFree_bytes + node_memory_Buffers_bytes + node_memory_Cached_bytes)",
        ),
      );
      expect(getAzureQuery(nodesOpts, "workloadMemoryUsage")).toBe(
        byNode('container_memory_working_set_bytes{container!="POD",container!="",image!=""}'),
      );
      expect(getAzureQuery(nodesOpts, "cpuUsage")).toBe(
        byNode('rate(node_cpu_seconds_total{mode=~"user|system"}[5m])'),
      );
      expect(getAzureQuery(nodesOpts, "fsSize")).toBe(byNode('node_filesystem_size_bytes{mountpoint=~"/"}'));
      expect(getAzureQuery(nodesOpts, "fsUsage")).toBe(
        byNode('node_filesystem_size_bytes{mountpoint=~"/"} - node_filesystem_avail_bytes{mountpoint=~"/"}'),
      );
      expect(getAzureQuery(nodesOpts, "cpuCapacity")).toBe('sum by (node) (kube_node_status_capacity{resource="cpu"})');
      expect(getAzureQuery(nodesOpts, "cpuAllocatableCapacity")).toBe(
        'sum by (node) (kube_node_status_allocatable{resource="cpu"})',
      );
      expect(getAzureQuery(nodesOpts, "memoryCapacity")).toBe(
        'sum by (node) (kube_node_status_capacity{resource="memory"})',
      );
      expect(getAzureQuery(nodesOpts, "memoryAllocatableCapacity")).toBe(
        'sum by (node) (kube_node_status_allocatable{resource="memory"})',
      );
    });

    it.each([
      [
        "cpuUsage",
        'sum by (pod, namespace) (rate(container_cpu_usage_seconds_total{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"}[5m]))',
      ],
      [
        "cpuRequests",
        'sum by (pod, namespace) (kube_pod_container_resource_requests{pod=~"web-.*",namespace="shop",resource="cpu"})',
      ],
      [
        "cpuLimits",
        'sum by (pod, namespace) (kube_pod_container_resource_limits{pod=~"web-.*",namespace="shop",resource="cpu"})',
      ],
      [
        "memoryUsage",
        'sum by (pod, namespace) (container_memory_working_set_bytes{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"})',
      ],
      [
        "memoryRequests",
        'sum by (pod, namespace) (kube_pod_container_resource_requests{pod=~"web-.*",namespace="shop",resource="memory"})',
      ],
      [
        "memoryLimits",
        'sum by (pod, namespace) (kube_pod_container_resource_limits{pod=~"web-.*",namespace="shop",resource="memory"})',
      ],
      [
        "fsUsage",
        'sum by (pod, namespace) (container_fs_usage_bytes{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"})',
      ],
      [
        "fsWrites",
        'sum by (pod, namespace) (rate(container_fs_writes_bytes_total{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"}[5m]))',
      ],
      [
        "fsReads",
        'sum by (pod, namespace) (rate(container_fs_reads_bytes_total{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"}[5m]))',
      ],
      [
        "networkReceive",
        'sum by (pod, namespace) (rate(container_network_receive_bytes_total{pod=~"web-.*",namespace="shop"}[5m]))',
      ],
      [
        "networkTransmit",
        'sum by (pod, namespace) (rate(container_network_transmit_bytes_total{pod=~"web-.*",namespace="shop"}[5m]))',
      ],
    ])("builds the pods query %s", (queryName, expected) => {
      expect(getAzureQuery(podsOpts, queryName)).toBe(expected);
    });

    it("filters container-scoped pod metrics by container, but not pod-level network metrics", () => {
      const opts = { ...podsOpts, container: "api", selector: "pod, container, namespace" };

      expect(getAzureQuery(opts, "cpuUsage")).toBe(
        'sum by (pod, container, namespace) (rate(container_cpu_usage_seconds_total{container="api",image!="",pod=~"web-.*",namespace="shop"}[5m]))',
      );
      expect(getAzureQuery(opts, "memoryLimits")).toBe(
        'sum by (pod, container, namespace) (kube_pod_container_resource_limits{container="api",pod=~"web-.*",namespace="shop",resource="memory"})',
      );
      expect(getAzureQuery(opts, "networkReceive")).toBe(
        'sum by (pod, container, namespace) (rate(container_network_receive_bytes_total{pod=~"web-.*",namespace="shop"}[5m]))',
      );
    });

    it("supports an empty pod selector", () => {
      expect(getAzureQuery({ ...podsOpts, selector: "" }, "memoryUsage")).toBe(
        'sum by () (container_memory_working_set_bytes{container!="POD",container!="",image!="",pod=~"web-.*",namespace="shop"})',
      );
    });

    describe("pvc and ingress queries", () => {
      it("uses max for pvc (RWX safety) and builds all 4 ingress queries", () => {
        expect(getAzureQuery({ category: "pvc", pvc: "data-0", namespace: "db" }, "diskUsage")).toBe(
          'max by (persistentvolumeclaim, namespace) (kubelet_volume_stats_used_bytes{persistentvolumeclaim="data-0",namespace="db"})',
        );
        expect(getAzureQuery({ category: "pvc", pvc: "data-0", namespace: "db" }, "diskCapacity")).toBe(
          'max by (persistentvolumeclaim, namespace) (kubelet_volume_stats_capacity_bytes{persistentvolumeclaim="data-0",namespace="db"})',
        );
        expect(getAzureQuery({ category: "ingress", ingress: "web", namespace: "shop" }, "bytesSentSuccess")).toBe(
          'sum by (ingress, namespace) (rate(nginx_ingress_controller_bytes_sent_sum{ingress="web",namespace="shop",status=~"^2\\\\d*"}[5m]))',
        );
        expect(getAzureQuery({ category: "ingress", ingress: "web", namespace: "shop" }, "bytesSentFailure")).toBe(
          'sum by (ingress, namespace) (rate(nginx_ingress_controller_bytes_sent_sum{ingress="web",namespace="shop",status=~"^5\\\\d*"}[5m]))',
        );
        expect(
          getAzureQuery({ category: "ingress", ingress: "web", namespace: "shop" }, "requestDurationSeconds"),
        ).toBe(
          'sum by (ingress, namespace) (rate(nginx_ingress_controller_request_duration_seconds_sum{ingress="web",namespace="shop"}[5m]))',
        );
        expect(
          getAzureQuery({ category: "ingress", ingress: "web", namespace: "shop" }, "responseDurationSeconds"),
        ).toBe(
          'sum by (ingress, namespace) (rate(nginx_ingress_controller_response_duration_seconds_sum{ingress="web",namespace="shop"}[5m]))',
        );
      });
    });

    it("applies the cluster label filter across selectors including both sides of joins", () => {
      const withCluster = { [azureClusterNameQueryOpt]: 'aks-"prod"\\1' };
      const reqQuery = getAzureQuery({ ...clusterOpts, ...withCluster }, "memoryRequests");

      expect(reqQuery).toContain(
        'kube_pod_container_resource_requests{resource="memory",cluster="aks-\\"prod\\"\\\\1"}',
      );
      expect(reqQuery).toContain('kube_pod_status_phase{phase=~"Pending|Running",cluster="aks-\\"prod\\"\\\\1"}');

      expect(getAzureQuery({ ...clusterOpts, ...withCluster }, "podUsage")).toBe(
        'sum(kubelet_running_pods{cluster="aks-\\"prod\\"\\\\1"})',
      );
      expect(getAzureQuery({ ...nodesOpts, ...withCluster }, "cpuCapacity")).toBe(
        'sum by (node) (kube_node_status_capacity{resource="cpu",cluster="aks-\\"prod\\"\\\\1"})',
      );
      expect(getAzureQuery({ ...podsOpts, ...withCluster }, "networkTransmit")).toBe(
        'sum by (pod, namespace) (rate(container_network_transmit_bytes_total{pod=~"web-.*",namespace="shop",cluster="aks-\\"prod\\"\\\\1"}[5m]))',
      );
      expect(getAzureQuery({ category: "pvc", pvc: "data-0", namespace: "db", ...withCluster }, "diskUsage")).toBe(
        'max by (persistentvolumeclaim, namespace) (kubelet_volume_stats_used_bytes{persistentvolumeclaim="data-0",namespace="db",cluster="aks-\\"prod\\"\\\\1"})',
      );
      expect(getAzureQuery({ ...clusterOpts, [azureClusterNameQueryOpt]: "   " }, "podUsage")).toBe(
        "sum(kubelet_running_pods)",
      );
    });

    it("throws on an unknown query name", () => {
      expect(() => getAzureQuery(clusterOpts, "unknownMetric")).toThrow(
        'Unknown queryName="unknownMetric" for category="cluster"',
      );
    });
  });
});
