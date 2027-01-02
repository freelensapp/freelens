/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { computed } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../../../common/cluster/cluster";
import { PrometheusServiceNotFoundError } from "../../../../../main/cluster/prometheus-handler/prometheus-handler";
import prometheusHandlerInjectable from "../../../../../main/cluster/prometheus-handler/prometheus-handler.injectable";
import { getDiForUnitTesting } from "../../../../../main/getDiForUnitTesting";
import k8sRequestInjectable from "../../../../../main/k8s-request.injectable";
import getPrometheusProviderByKindInjectable from "../../../../../main/prometheus/get-by-kind.injectable";
import requestPrometheusInjectable from "../../../../../main/request-prometheus.injectable";
import userPreferencesStateInjectable from "../../../../user-preferences/common/state.injectable";
import clustersStateInjectable from "../../../storage/common/state.injectable";
import checkMetricsStatusInjectable from "../check-metrics-status.injectable";
import metricsStatusListenerInjectable from "../metrics-status-listener.injectable";

import type { PrometheusProvider, PrometheusServiceLookup } from "@freelensapp/prometheus";

import type { DiContainer } from "@ogre-tools/injectable";

import type { PrometheusDetails } from "../../../../../main/cluster/prometheus-handler/prometheus-handler";
import type { PrometheusStatus } from "../../common/channel";

const withSeries = { status: "success", data: { resultType: "vector", result: [{ metric: {}, value: [0, "1"] }] } };
const withoutSeries = { status: "success", data: { resultType: "vector", result: [] } };
const httpError = (statusCode: number, error: string) => Object.assign(new Error("Failed"), { statusCode, error });

const provider = {
  kind: "operator",
  name: "Prometheus Operator",
  isConfigurable: true,
  getQuery: ({ nodes }: Record<string, string>, queryName: string) => ` ${queryName}{node=~"${nodes}"} `,
  getPrometheusService: async () => undefined,
} as unknown as PrometheusProvider;

const allQueries = ["memoryUsage", "workloadMemoryUsage", "memoryRequests"];

describe("check-metrics-status", () => {
  let di: DiContainer;
  let cluster: Cluster;
  let isAvailable: boolean;
  let details: PrometheusDetails;
  let getPrometheusDetails: () => Promise<PrometheusDetails>;
  let answers: Record<string, () => Promise<unknown>>;
  let queries: string[];
  let k8sAnswers: { nodes: () => Promise<unknown>; metricsServer: () => Promise<unknown> };
  let k8sPaths: string[];

  const check = () => di.inject(checkMetricsStatusInjectable)(cluster);
  const checkPrometheus = async (): Promise<PrometheusStatus> => {
    const status = await check();

    if (status.state !== "checked") {
      throw new Error(`The check ended as ${status.state}`);
    }

    return status.prometheus;
  };
  const notFound = (lookup: Partial<PrometheusServiceLookup>) => async () => {
    throw new PrometheusServiceNotFoundError(
      { namespaces: ["monitoring", "vm"], forbiddenNamespaces: new Set(), ...lookup } as PrometheusServiceLookup,
      [],
    );
  };

  beforeEach(() => {
    di = getDiForUnitTesting();
    isAvailable = true;
    queries = [];
    k8sPaths = [];
    details = { prometheusPath: "monitoring/services/prometheus-operated:9090", provider } as PrometheusDetails;
    getPrometheusDetails = async () => details;
    answers = Object.fromEntries(allQueries.map((name) => [name, async () => withSeries]));
    k8sAnswers = {
      nodes: async () => ({ items: [{ metadata: { name: "node-1" } }, { metadata: { name: "node-2" } }] }),
      metricsServer: async () => ({ items: [] }),
    };

    di.inject(userPreferencesStateInjectable).autoDetectPrometheus = true;
    di.override(getPrometheusProviderByKindInjectable, () => () => provider);
    di.override(prometheusHandlerInjectable, () => ({
      setupPrometheus: () => {},
      getPrometheusDetails: () => getPrometheusDetails(),
    }));
    di.override(
      requestPrometheusInjectable,
      () =>
        (async (_cluster: Cluster, _path: string, { params }: { params: URLSearchParams }) => {
          const query = params.get("query") ?? "";

          queries.push(query);

          return answers[query.split("{")[0]]();
        }) as never,
    );
    di.override(
      k8sRequestInjectable,
      () =>
        (async (_cluster: Cluster, path: string) => {
          k8sPaths.push(path);

          return path.startsWith("/apis/metrics.k8s.io") ? k8sAnswers.metricsServer() : k8sAnswers.nodes();
        }) as never,
    );

    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
    Object.defineProperty(cluster, "available", { value: computed(() => isAvailable) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("finds the metrics of all groups", async () => {
    expect(await check()).toEqual({
      state: "checked",
      prometheus: {
        state: "answered",
        source: {
          provider: "Prometheus Operator",
          address: "monitoring/prometheus-operated:9090",
          isAutoDetected: true,
        },
        withData: ["nodes", "containers", "requests"],
        withoutData: [],
        failure: undefined,
      },
      metricsServer: { state: "answered" },
    });
  });

  it("asks for the metrics of the nodes of the cluster only", async () => {
    await check();

    expect(queries.sort()).toEqual(allQueries.map((name) => `${name}{node=~"node-1|node-2"}`).sort());
  });

  it("asks without the nodes when they may not be listed", async () => {
    k8sAnswers.nodes = async () => Promise.reject(httpError(403, "forbidden"));

    expect(await checkPrometheus()).toMatchObject({ state: "answered", withoutData: [] });
    expect(queries).toContain('memoryUsage{node=~"undefined"}');
  });

  describe("without a reason to ask", () => {
    beforeEach(() => {
      getPrometheusDetails = vi.fn(getPrometheusDetails);
    });

    afterEach(() => {
      expect(getPrometheusDetails).not.toHaveBeenCalled();
      expect(queries).toEqual([]);
    });

    it("sends no request when fetching metrics is disabled", async () => {
      di.inject(userPreferencesStateInjectable).fetchMetrics = false;

      expect(await check()).toEqual({ state: "fetching-disabled" });
      expect(k8sPaths).toEqual([]);
    });

    it("sends no request to a cluster that is not connected, as that would connect it", async () => {
      isAvailable = false;

      expect(await check()).toEqual({ state: "disconnected" });
      expect(k8sPaths).toEqual([]);
    });

    it("does not look for Prometheus when auto-detection is off, and still asks Metrics Server", async () => {
      di.inject(userPreferencesStateInjectable).autoDetectPrometheus = false;

      expect(await check()).toEqual({
        state: "checked",
        prometheus: { state: "auto-detection-off" },
        metricsServer: { state: "answered" },
      });
    });
  });

  describe("the source", () => {
    const getSource = async () => {
      const status = await checkPrometheus();

      return status.state === "answered" ? status.source : undefined;
    };

    it("is not auto-detected for a chosen provider", async () => {
      cluster.preferences.prometheusProvider = { type: "operator" };

      expect(await getSource()).toMatchObject({ isAutoDetected: false });
    });

    it("leaves the scheme out of the address of a service with HTTPS", async () => {
      details = { ...details, prometheusPath: "openshift-monitoring/services/https:thanos-querier:9091" };

      expect(await getSource()).toMatchObject({ address: "openshift-monitoring/thanos-querier:9091" });
    });

    it("is the external URL when one is set", async () => {
      cluster.preferences.prometheusProvider = { type: "operator" };
      cluster.preferences.prometheus = { externalUrl: "https://mimir.example.com" } as never;

      expect(await getSource()).toMatchObject({ address: "https://mimir.example.com" });
    });
  });

  describe("when metrics are missing", () => {
    it("tells the groups without data", async () => {
      answers.memoryRequests = async () => withoutSeries;

      expect(await checkPrometheus()).toMatchObject({
        state: "answered",
        withData: ["nodes", "containers"],
        withoutData: ["requests"],
      });
    });

    it("counts a group that the provider has no query for as one without data", async () => {
      details = {
        ...details,
        provider: {
          ...provider,
          getQuery: (opts, name) => (name === "memoryRequests" ? undefined : provider.getQuery(opts, name)),
        } as PrometheusProvider,
      };

      expect(await checkPrometheus()).toMatchObject({ withoutData: ["requests"] });
    });

    it("gives the failure of some queries apart from the groups without data", async () => {
      answers.memoryRequests = async () => Promise.reject(httpError(422, "too many samples"));

      expect(await checkPrometheus()).toMatchObject({
        state: "answered",
        withData: ["nodes", "containers"],
        withoutData: [],
        failure: { httpStatus: 422, message: "too many samples" },
      });
    });
  });

  describe("when Prometheus does not work", () => {
    const answerAll = (answer: () => Promise<unknown>) => {
      answers = Object.fromEntries(allQueries.map((name) => [name, answer]));
    };

    it("gives the reason when all queries fail", async () => {
      answerAll(async () => Promise.reject(httpError(403, "services/proxy is forbidden")));

      expect(await checkPrometheus()).toMatchObject({
        state: "failed",
        source: { address: "monitoring/prometheus-operated:9090" },
        failure: { httpStatus: 403, message: "services/proxy is forbidden" },
      });
    });

    it.each([undefined, "<html>", { status: "error" }, { status: "success", data: {} }])(
      "does not take %j for an answer of Prometheus",
      async (answer) => {
        answerAll(async () => answer);

        expect(await checkPrometheus()).toMatchObject({
          state: "failed",
          failure: { message: "The answer is not from the API of Prometheus" },
        });
      },
    );

    it("ends when a query never does, as one that waits for the secret store", async () => {
      vi.useFakeTimers();
      answerAll(() => new Promise(() => {}));

      const status = checkPrometheus();

      await vi.advanceTimersByTimeAsync(15_000);

      expect(await status).toMatchObject({ state: "failed", failure: { message: "No answer in time" } });
    });

    it("ends when the search for the service never does", async () => {
      vi.useFakeTimers();
      getPrometheusDetails = () => new Promise(() => {});

      const status = checkPrometheus();

      await vi.advanceTimersByTimeAsync(20_000);

      expect(await status).toEqual({ state: "failed", failure: { message: "No answer in time" } });
    });

    it("tells where it looked for the service, and where it was not allowed to", async () => {
      getPrometheusDetails = notFound({ forbiddenNamespaces: new Set(["vm"]) });

      expect(await checkPrometheus()).toEqual({
        state: "not-found",
        provider: undefined,
        namespaces: ["monitoring", "vm"],
        forbiddenNamespaces: ["vm"],
      });
    });

    it("names the chosen provider whose service was not found", async () => {
      cluster.preferences.prometheusProvider = { type: "operator" };
      getPrometheusDetails = notFound({});

      expect(await checkPrometheus()).toMatchObject({ state: "not-found", provider: "Prometheus Operator" });
    });

    it("gives the reason when the services could not be listed, rather than that there are none", async () => {
      getPrometheusDetails = notFound({
        listingFailure: new Error("Failed to list", {
          cause: Object.assign(new Error("x"), { code: 500, body: "boom" }),
        }),
      });

      expect(await checkPrometheus()).toEqual({ state: "failed", failure: { httpStatus: 500, message: "boom" } });
    });
  });

  describe("Metrics Server", () => {
    const checkMetricsServer = async () => {
      const status = await check();

      return status.state === "checked" ? status.metricsServer : undefined;
    };

    it("is not installed when the API server does not know its API", async () => {
      k8sAnswers.metricsServer = async () => Promise.reject(httpError(404, "404 page not found"));

      expect(await checkMetricsServer()).toEqual({ state: "not-installed" });
    });

    it("gives the reason when it does not answer", async () => {
      k8sAnswers.metricsServer = async () => Promise.reject(httpError(503, "service unavailable"));

      expect(await checkMetricsServer()).toEqual({
        state: "failed",
        failure: { httpStatus: 503, message: "service unavailable" },
      });
    });
  });

  describe("the request of the renderer", () => {
    const request = (clusterId: string) => di.inject(metricsStatusListenerInjectable).handler(clusterId);

    it("is answered for a known cluster", async () => {
      di.inject(clustersStateInjectable).set(cluster.id, cluster);

      expect(await request(cluster.id)).toMatchObject({ state: "checked" });
    });

    it("is answered for a cluster that is gone", async () => {
      expect(await request("unknown")).toEqual({ state: "disconnected" });
    });
  });
});
