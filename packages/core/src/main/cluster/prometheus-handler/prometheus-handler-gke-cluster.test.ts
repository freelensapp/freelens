/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { gkeClusterNameAnnotation, gmpFrontendImage } from "@freelensapp/prometheus";
import gkePrometheusProviderInjectable from "@freelensapp/prometheus/src/gke-provider.injectable";
import { runInAction } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import lensFetchInjectable from "../../fetch/lens-fetch.injectable";
import proxyFetchInjectable from "../../fetch/proxy-fetch.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import addMetricsRouteInjectable from "../../routes/metrics/add-metrics-route.injectable";
import loadProxyKubeconfigInjectable from "../load-proxy-kubeconfig.injectable";
import { addressDescriptionKeptMs, queryOptsLookupRetryMs, queryOptsLookupTimeoutMs } from "./prometheus-handler";

import type { Logger } from "@freelensapp/logger";

import type { V1Pod, V1Service } from "@kubernetes/client-node";

interface SentRequest {
  method: string;
  path: string;
  query: string;
}

const service = (namespace: string, name: string, annotations?: Record<string, string>): V1Service => ({
  metadata: { namespace, name, annotations },
  spec: { selector: { app: name }, ports: [{ name: "web", port: 9090 }] },
});

const pod = (namespace: string, app: string, nodeName?: string, image = `${gmpFrontendImage}:v0.15.3`): V1Pod => ({
  metadata: { namespace, name: `${app}-abc`, labels: { app } },
  spec: { nodeName, containers: [{ name: "frontend", image }] },
  status: { phase: nodeName ? "Running" : "Pending" },
});

const vector = (...metrics: Record<string, string>[]) => ({
  status: "success",
  data: { resultType: "vector", result: metrics.map((metric) => ({ metric, value: [0, "1"] })) },
});

const prod = { cluster_name: "prod", location: "europe-west1" };
const detectedFilter = 'cluster_name="prod",location="europe-west1"';
const lookupQuery = (node: string) =>
  `count by (cluster_name, location) (kubernetes_io:node_cpu_total_cores{node_name="${node}"})`;
const cpuCapacity = (filter?: string) =>
  `sum(kubernetes_io:node_cpu_total_cores{monitored_resource="k8s_node"${filter ? `,${filter}` : ""}})`;

describe("the GKE cluster of the metrics of Google Managed Prometheus", () => {
  let cluster: Cluster;
  let logger: Logger;
  let services: V1Service[];
  let pods: V1Pod[];
  let apiCalls: string[];
  let apiFailure: ((call: string) => Promise<void> | void) | undefined;
  let sent: SentRequest[];
  let answerLookup: (signal?: AbortSignal | null) => Promise<unknown>;
  let requestMetrics: () => Promise<{ response: Record<string, unknown> }>;

  const lookups = () => sent.filter(({ path }) => path.endsWith("/api/v1/query"));
  const metricsQueries = () => sent.filter(({ path }) => path.endsWith("/query_range")).map(({ query }) => query);

  /** Requests the metrics of a view, and gives the query that was sent for them. */
  const requestQuery = async () => {
    const before = metricsQueries().length;
    const { response } = await requestMetrics();

    expect(response).toHaveProperty("cpuCapacity.status", "success");
    expect(metricsQueries()).toHaveLength(before + 1);

    return metricsQueries().at(-1);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

    const di = getDiForUnitTesting();

    services = [service("gmp-public", "frontend")];
    pods = [pod("gmp-public", "frontend", "node-1")];
    apiCalls = [];
    apiFailure = undefined;
    sent = [];
    answerLookup = async () => vector(prod);
    logger = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), silly: vi.fn(), warn: vi.fn() } as unknown as Logger;

    const call = async <T>(name: string, answer: () => T): Promise<T> => {
      apiCalls.push(name);
      await apiFailure?.(name);

      return answer();
    };
    const client = {
      listNamespacedService: ({ namespace }: { namespace: string }) =>
        call(`list services ${namespace}`, () => ({
          items: services.filter(({ metadata }) => metadata?.namespace === namespace),
        })),
      readNamespacedService: ({ namespace, name }: { namespace: string; name: string }) =>
        call(`read service ${namespace}/${name}`, () => {
          const found = services.find(({ metadata }) => metadata?.namespace === namespace && metadata.name === name);

          if (!found) {
            throw Object.assign(new Error("HTTP-Code: 404"), { code: 404 });
          }

          return found;
        }),
      listNamespacedPod: ({ namespace, labelSelector }: { namespace: string; labelSelector?: string }) =>
        call(`list pods ${namespace}${labelSelector ? ` ${labelSelector}` : ""}`, () => ({
          items: pods.filter(
            ({ metadata }) =>
              metadata?.namespace === namespace && (!labelSelector || labelSelector === `app=${metadata.labels?.app}`),
          ),
        })),
    };

    di.override(loggerInjectionToken, () => logger);
    di.override(loadProxyKubeconfigInjectable, () => async () => ({ makeApiClient: () => client }) as never);
    const respond = async (url: string, init: RequestInit = {}) => {
      const { pathname, searchParams } = new URL(url, "https://127.0.0.1");
      const params = init.method === "POST" ? new URLSearchParams(String(init.body)) : searchParams;

      sent.push({ method: init.method ?? "", path: pathname, query: params.get("query") ?? "" });

      const answer = pathname.endsWith("/query")
        ? await answerLookup(init.signal)
        : { status: "success", data: { resultType: "matrix", result: [] } };

      return answer instanceof Response ? answer : Response.json(answer);
    };

    di.override(lensFetchInjectable, () => respond as never);
    di.override(proxyFetchInjectable, () => respond as never);
    runInAction(() => {
      di.register(gkePrometheusProviderInjectable);
      di.inject(userPreferencesStateInjectable).autoDetectPrometheus = true;
    });

    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    requestMetrics = () =>
      di.inject(addMetricsRouteInjectable).handler({
        cluster,
        payload: { cpuCapacity: { category: "cluster" } },
        query: new URLSearchParams({ start: "100", end: "200", step: "60" }),
      } as never) as never;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setAddress = (namespace: string, name: string, more: { prefix?: string; https?: boolean } = {}) => {
    cluster.preferences.prometheusProvider = { type: "gke" };
    cluster.preferences.prometheus = { namespace, service: name, port: 9090, prefix: "", ...more };
  };

  it("filters the queries on the name and the location found for the node of the frontend", async () => {
    await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));

    expect(lookups()).toEqual([
      {
        method: "POST",
        path: "/some-cluster-id/api/v1/namespaces/gmp-public/services/frontend:9090/proxy/api/v1/query",
        query: lookupQuery("node-1"),
      },
    ]);
  });

  it("escapes the name and the location in the queries", async () => {
    answerLookup = async () => vector({ cluster_name: 'a"b', location: "c\\d" });

    await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="a\\"b",location="c\\\\d"'));
  });

  it("filters on the annotation of the service alone, and looks up nothing", async () => {
    services = [service("gmp-public", "frontend", { [gkeClusterNameAnnotation]: "annotated" })];

    await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="annotated"'));
    expect(lookups()).toEqual([]);
  });

  it("filters on an annotation that is set after the name was found", async () => {
    await requestQuery();
    services = [service("gmp-public", "frontend", { [gkeClusterNameAnnotation]: "annotated" })];

    await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="annotated"'));
  });

  it("remembers what it found, also when the frontend moves to another node", async () => {
    await requestQuery();
    pods = [pod("gmp-public", "frontend", "node-2")];
    answerLookup = async () => vector();
    vi.setSystemTime(Date.now() + 24 * 60 * 60_000);

    await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
    expect(lookups()).toHaveLength(1);
  });

  it("shares one lookup between the requests made at the same time", async () => {
    await Promise.all([requestMetrics(), requestMetrics(), requestMetrics()]);

    expect(lookups()).toHaveLength(1);
    expect(metricsQueries()).toEqual(Array(3).fill(cpuCapacity(detectedFilter)));
  });

  it("looks up the name again for another service", async () => {
    await requestQuery();
    services = [service("monitoring", "gmp-frontend")];
    pods = [pod("monitoring", "gmp-frontend", "node-9")];
    answerLookup = async () => vector({ cluster_name: "other", location: "us-east1-b" });

    await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="other",location="us-east1-b"'));
    expect(lookups().map(({ query }) => query)).toEqual([lookupQuery("node-1"), lookupQuery("node-9")]);
  });

  describe.each<[string, () => Promise<unknown>]>([
    ["no series", async () => vector()],
    ["several series", async () => vector(prod, { ...prod, location: "us-east1" })],
    ["a series without the location", async () => vector({ cluster_name: "prod" })],
    ["a series without the name", async () => vector({ location: "europe-west1" })],
    ["a series with an empty name", async () => vector({ ...prod, cluster_name: "" })],
    ["an answer that is not a vector", async () => ({ status: "success", data: { resultType: "scalar", result: [] } })],
    ["an error of Prometheus", async () => ({ status: "error", errorType: "execution", error: "some-error" })],
    ["an empty answer", async () => null],
    ["a failed status", async () => new Response("denied", { status: 403 })],
    ["a refused connection", () => Promise.reject(new Error("connect ECONNREFUSED"))],
  ])("given the lookup gets %s", (_, answer) => {
    beforeEach(() => {
      answerLookup = answer;
    });

    it("requests the metrics without the filter", async () => {
      await expect(requestQuery()).resolves.toBe(cpuCapacity());
      expect(lookups()).toHaveLength(1);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it("waits before it looks up the name again, and then uses it", async () => {
      await requestQuery();
      answerLookup = async () => vector(prod);

      vi.setSystemTime(Date.now() + queryOptsLookupRetryMs - 1);
      await expect(requestQuery()).resolves.toBe(cpuCapacity());
      expect(lookups()).toHaveLength(1);

      vi.setSystemTime(Date.now() + 1);
      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
      expect(lookups()).toHaveLength(2);
    });
  });

  it("requests the metrics without the filter once the lookup takes too long, and does not wait for the next ones", async () => {
    let signal: AbortSignal | null | undefined;

    answerLookup = (lookupSignal) => {
      signal = lookupSignal;

      return new Promise(() => {});
    };

    const queries = Promise.all([requestMetrics(), requestMetrics()]);

    await vi.advanceTimersByTimeAsync(queryOptsLookupTimeoutMs - 1);
    expect(metricsQueries()).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    await queries;
    expect(metricsQueries()).toEqual([cpuCapacity(), cpuCapacity()]);
    expect(signal?.aborted).toBe(true);

    await expect(requestQuery()).resolves.toBe(cpuCapacity());
    expect(lookups()).toHaveLength(1);
  });

  it("looks up nothing while no pod of the frontend is on a node", async () => {
    pods = [pod("gmp-public", "frontend")];

    await expect(requestQuery()).resolves.toBe(cpuCapacity());
    expect(lookups()).toEqual([]);

    pods = [pod("gmp-public", "frontend", "node-1")];

    await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
  });

  describe("given Auto Detect and the stored settings of another service", () => {
    const store = (prefix: string) => {
      cluster.preferences.prometheus = {
        namespace: "vm",
        service: "vmselect",
        port: 8481,
        prefix,
        https: true,
        directUrl: "https://prometheus.example.com",
        bearerToken: "some-token",
      };
    };

    beforeEach(() => {
      store("/select/0/prometheus");
    });

    it("sends the lookup and the queries of the metrics without them", async () => {
      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));

      const path = "/some-cluster-id/api/v1/namespaces/gmp-public/services/frontend:9090/proxy/api/v1/query";

      expect(sent.map((request) => request.path)).toEqual([path, `${path}_range`]);
    });

    it("does not look up the name again when they change", async () => {
      await requestQuery();
      store("/select/7/prometheus");
      await requestQuery();

      expect(lookups()).toHaveLength(1);
    });
  });

  describe("given the address of the service set by the user", () => {
    beforeEach(() => {
      services = [service("some-team", "query")];
      pods = [pod("some-team", "other", "node-4"), pod("some-team", "query", "node-5", "example.com/my-frontend:1")];
      setAddress("some-team", "query");
    });

    it("finds the name from the pods of that service, in a namespace that is not searched", async () => {
      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));

      expect(lookups().map(({ query }) => query)).toEqual([lookupQuery("node-5")]);
      expect(apiCalls).toEqual(["read service some-team/query", "list pods some-team app=query"]);
    });

    it("filters on the annotation of the service alone", async () => {
      services = [service("some-team", "query", { [gkeClusterNameAnnotation]: "annotated" })];

      await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="annotated"'));
      expect(lookups()).toEqual([]);
    });

    it("notices an annotation set later, without reading the service for every request", async () => {
      await requestQuery();
      services = [service("some-team", "query", { [gkeClusterNameAnnotation]: "annotated" })];

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
      expect(apiCalls).toHaveLength(2);

      vi.setSystemTime(Date.now() + addressDescriptionKeptMs);
      await expect(requestQuery()).resolves.toBe(cpuCapacity('cluster_name="annotated"'));
    });

    it("finds the name from any pod of the namespace when the user may not read the service", async () => {
      apiFailure = (call) => {
        if (call.startsWith("read service")) {
          throw Object.assign(new Error("HTTP-Code: 403"), { code: 403 });
        }
      };

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
      expect(lookups().map(({ query }) => query)).toEqual([lookupQuery("node-4")]);
    });

    it.each([
      ["the service does not exist", () => (services = [])],
      [
        "the pods may not be listed",
        () => {
          apiFailure = (call) => {
            if (call.startsWith("list pods")) {
              throw Object.assign(new Error("HTTP-Code: 403"), { code: 403 });
            }
          };
        },
      ],
    ])("requests the metrics without the filter when %s, and waits before it tries again", async (_, fail) => {
      fail();

      await expect(requestQuery()).resolves.toBe(cpuCapacity());

      const calls = apiCalls.length;

      await expect(requestQuery()).resolves.toBe(cpuCapacity());
      expect(apiCalls).toHaveLength(calls);

      services = [service("some-team", "query")];
      apiFailure = undefined;
      vi.setSystemTime(Date.now() + queryOptsLookupRetryMs);

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
    });

    it("requests the metrics without the filter when the API server does not answer in time", async () => {
      apiFailure = () => new Promise(() => {});

      const query = requestQuery();

      await vi.advanceTimersByTimeAsync(queryOptsLookupTimeoutMs);
      await expect(query).resolves.toBe(cpuCapacity());
    });

    it("keeps the found name when a later read of the service fails", async () => {
      await requestQuery();
      services = [];
      vi.setSystemTime(Date.now() + addressDescriptionKeptMs);

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
      expect(lookups()).toHaveLength(1);
    });

    it("looks up the name again for another address", async () => {
      await requestQuery();
      services = [service("other-team", "query")];
      pods = [pod("other-team", "query", "node-6")];
      setAddress("other-team", "query");

      await requestQuery();
      expect(lookups().map(({ query }) => query)).toEqual([lookupQuery("node-5"), lookupQuery("node-6")]);
    });

    it("does not wait for the retry when the settings of the request change", async () => {
      answerLookup = async () => new Response("wrong scheme", { status: 400 });
      await expect(requestQuery()).resolves.toBe(cpuCapacity());

      answerLookup = async () => vector(prod);
      setAddress("some-team", "query", { https: true });

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));
    });

    it.each([
      ["POST", { https: false, prefix: "" }, "query:9090/proxy/api/v1/query"],
      ["GET", { https: false, prefix: "" }, "query:9090/proxy/api/v1/query"],
      ["POST", { https: true, prefix: "/prometheus" }, "https:query:9090/proxy/prometheus/api/v1/query"],
      ["GET", { https: true, prefix: "/prometheus" }, "https:query:9090/proxy/prometheus/api/v1/query"],
    ] as const)("looks up the name with %s and %j, as the metrics are requested", async (method, options, path) => {
      setAddress("some-team", "query", options);
      cluster.preferences.prometheusRequestMethod = method;

      await expect(requestQuery()).resolves.toBe(cpuCapacity(detectedFilter));

      const proxy = "/some-cluster-id/api/v1/namespaces/some-team/services/";

      expect(sent).toEqual([
        { method, path: `${proxy}${path}`, query: lookupQuery("node-5") },
        { method, path: `${proxy}${path}_range`, query: cpuCapacity(detectedFilter) },
      ]);
    });
  });
});
