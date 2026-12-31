/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { createPrometheusServiceLookup } from "@freelensapp/prometheus";
import mimirPrometheusProviderInjectable from "@freelensapp/prometheus/src/mimir-provider.injectable";
import { createContainer } from "@ogre-tools/injectable";
import { beforeEach, describe, expect, it } from "vitest";

import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { CoreV1Api, V1Service } from "@kubernetes/client-node";

// The labels and the ports are the ones of the chart mimir-distributed.
const service = (component: string, ports: number[], namespace = "mimir"): V1Service => ({
  metadata: {
    namespace,
    name: `mimir-${component}`,
    labels: { "app.kubernetes.io/name": "mimir", "app.kubernetes.io/component": component },
  },
  spec: { ports: ports.map((port) => ({ port })) },
});

const gateway = service("gateway", [80, 8080]);
const nginx = service("nginx", [80]);
const queryFrontend = service("query-frontend", [8080, 9095]);
const others = ["alertmanager", "compactor", "distributor", "ingester", "querier", "store-gateway"].map((component) =>
  service(component, [8080, 9095]),
);

describe("the Mimir provider", () => {
  let provider: PrometheusProvider;

  const find = (services: V1Service[]) =>
    provider.getPrometheusService(
      createPrometheusServiceLookup(
        {
          listNamespacedService: async ({ namespace }: { namespace: string }) => ({
            items: services.filter(({ metadata }) => metadata?.namespace === namespace),
          }),
        } as unknown as CoreV1Api,
        ["monitoring", "mimir"],
      ),
    );

  beforeEach(() => {
    const di = createContainer("mimir-provider-test");

    di.register(mimirPrometheusProviderInjectable);
    provider = di.inject(mimirPrometheusProviderInjectable);
  });

  it("finds the gateway, which needs no tenant, before the query-frontend", async () => {
    await expect(find([...others, queryFrontend, gateway])).resolves.toEqual({
      kind: "mimir",
      namespace: "mimir",
      service: "mimir-gateway",
      port: 80,
      prefix: "/prometheus",
    });
  });

  it("finds the gateway of an older chart", async () => {
    await expect(find([...others, queryFrontend, nginx])).resolves.toMatchObject({ service: "mimir-nginx", port: 80 });
  });

  it("takes a gateway in a later namespace over a query-frontend in an earlier one", async () => {
    const services = [service("query-frontend", [8080], "monitoring"), gateway];

    await expect(find(services)).resolves.toMatchObject({ namespace: "mimir", service: "mimir-gateway" });
  });

  it("finds the query-frontend when there is no gateway", async () => {
    await expect(find([...others, queryFrontend])).resolves.toMatchObject({
      service: "mimir-query-frontend",
      port: 8080,
      prefix: "/prometheus",
    });
  });

  it("does not take a component that answers no queries", async () => {
    await expect(find(others)).rejects.toThrow('Failed to find Prometheus provider for "Mimir"');
  });
});
