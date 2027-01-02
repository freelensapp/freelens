/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createPrometheusServiceLookup } from "@freelensapp/prometheus";
import { getHelmLikeQueryFor } from "@freelensapp/prometheus/src/helm-provider.injectable";
import { getOperatorLikeQueryFor } from "@freelensapp/prometheus/src/operator-provider.injectable";
import victoriaMetricsHelmProviderInjectable from "@freelensapp/prometheus/src/victoria-metrics-helm-provider.injectable";
import victoriaMetricsOperatorProviderInjectable from "@freelensapp/prometheus/src/victoria-metrics-operator-provider.injectable";
import { createContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it } from "vitest";

import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { CoreV1Api, V1Service } from "@kubernetes/client-node";

// The labels and the ports are the ones of the charts and of the operator, as they install them.
const service = (name: string, labels: Record<string, string>, ports: [string, number][]): V1Service => ({
  metadata: { namespace: "monitoring", name, labels },
  spec: { clusterIP: "None", ports: ports.map(([name, port]) => ({ name, port })) },
});

const operated = (name: string) => ({ "app.kubernetes.io/name": name, "managed-by": "vm-operator" });
const vmsingle = service("vmsingle-stack", operated("vmsingle"), [
  ["graphite-tcp", 2003],
  ["http", 8428],
]);
const vmselect = service("vmselect-stack", operated("vmselect"), [["http", 8481]]);
const vmagent = service("vmagent-stack", operated("vmagent"), [["http", 8429]]);

const singleChart = service(
  "vm-victoria-metrics-single-server",
  { "app.kubernetes.io/name": "victoria-metrics-single", "app.kubernetes.io/component": "server" },
  [["http", 8428]],
);
const clusterChart = (component: string, port: number, componentLabel = "app.kubernetes.io/component") =>
  service(
    `vm-victoria-metrics-cluster-${component}`,
    { "app.kubernetes.io/name": "victoria-metrics-cluster", [componentLabel]: component },
    [["http", port]],
  );

const inNamespace = (namespace: string, { metadata, spec }: V1Service): V1Service => ({
  metadata: { ...metadata, namespace },
  spec,
});

// The API server gives the services of a namespace in the order of their names.
const lookupOf = (
  services: V1Service[],
  { namespaces = ["monitoring"], failing }: { namespaces?: string[]; failing?: string } = {},
) => {
  const client = {
    listNamespacedService: async ({ namespace }: { namespace: string }) => {
      if (namespace === failing) {
        throw Object.assign(new Error("HTTP-Code: 500"), { code: 500 });
      }

      return {
        items: services
          .filter(({ metadata }) => metadata?.namespace === namespace)
          .toSorted((left, right) => (left.metadata?.name ?? "").localeCompare(right.metadata?.name ?? "")),
      };
    },
  } as unknown as CoreV1Api;

  return createPrometheusServiceLookup(client, namespaces);
};

describe("the VictoriaMetrics providers", () => {
  let operator: PrometheusProvider;
  let helm: PrometheusProvider;

  beforeEach(() => {
    const di = createContainer("victoria-metrics-provider-test");

    di.register(victoriaMetricsOperatorProviderInjectable, victoriaMetricsHelmProviderInjectable);
    operator = di.inject(victoriaMetricsOperatorProviderInjectable);
    helm = di.inject(victoriaMetricsHelmProviderInjectable);
  });

  describe.each([
    { kind: "victoria-metrics-operator", singleNode: vmsingle, cluster: vmselect },
    { kind: "victoria-metrics-helm", singleNode: singleChart, cluster: clusterChart("vmselect", 8481) },
  ])("with $kind, over the namespaces to search", ({ kind, singleNode, cluster }) => {
    const namespaces = ["team-a", "team-b"];

    const find = async (services: V1Service[], failing?: string) => {
      const provider = [operator, helm].find((candidate) => candidate.kind === kind)!;
      const { namespace, service } = await provider.getPrometheusService(lookupOf(services, { namespaces, failing }));

      return `${namespace}/${service}`;
    };

    it.each([
      ["a single-node version", singleNode],
      ["a vmselect", cluster],
    ])("takes the first of two of %s in the order of the namespaces", async (_, found) => {
      const services = [inNamespace("team-b", found), inNamespace("team-a", found)];

      await expect(find(services)).resolves.toBe(`team-a/${found.metadata?.name}`);
    });

    it("takes a single-node version in a later namespace over a vmselect in an earlier one", async () => {
      const services = [inNamespace("team-a", cluster), inNamespace("team-b", singleNode)];

      await expect(find(services)).resolves.toBe(`team-b/${singleNode.metadata?.name}`);
    });

    it("finds nothing outside these namespaces", async () => {
      const services = [inNamespace("team-c", singleNode), inNamespace("team-c", cluster)];

      await expect(find(services)).rejects.toThrow("Failed to find Prometheus provider");
    });

    it("takes a single-node version even when the services of a later namespace cannot be listed", async () => {
      await expect(find([inNamespace("team-a", singleNode)], "team-b")).resolves.toBe(
        `team-a/${singleNode.metadata?.name}`,
      );
    });

    it("does not take a vmselect as long as a single-node version may be in a namespace that cannot be listed", async () => {
      await expect(find([inNamespace("team-a", cluster)], "team-b")).rejects.toThrow(
        "Failed to find Prometheus provider",
      );
    });
  });

  describe("the one of the operator", () => {
    it("finds a VMSingle, on its HTTP port and at the root", async () => {
      await expect(operator.getPrometheusService(lookupOf([vmagent, singleChart, vmsingle]))).resolves.toEqual({
        kind: "victoria-metrics-operator",
        namespace: "monitoring",
        service: "vmsingle-stack",
        port: 8428,
      });
    });

    it("finds the vmselect of a VMCluster, under the path of the default tenant", async () => {
      await expect(operator.getPrometheusService(lookupOf([vmagent, vmselect]))).resolves.toEqual({
        kind: "victoria-metrics-operator",
        namespace: "monitoring",
        service: "vmselect-stack",
        port: 8481,
        prefix: "/select/0/prometheus",
      });
    });

    it("takes the VMSingle when the operator manages both", async () => {
      await expect(operator.getPrometheusService(lookupOf([vmselect, vmsingle]))).resolves.toMatchObject({
        service: "vmsingle-stack",
      });
    });

    it("finds nothing in what the charts without the operator install", async () => {
      const lookup = lookupOf([vmagent, singleChart, clusterChart("vmselect", 8481)]);

      await expect(operator.getPrometheusService(lookup)).rejects.toThrow('"VictoriaMetrics Operator"');
    });

    it("finds nothing in services with the same name labels that the operator does not manage", async () => {
      const lookup = lookupOf(
        [vmsingle, vmselect].map(({ metadata, spec }) => ({
          metadata: { ...metadata, labels: { ...metadata?.labels, "managed-by": "someone-else" } },
          spec,
        })),
      );

      await expect(operator.getPrometheusService(lookup)).rejects.toThrow('"VictoriaMetrics Operator"');
    });

    it("has the queries of the Prometheus Operator, whose labels its scrape objects follow", () => {
      const opts = { category: "nodes", mountpoints: "/" };

      expect(operator.getQuery(opts, "memoryUsage")).toBe(
        getOperatorLikeQueryFor({ rateAccuracy: "1m" })(opts, "memoryUsage"),
      );
    });
  });

  describe("the one of the charts without the operator", () => {
    it("finds victoria-metrics-single, at the root", async () => {
      await expect(helm.getPrometheusService(lookupOf([vmsingle, vmselect, singleChart]))).resolves.toEqual({
        kind: "victoria-metrics-helm",
        namespace: "monitoring",
        service: "vm-victoria-metrics-single-server",
        port: 8428,
      });
    });

    it.each(["app.kubernetes.io/component", "app"])(
      "finds the vmselect of victoria-metrics-cluster by its label %s, among services with the same name label",
      async (componentLabel) => {
        const lookup = lookupOf([
          clusterChart("vminsert", 8480, componentLabel),
          clusterChart("vmselect", 8481, componentLabel),
          clusterChart("vmstorage", 8482, componentLabel),
        ]);

        await expect(helm.getPrometheusService(lookup)).resolves.toEqual({
          kind: "victoria-metrics-helm",
          namespace: "monitoring",
          service: "vm-victoria-metrics-cluster-vmselect",
          port: 8481,
          prefix: "/select/0/prometheus",
        });
      },
    );

    it("finds nothing in what the operator installs, nor in a cluster without a vmselect", async () => {
      const lookup = lookupOf([vmsingle, vmselect, clusterChart("vminsert", 8480), clusterChart("vmstorage", 8482)]);

      await expect(helm.getPrometheusService(lookup)).rejects.toThrow('"VictoriaMetrics Helm"');
    });

    it("takes no vmselect of another chart, even if its component label is the same", async () => {
      const other = service(
        "other-vmselect",
        { "app.kubernetes.io/name": "vmselect", "app.kubernetes.io/component": "vmselect", app: "vmselect" },
        [["http", 8481]],
      );

      await expect(helm.getPrometheusService(lookupOf([other]))).rejects.toThrow('"VictoriaMetrics Helm"');
    });

    it("has the queries of the Prometheus chart, whose labels its scrape configuration follows", () => {
      const opts = { category: "pods", pods: "web-1", namespace: "shop", selector: "pod, namespace" };

      expect(helm.getQuery(opts, "memoryUsage")).toBe(getHelmLikeQueryFor({ rateAccuracy: "5m" })(opts, "memoryUsage"));
    });

    it.each([
      ["nodes", "or", ["memoryUsage", "cpuUsage", "fsSize", "fsUsage"]],
      // The memory of the cluster may have a `component` in the first query only, and a plain `or` would give it twice.
      ["cluster", "or on ()", ["memoryUsage", "cpuUsage"]],
    ])(
      "finds the nodes from the pod of the node-exporter too, when its series do not name them, for the %s",
      (category, or, queryNames) => {
        const opts = { category, mountpoints: "/", nodes: "node-1|node-2" };

        for (const queryName of queryNames) {
          const named = getHelmLikeQueryFor({ rateAccuracy: "5m" })(opts, queryName);
          const joined = getOperatorLikeQueryFor({ rateAccuracy: "5m" })(opts, queryName);

          expect(joined).toContain("kube_pod_info");
          expect(helm.getQuery(opts, queryName)).toBe(`(${named}) ${or} (${joined})`);
        }
      },
    );

    it("keeps to one query for the disk of the cluster, which the two families give with different labels", () => {
      const opts = { category: "cluster", mountpoints: "/" };

      for (const queryName of ["fsSize", "fsUsage"]) {
        expect(helm.getQuery(opts, queryName)).toBe(getHelmLikeQueryFor({ rateAccuracy: "5m" })(opts, queryName));
      }
    });

    describe("in the series that are about other objects, whose labels that configuration does not honor", () => {
      const move = `"exported_namespace", "namespace", "exported_pod", "pod", "exported_container", "container", "exported_node", "node"`;

      it("gives the labels their name back", () => {
        expect(helm.getQuery({ category: "nodes" }, "memoryCapacity")).toBe(
          `sum(label_move(kube_node_status_capacity{resource="memory"}, ${move})) by (node)`,
        );
      });

      it("filters on them only after that", () => {
        const opts = { category: "pods", pods: "web-1|web-2", namespace: "shop", selector: "pod, namespace" };

        expect(helm.getQuery(opts, "cpuRequests")).toBe(
          `sum(label_match(label_match(label_move(kube_pod_container_resource_requests{resource="cpu"}, ${move}), "pod", "web-1|web-2"), "namespace", "shop")) by (pod, namespace)`,
        );
      });

      it("does so around the rate of a counter", () => {
        const opts = { category: "ingress", ingress: "web", namespace: "shop" };

        expect(helm.getQuery(opts, "requestDurationSeconds")).toBe(
          `sum(label_match(label_move(rate(nginx_ingress_controller_request_duration_seconds_sum{ingress="web"}[5m]), ${move}), "namespace", "shop")) by (ingress, namespace)`,
        );
      });

      it("does so in both sides of a query that joins two of them", () => {
        const opts = { category: "cluster", nodes: "node-1|node-2" };

        expect(helm.getQuery(opts, "cpuLimits")).toBe(
          `sum(label_match(label_move(kube_pod_container_resource_limits{resource="cpu"}, ${move}), "node", "node-1|node-2") and on (namespace, pod) (label_move(kube_pod_status_phase{phase=~"Pending|Running"}, ${move}) == 1)) by (component)`,
        );
      });
    });
  });
});
