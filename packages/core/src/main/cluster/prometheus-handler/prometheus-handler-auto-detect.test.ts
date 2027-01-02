/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { gmpFrontendImage, prometheusProviderInjectionToken } from "@freelensapp/prometheus";
import { registerInjectables } from "@freelensapp/prometheus/src/register-injectables";
import { createContainer } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import { createClusterPrometheusHandler, sortForAutoDetection } from "./prometheus-handler";

import type { Logger } from "@freelensapp/logger";
import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { CoreV1Api, V1Pod, V1Service } from "@kubernetes/client-node";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";
import type { LoadProxyKubeconfig } from "../load-proxy-kubeconfig.injectable";

const stubProvider = (kind: string, isFallback?: boolean): PrometheusProvider => ({
  kind,
  name: kind,
  isConfigurable: true,
  isFallback,
  getQuery: () => "up",
  getPrometheusService: async () => ({ kind, namespace: "monitoring", service: kind, port: 9090 }),
});

describe("the order of the providers for Auto Detect", () => {
  it("moves the fallback providers to the end and keeps the order of the others", () => {
    const providers = [
      stubProvider("first-fallback", true),
      stubProvider("lens"),
      stubProvider("second-fallback", true),
      stubProvider("helm"),
      stubProvider("operator", false),
    ];

    expect(sortForAutoDetection(providers).map(({ kind }) => kind)).toEqual([
      "lens",
      "helm",
      "operator",
      "first-fallback",
      "second-fallback",
    ]);
  });

  describe("with the providers of the prometheus feature", () => {
    let providers: PrometheusProvider[];

    const operatorService: V1Service = {
      metadata: { namespace: "monitoring", name: "prometheus-operated", labels: { "operated-prometheus": "true" } },
      spec: { ports: [{ port: 9090 }] },
    };
    const frontendService: V1Service = {
      metadata: { namespace: "gmp-public", name: "frontend" },
      spec: { selector: { app: "frontend" }, ports: [{ name: "web", port: 9090 }] },
    };
    const frontendPod: V1Pod = {
      metadata: { namespace: "gmp-public", name: "frontend-abc", labels: { app: "frontend" } },
      spec: { containers: [{ name: "frontend", image: `${gmpFrontendImage}:v0.15.3-gke.0` }] },
    };

    const vmsingleService: V1Service = {
      metadata: {
        namespace: "monitoring",
        name: "vmsingle-stack",
        labels: { "app.kubernetes.io/name": "vmsingle", "managed-by": "vm-operator" },
      },
      spec: { ports: [{ name: "http", port: 8428 }] },
    };
    const vmselectChartService: V1Service = {
      metadata: {
        namespace: "observability",
        name: "vm-cluster-vmselect",
        labels: { "app.kubernetes.io/name": "victoria-metrics-cluster", "app.kubernetes.io/component": "vmselect" },
      },
      spec: { ports: [{ name: "http", port: 8481 }] },
    };
    const mimirGatewayService: V1Service = {
      metadata: {
        namespace: "mimir",
        name: "mimir-gateway",
        labels: { "app.kubernetes.io/name": "mimir", "app.kubernetes.io/component": "gateway" },
      },
      spec: { ports: [{ name: "http-metrics", port: 80 }] },
    };

    const fakeClient = (services: V1Service[], pods: V1Pod[] = []) => {
      const matches = (labels: Record<string, string> | undefined, labelSelector: string) =>
        labelSelector.split(",").every((term) => {
          const [key, value] = term.split("=");

          return value === undefined ? labels?.[key] !== undefined : labels?.[key] === value;
        });

      return {
        listNamespacedService: async ({ namespace }: { namespace: string }) => ({
          items: services.filter(({ metadata }) => metadata?.namespace === namespace),
        }),
        listNamespacedPod: async ({ namespace, labelSelector }: { namespace: string; labelSelector: string }) => ({
          items: pods.filter(
            ({ metadata }) => metadata?.namespace === namespace && matches(metadata.labels, labelSelector),
          ),
        }),
      } as unknown as CoreV1Api;
    };

    const detect = (client: CoreV1Api, preferences: ClusterPrometheusPreferences = {}) => {
      const cluster = { id: "some-cluster-id", preferences } as unknown as Cluster;
      const loadProxyKubeconfig = (async () => ({ makeApiClient: () => client })) as unknown as LoadProxyKubeconfig;
      const handler = createClusterPrometheusHandler(
        {
          prometheusProviders: computed(() => providers),
          logger: { info: () => {} } as unknown as Logger,
          getPrometheusProviderByKind: (kind) => providers.find((provider) => provider.kind === kind)!,
          loadProxyKubeconfig,
          requestPrometheus: async () => ({}),
          isAutoDetectionEnabled: () => true,
        },
        cluster,
      );

      return handler.getPrometheusDetails();
    };

    beforeEach(() => {
      const di = createContainer("prometheus-auto-detect-test");

      registerInjectables(di);

      // In the order of their registration, as Auto Detect gets them.
      providers = di.injectMany(prometheusProviderInjectionToken);
    });

    it("registers the GKE provider before another provider, so the registration order alone would pick it", () => {
      expect(providers[0].kind).toBe("gke");
      expect(providers[0].isFallback).toBe(true);
    });

    it("picks another provider that found a service over the GKE provider", async () => {
      const details = await detect(fakeClient([frontendService, operatorService], [frontendPod]));

      expect(details.provider.kind).toBe("operator");
      expect(details.prometheusPath).toBe("monitoring/services/prometheus-operated:9090");
    });

    it("picks the GKE provider when no other provider found a service", async () => {
      const details = await detect(fakeClient([frontendService], [frontendPod]));

      expect(details.provider.kind).toBe("gke");
      expect(details.prometheusPath).toBe("gmp-public/services/frontend:9090");
    });

    it("keeps Prometheus when VictoriaMetrics is there too, as its long-term storage", async () => {
      const details = await detect(fakeClient([vmsingleService, vmselectChartService, operatorService]));

      expect(details.provider.kind).toBe("operator");
      expect(details.prefix).toBeUndefined();
    });

    it("keeps Prometheus when Mimir is there too, as its long-term storage", async () => {
      const details = await detect(fakeClient([mimirGatewayService, operatorService]));

      expect(details.provider.kind).toBe("operator");
      expect(details.prefix).toBeUndefined();
    });

    it("picks Mimir when there is nothing else, with the path of its Prometheus API", async () => {
      const details = await detect(fakeClient([mimirGatewayService]));

      expect(details.provider.kind).toBe("mimir");
      expect(details.prometheusPath).toBe("mimir/services/mimir-gateway:80");
      expect(details.prefix).toBe("/prometheus");
    });

    it.each([
      ["a service that was looked up", undefined],
      [
        "an external URL",
        { namespace: "", service: "", port: 0, prefix: "", externalUrl: "https://mimir.example.com" },
      ],
    ])("adds the label filter to the queries to Mimir at %s", async (_, prometheus) => {
      const mimirClusterFilter = { label: "cluster", value: "prod" };
      const client = fakeClient([mimirGatewayService]);
      const details = await detect(client, { prometheusProvider: { type: "mimir" }, prometheus, mimirClusterFilter });
      const query = details.provider.getQuery({ ...details.queryOpts, category: "cluster" }, "memoryCapacity");

      expect(query).toContain('cluster="prod"');
      expect((await detect(client, { mimirClusterFilter })).queryOpts).toBeUndefined();
    });

    it("picks the VictoriaMetrics that its operator manages over the one of a chart", async () => {
      const details = await detect(fakeClient([vmselectChartService, vmsingleService]));

      expect(details.provider.kind).toBe("victoria-metrics-operator");
      expect(details.prometheusPath).toBe("monitoring/services/vmsingle-stack:8428");
      expect(details.prefix).toBeUndefined();
    });

    it("keeps the GKE provider over the VictoriaMetrics of a chart", async () => {
      const details = await detect(fakeClient([vmselectChartService, frontendService], [frontendPod]));

      expect(details.provider.kind).toBe("gke");
    });

    it("picks the VictoriaMetrics of a chart when there is nothing else, with the path of its vmselect", async () => {
      const details = await detect(fakeClient([vmselectChartService]));

      expect(details.provider.kind).toBe("victoria-metrics-helm");
      expect(details.prometheusPath).toBe("observability/services/vm-cluster-vmselect:8481");
      expect(details.prefix).toBe("/select/0/prometheus");
    });
  });
});
