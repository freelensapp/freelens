/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  defaultPrometheusNamespaces,
  gmpFrontendImage,
  prometheusProviderInjectionToken,
} from "@freelensapp/prometheus";
import { registerInjectables } from "@freelensapp/prometheus/src/register-injectables";
import { createContainer } from "@ogre-tools/injectable";
import { computed } from "mobx";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClusterPrometheusHandler, PrometheusServiceNotFoundError } from "./prometheus-handler";

import type { Logger } from "@freelensapp/logger";
import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { CoreV1Api, V1Pod, V1Service } from "@kubernetes/client-node";

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterPrometheusPreferences } from "../../../common/cluster-types";
import type { LoadProxyKubeconfig } from "../load-proxy-kubeconfig.injectable";

const apiError = (code: number) => Object.assign(new Error(`HTTP-Code: ${code}`), { code });

const service = (namespace: string, name: string, labels: Record<string, string> = {}): V1Service => ({
  metadata: { namespace, name, labels },
  spec: { selector: { app: name }, ports: [{ port: 9090 }] },
});

const frontendPod = (namespace: string, name: string): V1Pod => ({
  metadata: { namespace, name: `${name}-abc`, labels: { app: name } },
  spec: { containers: [{ name: "frontend", image: `${gmpFrontendImage}:v0.15.3-gke.0` }] },
});

/**
 * A service that each provider takes for its own, in a namespace of the default list.
 */
const serviceOfProvider: Record<string, V1Service> = {
  openshift: service("openshift-monitoring", "prometheus-k8s"),
  lens: service("lens-metrics", "prometheus"),
  stacklight: service("stacklight", "prometheus-server", { "prometheus-server": "" }),
  operator: service("monitoring", "prometheus-operated", { "operated-prometheus": "true" }),
  helm: service("monitoring", "prometheus-server", {
    "app.kubernetes.io/name": "prometheus",
    "app.kubernetes.io/component": "server",
    "app.kubernetes.io/managed-by": "Helm",
  }),
  helm14: service("monitoring", "prometheus-server", { app: "prometheus", component: "server", heritage: "Helm" }),
  gke: service("gmp-public", "frontend", { app: "frontend" }),
  "victoria-metrics-operator": service("vm", "vmsingle-demo", {
    "app.kubernetes.io/name": "vmsingle",
    "managed-by": "vm-operator",
  }),
  "victoria-metrics-helm": service("monitoring", "vm-victoria-metrics-single-server", {
    "app.kubernetes.io/name": "victoria-metrics-single",
  }),
  mimir: service("mimir", "mimir-gateway", {
    "app.kubernetes.io/name": "mimir",
    "app.kubernetes.io/component": "gateway",
  }),
};
const kinds = Object.keys(serviceOfProvider);

const inNamespace = (namespace: string, { metadata, spec }: V1Service): V1Service => ({
  metadata: { ...metadata, namespace },
  spec,
});

const operatorIn = (namespace: string) => inNamespace(namespace, serviceOfProvider.operator);

describe("the namespaces where the Prometheus service is looked up", () => {
  let providers: PrometheusProvider[];
  let services: V1Service[];
  let failures: Record<string, Error>;
  let requests: string[];
  let preferences: ClusterPrometheusPreferences;
  let isAutoDetectionEnabled: boolean;
  let loadProxyKubeconfig: LoadProxyKubeconfig;

  const matches = (labels: Record<string, string> = {}, labelSelector = "") =>
    labelSelector.split(",").every((term) => {
      const [key, value] = term.split("=");

      return value === undefined ? key in labels : labels[key] === value;
    });

  const client = {
    listNamespacedService: async ({ namespace }: { namespace: string }) => {
      requests.push(`list ${namespace}`);

      if (failures[namespace]) {
        throw failures[namespace];
      }

      return { items: services.filter(({ metadata }) => metadata?.namespace === namespace) };
    },
    // Answers as the API server does, so that a lookup in the whole cluster would find the service.
    listServiceForAllNamespaces: async ({ labelSelector }: { labelSelector?: string }) => {
      requests.push("list all namespaces");

      return { items: services.filter(({ metadata }) => matches(metadata?.labels, labelSelector)) };
    },
    readNamespacedService: async ({ name, namespace }: { name: string; namespace: string }) => {
      requests.push(`read ${namespace}/${name}`);

      const found = services.find(({ metadata }) => metadata?.name === name && metadata.namespace === namespace);

      if (!found) {
        throw apiError(404);
      }

      return found;
    },
    listNamespacedPod: async ({ namespace, labelSelector }: { namespace: string; labelSelector: string }) => ({
      items: services
        .map(({ metadata }) => frontendPod(metadata?.namespace ?? "", metadata?.name ?? ""))
        .filter(({ metadata }) => metadata?.namespace === namespace && matches(metadata.labels, labelSelector)),
    }),
  } as unknown as CoreV1Api;

  const detect = async () => {
    const handler = createClusterPrometheusHandler(
      {
        prometheusProviders: computed(() => providers),
        logger: { info: () => {} } as unknown as Logger,
        getPrometheusProviderByKind: (kind) => providers.find((provider) => provider.kind === kind)!,
        loadProxyKubeconfig,
        requestPrometheus: async () => ({}),
        isAutoDetectionEnabled: () => isAutoDetectionEnabled,
      },
      { id: "some-cluster-id", preferences } as unknown as Cluster,
    );
    const { prometheusPath, provider } = await handler.getPrometheusDetails();

    return `${provider.kind} ${prometheusPath}`;
  };

  beforeEach(() => {
    const di = createContainer("prometheus-namespaces-test");

    registerInjectables(di);

    providers = di.injectMany(prometheusProviderInjectionToken);
    services = [];
    failures = {};
    requests = [];
    preferences = {};
    isAutoDetectionEnabled = true;
    loadProxyKubeconfig = vi.fn(async () => ({ makeApiClient: () => client })) as unknown as LoadProxyKubeconfig;
  });

  it("has a service here for every provider", () => {
    expect(providers.map(({ kind }) => kind).toSorted()).toEqual(kinds.toSorted());
  });

  it("has the default list in the order of the specification", () => {
    expect(defaultPrometheusNamespaces).toEqual([
      "openshift-monitoring",
      "cattle-monitoring-system",
      "kubesphere-monitoring-system",
      "lens-metrics",
      "stacklight",
      "gmp-frontend",
      "gmp-public",
      "gmp-system",
      "monitoring",
      "prometheus",
      "observability",
      "kube-prometheus-stack",
      "prometheus-stack",
      "kube-prometheus",
      "monitoring-system",
      "vm",
      "victoria-metrics",
      "mimir",
      "mimir-test",
    ]);
  });

  describe.each(kinds)("with the provider %s", (kind) => {
    const { namespace, name } = serviceOfProvider[kind].metadata!;

    beforeEach(() => {
      preferences.prometheusProvider = { type: kind };
    });

    it("finds its service in a namespace of the default list", async () => {
      services = [serviceOfProvider[kind]];

      await expect(detect()).resolves.toBe(`${kind} ${namespace}/services/${name}:9090`);
    });

    it("does not find a matching service in a namespace outside the default list", async () => {
      services = [inNamespace("some-team", serviceOfProvider[kind]), inNamespace("default", serviceOfProvider[kind])];

      await expect(detect()).rejects.toThrow("No Prometheus service found");
    });

    it("does not find its service when the namespace is not in the changed list", async () => {
      services = [serviceOfProvider[kind]];
      preferences.prometheusNamespaces = ["some-team"];

      await expect(detect()).rejects.toThrow("No Prometheus service found");
    });

    it("sends no request but the lists of the services of the namespaces, each at most once", async () => {
      await expect(detect()).rejects.toThrow("No Prometheus service found");

      expect(requests).not.toHaveLength(0);
      expect(requests).toEqual([...new Set(requests)]);
      expect(defaultPrometheusNamespaces.map((namespace) => `list ${namespace}`)).toEqual(
        expect.arrayContaining(requests),
      );
    });
  });

  it("looks in a changed list in place of the default one", async () => {
    services = [operatorIn("monitoring"), operatorIn("some-team")];
    preferences.prometheusNamespaces = ["some-team"];

    await expect(detect()).resolves.toBe("operator some-team/services/prometheus-operated:9090");
    expect(requests).toEqual(["list some-team"]);
  });

  it("looks in the default list when the changed one is empty", async () => {
    services = [operatorIn("monitoring")];
    preferences.prometheusNamespaces = [];

    await expect(detect()).resolves.toBe("operator monitoring/services/prometheus-operated:9090");
  });

  it.each([
    [["team-a", "team-b"], "team-a"],
    [["team-b", "team-a"], "team-b"],
  ])("takes the first of two matching services in the order of the list %j", async (namespaces, expected) => {
    services = [operatorIn("team-a"), operatorIn("team-b")];
    preferences.prometheusNamespaces = namespaces;

    await expect(detect()).resolves.toBe(`operator ${expected}/services/prometheus-operated:9090`);
  });

  it("keeps the order of the providers over the order of the namespaces", async () => {
    services = [serviceOfProvider.gke, operatorIn("team-b")];
    preferences.prometheusNamespaces = ["gmp-public", "team-b"];

    await expect(detect()).resolves.toBe("operator team-b/services/prometheus-operated:9090");
  });

  it.each([
    ["missing", 404],
    ["forbidden", 403],
  ])("skips a namespace that is %s and searches the next one", async (_, code) => {
    services = [operatorIn("team-a"), operatorIn("team-b")];
    failures = { "team-a": apiError(code) };
    preferences.prometheusNamespaces = ["team-a", "team-b"];

    await expect(detect()).resolves.toBe("operator team-b/services/prometheus-operated:9090");
  });

  it("does not take the service of a later namespace when an earlier one fails otherwise", async () => {
    services = [operatorIn("team-a"), operatorIn("team-b")];
    failures = { "team-a": apiError(500) };
    preferences.prometheusNamespaces = ["team-a", "team-b"];

    await expect(detect()).rejects.toThrow("No Prometheus service found");
  });

  it("tells which namespaces were searched and forbidden when no service is found", async () => {
    failures = { "team-a": apiError(403), "team-b": apiError(404) };
    preferences.prometheusNamespaces = ["team-a", "team-b", "team-c"];

    const error = await detect().catch((reason) => reason);

    expect(error).toBeInstanceOf(PrometheusServiceNotFoundError);
    expect(error.namespaces).toEqual(["team-a", "team-b", "team-c"]);
    expect([...error.forbiddenNamespaces]).toEqual(["team-a"]);
    expect(error.listingFailure).toBeUndefined();
  });

  it("tells why the services of a namespace could not be listed", async () => {
    failures = { "team-a": apiError(500) };
    preferences.prometheusNamespaces = ["team-a"];

    const error = await detect().catch((reason) => reason);

    expect([...error.forbiddenNamespaces]).toEqual([]);
    expect(error.listingFailure.cause).toBe(failures["team-a"]);
  });

  it("takes the service of an earlier namespace when a later one fails", async () => {
    services = [operatorIn("team-a")];
    failures = { "team-b": apiError(500) };
    preferences.prometheusNamespaces = ["team-a", "team-b"];

    await expect(detect()).resolves.toBe("operator team-a/services/prometheus-operated:9090");
  });

  it("lists each namespace once for all providers, and never the whole cluster", async () => {
    await expect(detect()).rejects.toThrow("No Prometheus service found");

    expect(requests.toSorted()).toEqual(defaultPrometheusNamespaces.map((namespace) => `list ${namespace}`).toSorted());
  });

  it("lists the namespaces again for the next detection", async () => {
    services = [operatorIn("team-a")];
    preferences.prometheusNamespaces = ["team-a"];

    await detect();
    await detect();

    expect(requests).toEqual(["list team-a", "list team-a"]);
  });

  it("uses the address set by the user, whatever the list says", async () => {
    preferences.prometheusProvider = { type: "operator" };
    preferences.prometheus = { namespace: "some-team", service: "my-prometheus", port: 9091, prefix: "" };

    await expect(detect()).resolves.toBe("operator some-team/services/my-prometheus:9091");
    expect(requests).toEqual([]);
  });

  it("uses the HTTPS set by the user with the address", async () => {
    preferences.prometheusProvider = { type: "operator" };
    preferences.prometheus = { namespace: "some-team", service: "my-prometheus", port: 9091, prefix: "", https: true };

    await expect(detect()).resolves.toBe("operator some-team/services/https:my-prometheus:9091");
  });

  it("ignores the stored HTTPS with Auto Detect", async () => {
    services = [operatorIn("monitoring")];
    preferences.prometheus = { namespace: "some-team", service: "my-prometheus", port: 9091, prefix: "", https: true };

    await expect(detect()).resolves.toBe("operator monitoring/services/prometheus-operated:9090");
  });

  it("looks up the service of a chosen provider when only a direct URL is stored, for OpenShift", async () => {
    services = [operatorIn("monitoring")];
    preferences.prometheusProvider = { type: "operator" };
    preferences.prometheus = {
      namespace: "",
      service: "",
      port: 0,
      prefix: "",
      https: true,
      directUrl: "https://prometheus.example.com",
    };

    await expect(detect()).resolves.toBe("operator monitoring/services/prometheus-operated:9090");
  });

  describe("with auto-detection turned off in the preferences of the application", () => {
    beforeEach(() => {
      isAutoDetectionEnabled = false;
      services = [operatorIn("monitoring")];
    });

    it("sends no request for a cluster set to Auto Detect Prometheus", async () => {
      await expect(detect()).rejects.toThrow("Auto-detection of Prometheus is turned off in the preferences");

      expect(requests).toEqual([]);
      expect(loadProxyKubeconfig).not.toHaveBeenCalled();
    });

    it("finds the service of a chosen provider in the list", async () => {
      preferences.prometheusProvider = { type: "operator" };

      await expect(detect()).resolves.toBe("operator monitoring/services/prometheus-operated:9090");
    });

    it("uses the address set by the user", async () => {
      preferences.prometheusProvider = { type: "operator" };
      preferences.prometheus = { namespace: "some-team", service: "my-prometheus", port: 9091, prefix: "" };

      await expect(detect()).resolves.toBe("operator some-team/services/my-prometheus:9091");
      expect(requests).toEqual([]);
    });
  });
});
