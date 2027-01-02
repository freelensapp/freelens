/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../common/cluster/cluster";
import externalPrometheusSecretsInjectable from "../features/cluster/external-prometheus-secret/main/external-prometheus-secrets.injectable";
import openShiftPrometheusTokensInjectable from "../features/cluster/openshift-prometheus-token/main/openshift-prometheus-tokens.injectable";
import lensFetchInjectable from "./fetch/lens-fetch.injectable";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import getMetricsInjectable, { metricsQueryTimeoutMs } from "./get-metrics.injectable";
import { getDiForUnitTesting } from "./getDiForUnitTesting";
import k8sRequestInjectable from "./k8s-request.injectable";

import type { Mock } from "vitest";

import type { ExternalPrometheusAuth } from "../common/cluster-types";
import type { GetMetrics } from "./get-metrics.injectable";

// A request that gets no answer: it ends only when its signal aborts, and rejects with the reason, as undici does.
const unanswered = async (_url: string, init: RequestInit = {}) =>
  new Promise<never>((_resolve, reject) => {
    const { signal } = init;

    signal?.addEventListener("abort", () => reject(signal.reason));
  });

describe("getMetrics", () => {
  let getMetrics: GetMetrics;
  let cluster: Cluster;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const di = getDiForUnitTesting();

    di.override(lensFetchInjectable, () => unanswered as never);
    di.override(proxyFetchInjectable, () => unanswered as never);

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each([
    ["through the proxy of the service", () => {}],
    [
      "from a direct URL",
      () => {
        cluster.preferences.prometheusProvider = { type: "openshift" };
        cluster.preferences.prometheus = {
          namespace: "monitoring",
          service: "prometheus",
          port: 9090,
          prefix: "",
          directUrl: "https://prometheus.example.com",
        };
      },
    ],
  ])("given a query %s that gets no answer", (_, configure) => {
    let settled: Promise<unknown>;

    beforeEach(() => {
      configure();

      settled = getMetrics(cluster, "monitoring/services/prometheus:9090", { query: "up" }).then(
        () => "answered",
        (reason) => reason,
      );
    });

    it("keeps waiting until the bound", async () => {
      const pending = Symbol("pending");

      await vi.advanceTimersByTimeAsync(metricsQueryTimeoutMs - 1);

      await expect(Promise.race([settled, Promise.resolve(pending)])).resolves.toBe(pending);
    });

    it("gives it up at the bound, with a reason that says it timed out", async () => {
      await vi.advanceTimersByTimeAsync(metricsQueryTimeoutMs);

      expect(String(await settled)).toMatch(/timed out/);
    });
  });

  it("still cancels a query from a direct URL when the caller drops it", async () => {
    cluster.preferences.prometheusProvider = { type: "openshift" };
    cluster.preferences.prometheus = {
      namespace: "monitoring",
      service: "prometheus",
      port: 9090,
      prefix: "",
      directUrl: "https://prometheus.example.com",
    };

    const controller = new AbortController();
    const settled = getMetrics(
      cluster,
      "monitoring/services/prometheus:9090",
      { query: "up" },
      controller.signal,
    ).catch((reason) => reason);

    controller.abort("dropped");

    await expect(settled).resolves.toBe("dropped");
  });
});

describe("getMetrics, once a query is over", () => {
  let answer: { status: number; statusText: string; body: unknown };
  let getMetrics: GetMetrics;
  let cluster: Cluster;

  const respond = async () => ({
    ok: answer.status >= 200 && answer.status < 300,
    status: answer.status,
    statusText: answer.statusText,
    text: async () => "",
    json: async () => answer.body,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const di = getDiForUnitTesting();

    di.override(lensFetchInjectable, () => respond as never);
    di.override(proxyFetchInjectable, () => respond as never);

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe.each([
    ["through the proxy of the service", () => {}],
    [
      "from a direct URL",
      () => {
        cluster.preferences.prometheusProvider = { type: "openshift" };
        cluster.preferences.prometheus = {
          namespace: "monitoring",
          service: "prometheus",
          port: 9090,
          prefix: "",
          directUrl: "https://prometheus.example.com",
        };
      },
    ],
  ])("of a query %s", (_, configure) => {
    beforeEach(() => {
      configure();
    });

    it("leaves no timer pending after an answer", async () => {
      answer = { status: 200, statusText: "OK", body: { status: "success" } };

      await expect(getMetrics(cluster, "monitoring/services/prometheus:9090", { query: "up" })).resolves.toEqual({
        status: "success",
      });

      expect(vi.getTimerCount()).toBe(0);
    });

    it("leaves no timer pending after a failure", async () => {
      answer = { status: 503, statusText: "Service Unavailable", body: undefined };

      await expect(getMetrics(cluster, "monitoring/services/prometheus:9090", { query: "up" })).rejects.toThrow();

      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe("the path of a query through the proxy of the service", () => {
  let paths: string[];
  let getMetrics: GetMetrics;
  let cluster: Cluster;

  const send = async (foundPrefix?: string, typedPrefix?: string) => {
    if (typedPrefix !== undefined) {
      cluster.preferences.prometheusProvider = { type: "victoria-metrics-operator" };
      cluster.preferences.prometheus = { namespace: "vm", service: "vmselect", port: 8481, prefix: typedPrefix };
    }

    await getMetrics(cluster, "vm/services/vmselect:8481", { query: "up" }, undefined, foundPrefix);

    return paths;
  };

  beforeEach(() => {
    paths = [];

    const di = getDiForUnitTesting();

    di.override(
      k8sRequestInjectable,
      () => (async (_cluster: Cluster, path: string) => void paths.push(path)) as never,
    );

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
  });

  it.each([
    ["is at the root without a prefix", undefined, undefined, ""],
    ["has the prefix the provider found with the service", "/select/0/prometheus", undefined, "/select/0/prometheus"],
    ["has the one the provider found when the settings have none", "/select/0/prometheus", "", "/select/0/prometheus"],
    ["has the one of the settings over it", "/select/0/prometheus", "/select/7/prometheus", "/select/7/prometheus"],
  ])("%s", async (_, foundPrefix, typedPrefix, expected) => {
    await expect(send(foundPrefix, typedPrefix)).resolves.toEqual([
      `/api/v1/namespaces/vm/services/vmselect:8481/proxy${expected}/api/v1/query_range`,
    ]);
  });
});

describe("a query of a cluster with stored settings of Prometheus", () => {
  const address = { namespace: "openshift-monitoring", service: "prometheus-k8s", port: 9091 };
  const noAddress = { namespace: "", service: "", port: 0 };
  const stored = { prefix: "/stored", directUrl: "https://prometheus.example.com/", bearerToken: "some-token" };
  const atService = "/api/v1/namespaces/vm/services/vmsingle:8428/proxy";

  let sent: { url: string; authorization?: string }[];
  let getStoredToken: Mock<(owner: string, address: string) => Promise<string | undefined>>;
  let getMetrics: GetMetrics;
  let cluster: Cluster;

  beforeEach(() => {
    sent = [];

    const di = getDiForUnitTesting();

    di.override(
      k8sRequestInjectable,
      () => (async (_cluster: Cluster, url: string) => void sent.push({ url })) as never,
    );
    di.override(
      proxyFetchInjectable,
      () =>
        (async (url: string, { headers }: { headers: Record<string, string> }) => {
          sent.push({ url, authorization: headers.Authorization });

          return Response.json({});
        }) as never,
    );
    getStoredToken = vi.fn(async () => undefined);
    di.override(openShiftPrometheusTokensInjectable, () => ({ get: getStoredToken }) as never);

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
  });

  it.each([
    ["Auto Detect and a stored address", undefined, address],
    ["Auto Detect and a stored direct URL without an address", undefined, noAddress],
    ["a chosen provider without an address", "operator", noAddress],
  ])("ignores the prefix, the direct URL and the token with %s", async (_, type, storedAddress) => {
    const prometheus = { ...storedAddress, ...stored };

    cluster.preferences.prometheusProvider = type ? { type } : undefined;
    cluster.preferences.prometheus = prometheus;

    await getMetrics(cluster, "vm/services/vmsingle:8428", { query: "up" });
    await getMetrics(cluster, "vm/services/vmsingle:8428", { query: "up" }, undefined, "/found");

    expect(sent).toEqual([
      { url: `${atService}/api/v1/query_range` },
      { url: `${atService}/found/api/v1/query_range` },
    ]);
    expect(cluster.preferences.prometheus).toEqual(prometheus);
  });

  it("uses the prefix, but not the direct URL and the token, with another provider and an address", async () => {
    const prometheus = { ...address, ...stored };

    cluster.preferences.prometheusProvider = { type: "operator" };
    cluster.preferences.prometheus = prometheus;

    await getMetrics(cluster, "vm/services/vmsingle:8428", { query: "up" }, undefined, "/found");

    expect(sent).toEqual([{ url: `${atService}/stored/api/v1/query_range` }]);
    expect(cluster.preferences.prometheus).toEqual(prometheus);
  });

  it.each([
    ["an address", address],
    ["only a direct URL", noAddress],
  ])("uses the prefix, the direct URL and the token with OpenShift and %s", async (_, storedAddress) => {
    cluster.preferences.prometheusProvider = { type: "openshift" };
    cluster.preferences.prometheus = { ...storedAddress, ...stored };

    await getMetrics(cluster, "vm/services/vmsingle:8428", { query: "up" }, undefined, "/found");

    expect(sent).toEqual([
      { url: "https://prometheus.example.com/stored/api/v1/query_range", authorization: "Bearer some-token" },
    ]);
  });

  describe("without a token in the settings", () => {
    beforeEach(() => {
      cluster.preferences.prometheusProvider = { type: "openshift" };
      cluster.preferences.prometheus = { ...noAddress, ...stored, bearerToken: undefined };
    });

    it("sends the token of the encrypted storage to the direct URL, and asks for the one of that URL", async () => {
      getStoredToken.mockResolvedValue("stored-token");
      await getMetrics(cluster, "", { query: "up" });

      expect(getStoredToken).toHaveBeenCalledWith("some-cluster-id", "https://prometheus.example.com/");
      expect(sent).toEqual([
        { url: "https://prometheus.example.com/stored/api/v1/query_range", authorization: "Bearer stored-token" },
      ]);
    });

    it("sends the query without a token when none is stored, or when the storage cannot be read", async () => {
      await getMetrics(cluster, "", { query: "up" });
      getStoredToken.mockRejectedValue(new Error("No secret store"));
      await getMetrics(cluster, "", { query: "up" });

      expect(sent.map(({ authorization }) => authorization)).toEqual([undefined, undefined]);
    });

    it("does not read the storage for another provider", async () => {
      cluster.preferences.prometheusProvider = { type: "operator" };
      await getMetrics(cluster, "vm/services/vmsingle:8428", { query: "up" });

      expect(getStoredToken).not.toHaveBeenCalled();
    });
  });
});

describe("the tenant of a query", () => {
  const address = { namespace: "mimir", service: "mimir-gateway", port: 80, prefix: "/prometheus" };

  let sent: { method?: string; headers?: Record<string, string> }[];
  let getMetrics: GetMetrics;
  let cluster: Cluster;

  beforeEach(() => {
    sent = [];

    const di = getDiForUnitTesting();

    di.override(
      k8sRequestInjectable,
      () =>
        (async (_cluster: Cluster, _url: string, { method, headers }: (typeof sent)[number]) =>
          void sent.push({ method, headers })) as never,
    );

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    cluster.preferences.mimirTenant = "team-a|team-b";
  });

  describe.each(["GET", "POST"] as const)("with %s", (method) => {
    beforeEach(() => {
      cluster.preferences.prometheusRequestMethod = method;
    });

    it.each([
      ["a service that was looked up", undefined],
      ["an address", address],
    ])("is named to Mimir at %s", async (_, prometheus) => {
      cluster.preferences.prometheusProvider = { type: "mimir" };
      cluster.preferences.prometheus = prometheus;

      await getMetrics(cluster, "mimir/services/mimir-gateway:80", { query: "up" });

      expect(sent).toEqual([{ method, headers: expect.objectContaining({ "X-Scope-OrgID": "team-a|team-b" }) }]);
    });

    it.each([
      ["another provider", { type: "operator" }, "team-a"],
      ["Auto Detect", undefined, "team-a"],
      ["Mimir without a tenant", { type: "mimir" }, undefined],
    ])("is not named with %s", async (_, prometheusProvider, mimirTenant) => {
      cluster.preferences.prometheusProvider = prometheusProvider;
      cluster.preferences.mimirTenant = mimirTenant;

      await getMetrics(cluster, "monitoring/services/prometheus-operated:9090", { query: "up" });

      expect(sent).toHaveLength(1);
      expect(Object.keys(sent[0].headers ?? {})).not.toContain("X-Scope-OrgID");
    });
  });
});

describe("a query to an external URL", () => {
  let sent: { url: string; method?: string; headers: Record<string, string>; body?: string }[];
  let getMetrics: GetMetrics;
  let cluster: Cluster;
  let getStoredSecret: Mock;

  const useUrl = (externalUrl: string, settings: { prefix?: string; externalAuth?: ExternalPrometheusAuth } = {}) => {
    cluster.preferences.prometheus = {
      namespace: "",
      service: "",
      port: 0,
      prefix: "",
      directUrl: "https://openshift.example.com",
      bearerToken: "some-token",
      externalUrl,
      ...settings,
    };
  };
  const query = () => getMetrics(cluster, "/services/:0", { query: "up" });

  beforeEach(() => {
    sent = [];

    const di = getDiForUnitTesting();

    getStoredSecret = vi.fn(async () => "s3cret");
    di.override(externalPrometheusSecretsInjectable, () => ({ get: getStoredSecret }) as never);
    di.override(k8sRequestInjectable, () => (async () => expect.fail("sent through the Kubernetes API")) as never);
    di.override(
      proxyFetchInjectable,
      () =>
        (async (url: string, { method, headers, body }: Omit<(typeof sent)[number], "url">) => {
          sent.push({ url, method, headers, body });

          return Response.json({});
        }) as never,
    );

    getMetrics = di.inject(getMetricsInjectable);
    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    cluster.preferences.prometheusProvider = { type: "mimir" };
  });

  it("names the tenant, and sends no token stored for OpenShift", async () => {
    cluster.preferences.mimirTenant = "team-a";
    useUrl("https://mimir.example.com/prometheus/");

    await query();

    expect(sent).toEqual([
      {
        url: "https://mimir.example.com/prometheus/api/v1/query_range",
        method: "POST",
        headers: {
          "X-Scope-OrgID": "team-a",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: "query=up",
      },
    ]);
  });

  it("leaves out the prefix stored for the service, as the URL holds the whole path", async () => {
    cluster.preferences.prometheusRequestMethod = "GET";
    cluster.preferences.prometheusProvider = { type: "operator" };
    useUrl("http://prometheus.example.com:9090/prometheus", { prefix: "/prometheus" });

    await query();

    expect(sent).toEqual([
      {
        url: "http://prometheus.example.com:9090/prometheus/api/v1/query_range?query=up",
        method: "GET",
        headers: {},
        body: undefined,
      },
    ]);
  });

  it.each([
    ["mimir.example.com", "is not a valid URL"],
    ["ftp://mimir.example.com", "Unsupported protocol"],
    ["https://user:secret@mimir.example.com", "must not contain a user name or a password"],
  ])("is not sent to %s", async (externalUrl, message) => {
    useUrl(externalUrl);

    await expect(query()).rejects.toThrow(message);
    expect(sent).toEqual([]);
  });

  it.each<[ExternalPrometheusAuth, string]>([
    [{ type: "bearer" }, "Bearer s3cret"],
    [{ type: "basic", username: "reader" }, `Basic ${Buffer.from("reader:s3cret").toString("base64")}`],
  ])("logs in with %o and the stored secret", async (externalAuth, authorization) => {
    cluster.preferences.mimirTenant = "team-a";
    useUrl("https://mimir.example.com/prometheus", { externalAuth });

    await query();

    expect(getStoredSecret).toHaveBeenCalledWith(cluster.id, "https://mimir.example.com/prometheus");
    expect(sent).toHaveLength(1);
    expect(sent[0].headers).toMatchObject({ Authorization: authorization, "X-Scope-OrgID": "team-a" });
  });

  it.each([
    ["none is stored for the URL", async () => undefined, "No token or password is stored"],
    [
      "the storage cannot be read",
      async () => Promise.reject(new Error("No secret store")),
      "Could not read the token or password",
    ],
  ])("is not sent without its secret, when %s", async (_, get, message) => {
    getStoredSecret.mockImplementation(get);
    useUrl("https://mimir.example.com", { externalAuth: { type: "bearer" } });

    // With the status, the route of the metrics does not retry it.
    await expect(query()).rejects.toMatchObject({
      message: expect.stringContaining(message),
      cause: { status: 401 },
    });
    expect(sent).toEqual([]);
  });

  it("carries no stored secret without authentication", async () => {
    useUrl("https://mimir.example.com");

    await query();

    expect(getStoredSecret).not.toHaveBeenCalled();
    expect(sent[0].headers).not.toHaveProperty("Authorization");
  });
});
