/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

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

// The API server gives the services that match the selector in the order of their names.
const clientWith = (...services: V1Service[]) => {
  const requests: string[] = [];
  const client = {
    listServiceForAllNamespaces: async ({ labelSelector }: { labelSelector: string }) => {
      requests.push(labelSelector);

      const terms = labelSelector.split(/,(?![^(]*\))/).map((term) => {
        const [, key, values] = /^(\S+?)(?:=| in \()([^)]+)\)?$/.exec(term) ?? [];

        return { key, values: values.split(",") };
      });

      return {
        items: services
          .filter(({ metadata }) => terms.every(({ key, values }) => values.includes(metadata?.labels?.[key] ?? "")))
          .toSorted((left, right) => (left.metadata?.name ?? "").localeCompare(right.metadata?.name ?? "")),
      };
    },
  } as unknown as CoreV1Api;

  return { client, requests };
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

  describe("the one of the operator", () => {
    it("finds a VMSingle, on its HTTP port and at the root", async () => {
      const { client, requests } = clientWith(vmagent, singleChart, vmsingle);

      await expect(operator.getPrometheusService(client)).resolves.toEqual({
        kind: "victoria-metrics-operator",
        namespace: "monitoring",
        service: "vmsingle-stack",
        port: 8428,
      });
      expect(requests).toHaveLength(1);
    });

    it("finds the vmselect of a VMCluster, under the path of the default tenant", async () => {
      await expect(operator.getPrometheusService(clientWith(vmagent, vmselect).client)).resolves.toEqual({
        kind: "victoria-metrics-operator",
        namespace: "monitoring",
        service: "vmselect-stack",
        port: 8481,
        prefix: "/select/0/prometheus",
      });
    });

    it("takes the VMSingle when the operator manages both", async () => {
      await expect(operator.getPrometheusService(clientWith(vmselect, vmsingle).client)).resolves.toMatchObject({
        service: "vmsingle-stack",
      });
    });

    it("finds nothing in what the charts without the operator install", async () => {
      const { client } = clientWith(vmagent, singleChart, clusterChart("vmselect", 8481));

      await expect(operator.getPrometheusService(client)).rejects.toThrow('"VictoriaMetrics Operator"');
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
      const { client, requests } = clientWith(vmsingle, vmselect, singleChart);

      await expect(helm.getPrometheusService(client)).resolves.toEqual({
        kind: "victoria-metrics-helm",
        namespace: "monitoring",
        service: "vm-victoria-metrics-single-server",
        port: 8428,
      });
      expect(requests).toHaveLength(1);
    });

    it.each(["app.kubernetes.io/component", "app"])(
      "finds the vmselect of victoria-metrics-cluster by its label %s, among services with the same name label",
      async (componentLabel) => {
        const { client } = clientWith(
          clusterChart("vminsert", 8480, componentLabel),
          clusterChart("vmselect", 8481, componentLabel),
          clusterChart("vmstorage", 8482, componentLabel),
        );

        await expect(helm.getPrometheusService(client)).resolves.toEqual({
          kind: "victoria-metrics-helm",
          namespace: "monitoring",
          service: "vm-victoria-metrics-cluster-vmselect",
          port: 8481,
          prefix: "/select/0/prometheus",
        });
      },
    );

    it("finds nothing in what the operator installs, nor in a cluster without a vmselect", async () => {
      const { client } = clientWith(
        vmsingle,
        vmselect,
        clusterChart("vminsert", 8480),
        clusterChart("vmstorage", 8482),
      );

      await expect(helm.getPrometheusService(client)).rejects.toThrow('"VictoriaMetrics Helm"');
    });

    it("has the queries of the Prometheus chart, whose labels its scrape configuration follows", () => {
      const opts = { category: "nodes", mountpoints: "/" };

      expect(helm.getQuery(opts, "memoryUsage")).toBe(getHelmLikeQueryFor({ rateAccuracy: "5m" })(opts, "memoryUsage"));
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
