/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../common/cluster/cluster";
import lensFetchInjectable from "./fetch/lens-fetch.injectable";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import getMetricsInjectable, { metricsQueryTimeoutMs } from "./get-metrics.injectable";
import { getDiForUnitTesting } from "./getDiForUnitTesting";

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
