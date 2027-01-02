/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import helmPrometheusProviderInjectable from "@freelensapp/prometheus/src/helm-provider.injectable";
import lensPrometheusProviderInjectable from "@freelensapp/prometheus/src/lens-provider.injectable";
import operatorPrometheusProviderInjectable from "@freelensapp/prometheus/src/operator-provider.injectable";
import stacklightPrometheusProviderInjectable from "@freelensapp/prometheus/src/stacklight-provider.injectable";
import { createContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it } from "vitest";

import type { PrometheusProvider } from "@freelensapp/prometheus";

const clusterMetricNames = [
  "memoryUsage",
  "workloadMemoryUsage",
  "memoryRequests",
  "memoryLimits",
  "memoryCapacity",
  "memoryAllocatableCapacity",
  "cpuUsage",
  "cpuRequests",
  "cpuLimits",
  "cpuCapacity",
  "cpuAllocatableCapacity",
  "podUsage",
  "podCapacity",
  "podAllocatableCapacity",
  "fsSize",
  "fsUsage",
];

const nodeExporterMetricNames = ["memoryUsage", "cpuUsage", "fsSize", "fsUsage"];

const nodeLabelsByProviderKind: Record<string, string[]> = {
  lens: ["kubernetes_node", "node", "instance"],
  helm: ["node", "instance"],
  operator: ["node", "instance"],
  stacklight: ["node", "instance"],
};

// The four providers have a query for every name of the cluster category.
const queryOf = (provider: PrometheusProvider, opts: Record<string, string>, metricName: string): string => {
  const query = provider.getQuery(opts, metricName);

  if (query === undefined) {
    throw new Error(`${provider.kind} has no query for ${metricName}`);
  }

  return query;
};

describe("cluster metrics node filter in the prometheus providers", () => {
  let providers: PrometheusProvider[];

  beforeEach(() => {
    const di = createContainer("prometheus-providers-test");

    di.register(
      lensPrometheusProviderInjectable,
      helmPrometheusProviderInjectable,
      operatorPrometheusProviderInjectable,
      stacklightPrometheusProviderInjectable,
    );

    providers = [
      lensPrometheusProviderInjectable,
      helmPrometheusProviderInjectable,
      operatorPrometheusProviderInjectable,
      stacklightPrometheusProviderInjectable,
    ].map((injectable) => di.inject(injectable));
  });

  it("covers the four providers", () => {
    expect(providers.map((provider) => provider.kind)).toEqual(["lens", "helm", "operator", "stacklight"]);
  });

  describe("given a list of node names", () => {
    const opts = { category: "cluster", nodes: "worker-1|worker-2", mountpoints: "/" };

    it.each(clusterMetricNames)("filters %s by the node names", (metricName) => {
      for (const provider of providers) {
        const query = queryOf(provider, opts, metricName);

        expect(query, `${provider.kind}: ${query}`).toContain(`=~"worker-1|worker-2"`);
        expect(query, `${provider.kind}: ${query}`).not.toContain(`=~""`);
      }
    });

    it.each(clusterMetricNames)("filters %s by a node label of the provider", (metricName) => {
      for (const provider of providers) {
        const query = queryOf(provider, opts, metricName);
        const labels = nodeLabelsByProviderKind[provider.kind];

        expect(
          labels.some((label) => query.includes(`${label}=~"worker-1|worker-2"`)),
          `${provider.kind}: ${query}`,
        ).toBe(true);
      }
    });

    it.each(nodeExporterMetricNames)(
      "joins the node-exporter series of %s with kube_pod_info in the operator provider",
      (metricName) => {
        const operator = providers.find((provider) => provider.kind === "operator")!;
        const query = queryOf(operator, opts, metricName);

        expect(query).toContain(
          `* on (pod,namespace) group_left(node) topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info{node=~"worker-1|worker-2"}))`,
        );
      },
    );

    it("keeps the mountpoint filter on the filesystem metrics", () => {
      for (const provider of providers) {
        expect(provider.getQuery(opts, "fsSize")).toContain(`mountpoint=~"/"`);
        expect(provider.getQuery(opts, "fsUsage")).toContain(`mountpoint=~"/"`);
      }
    });
  });

  describe("given no node names", () => {
    const opts = { category: "cluster", mountpoints: "/" };

    it.each(clusterMetricNames)("does not filter %s by node at all", (metricName) => {
      for (const provider of providers) {
        const query = queryOf(provider, opts, metricName);

        expect(query, `${provider.kind}: ${query}`).not.toMatch(/(node|kubernetes_node|instance)=~/);
        expect(query, `${provider.kind}: ${query}`).not.toContain("undefined");

        if (provider.kind !== "operator") {
          expect(query, `${provider.kind}: ${query}`).not.toContain("kube_pod_info");
        }
      }
    });

    // Node-exporter targets outside the cluster (e.g. a NAS scraped by the same Prometheus) carry no pod and
    // namespace of the cluster, so the join leaves them out while keeping the nodes replaced over the time range.
    it.each(nodeExporterMetricNames)(
      "joins the node-exporter series of %s with every kube_pod_info series in the operator provider",
      (metricName) => {
        const operator = providers.find((provider) => provider.kind === "operator")!;
        const query = queryOf(operator, opts, metricName);

        expect(query).toContain(
          `* on (pod,namespace) group_left(node) topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info))`,
        );
      },
    );

    it.each(clusterMetricNames.filter((metricName) => !nodeExporterMetricNames.includes(metricName)))(
      "does not join %s with kube_pod_info in the operator provider",
      (metricName) => {
        const operator = providers.find((provider) => provider.kind === "operator")!;

        expect(queryOf(operator, opts, metricName)).not.toContain("kube_pod_info");
      },
    );

    it.each(clusterMetricNames)("produces a query with balanced braces for %s", (metricName) => {
      for (const provider of providers) {
        const query = queryOf(provider, opts, metricName);
        const opening = query.split("{").length - 1;
        const closing = query.split("}").length - 1;

        expect(opening, `${provider.kind}: ${query}`).toBe(closing);
        expect(query, `${provider.kind}: ${query}`).not.toContain("{,");
        expect(query, `${provider.kind}: ${query}`).not.toContain("{}");
      }
    });
  });

  // The kernel leaves the files of a tmpfs out of `MemAvailable`, as it cannot give their memory back, while it counts
  // them in `Cached`.
  it.each(["cluster", "nodes"])("takes the memory usage of the category %s from MemAvailable", (category) => {
    for (const provider of providers) {
      const query = queryOf(provider, { category, mountpoints: "/" }, "memoryUsage");

      expect(query, `${provider.kind}: ${query}`).toContain("node_memory_MemAvailable_bytes");
      expect(query, `${provider.kind}: ${query}`).not.toContain("node_memory_Cached_bytes");
    }
  });

  it.each(["cluster", "nodes"])("tells the capacity of the category %s from what is allocatable", (category) => {
    for (const provider of providers) {
      for (const resource of ["cpu", "memory"]) {
        const capacity = queryOf(provider, { category, mountpoints: "/" }, `${resource}Capacity`);
        const allocatable = queryOf(provider, { category, mountpoints: "/" }, `${resource}AllocatableCapacity`);

        expect(capacity, `${provider.kind}: ${capacity}`).toContain("kube_node_status_capacity{");
        expect(allocatable, `${provider.kind}: ${allocatable}`).toContain("kube_node_status_allocatable{");
      }
    }
  });

  // A finished pod keeps its request and limit series in kube-state-metrics, while `kubectl describe node` leaves it
  // out of the allocated resources.
  describe.each([
    ["given a list of node names", { category: "cluster", nodes: "worker-1|worker-2", mountpoints: "/" }],
    ["given no node names", { category: "cluster", mountpoints: "/" }],
  ])("%s", (_name, opts) => {
    it.each(["memoryRequests", "memoryLimits", "cpuRequests", "cpuLimits"])(
      "counts %s of the pending and running pods only",
      (metricName) => {
        for (const provider of providers) {
          const query = queryOf(provider, opts, metricName);

          expect(query, `${provider.kind}: ${query}`).toContain(
            ' and on (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1)',
          );
        }
      },
    );

    // `and` keeps the request and limit series whose pod is pending or running, as the multiplication by the
    // phase did, without aggregating the phase series of every pod first.
    it.each(["memoryRequests", "memoryLimits", "cpuRequests", "cpuLimits"])(
      "filters %s by the phase without a join",
      (metricName) => {
        for (const provider of providers) {
          const query = queryOf(provider, opts, metricName);

          expect(query, `${provider.kind}: ${query}`).not.toContain("group_left");
          expect(query, `${provider.kind}: ${query}`).not.toContain("max by");
        }
      },
    );
  });

  // The join with kube_pod_info is the costly part of the node-exporter queries, so it runs once per expression,
  // and the CPU series are summed per node-exporter before it.
  describe.each([
    [
      "given a list of node names",
      { category: "cluster", nodes: "worker-1|worker-2", mountpoints: "/" },
      `{node=~"worker-1|worker-2"}`,
    ],
    ["given no node names", { category: "cluster", mountpoints: "/" }, ""],
  ])("the node-exporter queries of the operator provider %s", (_name, opts, selector) => {
    const join = ` * on (pod,namespace) group_left(node) topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info${selector}))`;

    const operatorQueryOf = (metricName: string) =>
      queryOf(providers.find((provider) => provider.kind === "operator")!, opts, metricName);

    it.each(nodeExporterMetricNames)("joins %s with kube_pod_info once", (metricName) => {
      expect(operatorQueryOf(metricName).split("kube_pod_info").length - 1).toBe(1);
    });

    it("joins the whole expression of memoryUsage", () => {
      expect(operatorQueryOf("memoryUsage")).toBe(
        `sum((node_memory_MemTotal_bytes - node_memory_MemAvailable_bytes)${join})`,
      );
    });

    it("sums cpuUsage per node-exporter before the join", () => {
      expect(operatorQueryOf("cpuUsage")).toBe(
        `sum(sum by (pod, namespace) (rate(node_cpu_seconds_total{mode=~"user|system"}[1m]))${join})`,
      );
    });

    it("joins fsSize", () => {
      expect(operatorQueryOf("fsSize")).toBe(`sum(node_filesystem_size_bytes{mountpoint=~"/"}${join})`);
    });

    it("joins the whole expression of fsUsage", () => {
      expect(operatorQueryOf("fsUsage")).toBe(
        `sum((node_filesystem_size_bytes{mountpoint=~"/"} - node_filesystem_avail_bytes{mountpoint=~"/"})${join})`,
      );
    });
  });

  describe("given the nodes category", () => {
    const opts = { category: "nodes", mountpoints: "/" };

    it.each(nodeExporterMetricNames)(
      "joins %s with a single kube_pod_info series per pod in the operator provider",
      (metricName) => {
        const operator = providers.find((provider) => provider.kind === "operator")!;
        const query = operator.getQuery(opts, metricName);

        // A pod that keeps its name but moves to another node is reported with two series
        // that differ in node and uid; they must not reach the "one" side of group_left.
        expect(query).toContain(
          `group_left(node) topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info))`,
        );
        expect(query).not.toContain("max without(pod_ip,host_ip)");
      },
    );

    it("sums cpuUsage per node-exporter before the join in the operator provider", () => {
      const operator = providers.find((provider) => provider.kind === "operator")!;

      expect(operator.getQuery(opts, "cpuUsage")).toBe(
        `sum(sum by (pod, namespace) (rate(node_cpu_seconds_total{mode=~"user|system"}[1m])) * on (pod, namespace) group_left(node) topk by (namespace, pod) (1, max by (namespace, pod, node) (kube_pod_info))) by (node)`,
      );
    });

    // VictoriaMetrics can scrape both /metrics/cadvisor and /metrics/resource of the kubelet. The endpoints expose
    // the same container series, but only the cadvisor series carry image, so the filter keeps every container once.
    it("uses only cadvisor container series for workloadMemoryUsage", () => {
      for (const provider of providers) {
        const query = provider.getQuery(opts, "workloadMemoryUsage");

        expect(query, `${provider.kind}: ${query}`).toContain(
          'container_memory_working_set_bytes{container!="POD",container!="",image!=""',
        );
      }
    });
  });
});
