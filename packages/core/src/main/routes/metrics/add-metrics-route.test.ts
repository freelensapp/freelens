/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { EventEmitter } from "node:events";
import { loggerInjectionToken } from "@freelensapp/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../../../common/cluster/cluster";
import { ClusterMetadataKey } from "../../../common/cluster-types";
import userPreferencesStateInjectable from "../../../features/user-preferences/common/state.injectable";
import prometheusHandlerInjectable from "../../cluster/prometheus-handler/prometheus-handler.injectable";
import getMetricsInjectable, { metricsQueryTimeoutMs } from "../../get-metrics.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import addMetricsRouteInjectable from "./add-metrics-route.injectable";

import type { Logger } from "@freelensapp/logger";
import type { PrometheusProvider } from "@freelensapp/prometheus";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ClusterPrometheusHandler } from "../../cluster/prometheus-handler/prometheus-handler";

const proxyPath = "/api/v1/namespaces/monitoring/services/prometheus-operated:9090/proxy/api/v1/query_range";
const forbidden = JSON.stringify({
  kind: "Status",
  apiVersion: "v1",
  status: "Failure",
  message:
    'services "prometheus-operated:9090" is forbidden: User "system:serviceaccount:default:dev" cannot create resource "services/proxy" in API group "" in the namespace "monitoring"',
  reason: "Forbidden",
  code: 403,
});

// What k8sRequest throws for a status out of 2xx: it has read the body, keeps it in the message and in `error`, and
// gives the response, with its body used, as the cause.
async function requestError(status: number, body: string) {
  const response = new Response(body, { status });

  await response.text();

  return Object.assign(
    new Error(`Failed to POST ${proxyPath} for clusterId=some-cluster-id: ${body}`, { cause: response }),
    {
      statusCode: status,
      error: body,
    },
  );
}

const provider = {
  kind: "operator",
  name: "Prometheus Operator",
  isConfigurable: true,
  getQuery: () => "up",
  getPrometheusService: async () => undefined,
} as unknown as PrometheusProvider;

describe("the metrics route", () => {
  let di: DiContainer;
  let logger: Logger;
  let cluster: Cluster;
  let getPrometheusDetails: ClusterPrometheusHandler["getPrometheusDetails"];
  let getMetrics: (...args: unknown[]) => Promise<unknown>;

  const request = () =>
    di.inject(addMetricsRouteInjectable).handler({ cluster, payload: "up", query: new URLSearchParams() } as never);

  beforeEach(() => {
    di = getDiForUnitTesting();
    logger = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), silly: vi.fn(), warn: vi.fn() } as unknown as Logger;
    getPrometheusDetails = async () => ({ prometheusPath: "monitoring/services/prometheus-operated:9090", provider });
    getMetrics = async () => ({});

    di.override(loggerInjectionToken, () => logger);
    di.override(prometheusHandlerInjectable, () => ({
      setupPrometheus: () => {},
      getPrometheusDetails: () => getPrometheusDetails(),
    }));
    di.override(
      getMetricsInjectable,
      () =>
        (...args) =>
          getMetrics(...args),
    );

    cluster = new Cluster({ contextName: "some-context", id: "some-cluster-id", kubeConfigPath: "/some/kubeconfig" });
  });

  describe("when fetching metrics is disabled", () => {
    beforeEach(() => {
      getPrometheusDetails = vi.fn(getPrometheusDetails);
      getMetrics = vi.fn(getMetrics);
      di.inject(userPreferencesStateInjectable).fetchMetrics = false;
    });

    it("neither looks for Prometheus nor queries it", async () => {
      expect(await request()).toEqual({ response: {} });

      expect(getPrometheusDetails).not.toHaveBeenCalled();
      expect(getMetrics).not.toHaveBeenCalled();
    });

    it("does not record Prometheus as unavailable", async () => {
      await request();

      expect(cluster.metadata[ClusterMetadataKey.PROMETHEUS]).toBeUndefined();
    });

    it("queries Prometheus for a cluster that enables it", async () => {
      cluster.preferences.fetchMetrics = true;

      await request();

      expect(getMetrics).toHaveBeenCalledOnce();
    });
  });

  it("queries nothing for a cluster that disables fetching metrics", async () => {
    getMetrics = vi.fn(getMetrics);
    cluster.preferences.fetchMetrics = false;

    await request();

    expect(getMetrics).not.toHaveBeenCalled();
  });

  it("logs why the API server refused a query through the proxy of the service", async () => {
    getMetrics = async () => {
      throw await requestError(403, forbidden);
    };

    await request();

    expect(logger.warn).toHaveBeenCalledWith(
      "[METRICS-ROUTE]: failed to get metrics for clusterId=some-cluster-id: Error: Metrics not available",
      { query: "up", status: 403, response: forbidden },
    );
  });

  it("logs the response of a query that Prometheus rejects through the proxy of the service", async () => {
    const rejected = JSON.stringify({ status: "error", errorType: "bad_data", error: 'invalid parameter "query"' });

    getMetrics = async () => {
      throw await requestError(422, rejected);
    };

    await request();

    expect(logger.warn).toHaveBeenCalledWith("[METRICS-ROUTE]: query failed for clusterId=some-cluster-id", {
      query: "up",
      status: 422,
      response: rejected,
    });
  });

  it("passes on to Prometheus only the parameters of a range query", async () => {
    const sentParams: unknown[] = [];

    getMetrics = async (...args: unknown[]) => {
      sentParams.push(args[2]);

      return {};
    };

    await di.inject(addMetricsRouteInjectable).handler({
      cluster,
      payload: "up",
      query: new URLSearchParams({ start: "100", end: "200", step: "60", kubernetes_namespace: "default" }),
    } as never);

    expect(sentParams).toEqual([{ query: "up", start: "100", end: "200", step: "60" }]);
  });

  it.each([
    ["one query", "up"],
    ["several queries", ["up", "down"]],
    ["the queries of a view", { cpuUsage: { category: "cluster" } }],
  ])("sends %s under the path that the provider found with the service", async (_, payload) => {
    const prefixes = new Set<unknown>();

    getPrometheusDetails = async () => ({
      prometheusPath: "monitoring/services/vmselect-stack:8481",
      provider,
      prefix: "/select/0/prometheus",
    });
    getMetrics = async (...args: unknown[]) => {
      prefixes.add(args[4]);

      return {};
    };

    await di.inject(addMetricsRouteInjectable).handler({ cluster, payload, query: new URLSearchParams() } as never);

    expect([...prefixes]).toEqual(["/select/0/prometheus"]);
  });

  describe("given a provider that has no query for some names", () => {
    let sentQueries: string[];

    beforeEach(() => {
      sentQueries = [];

      const partialProvider = {
        ...provider,
        getQuery: (opts: Record<string, string>, queryName: string) =>
          queryName === "unsupported" ? undefined : `${queryName}{cluster="${opts.clusterName ?? ""}"}`,
      } as PrometheusProvider;

      getPrometheusDetails = async () => ({
        prometheusPath: "gmp-public/services/frontend:9090",
        provider: partialProvider,
        queryOpts: { clusterName: "prod" },
      });
      getMetrics = async (...args: unknown[]) => {
        const { query } = args[2] as { query: string };

        sentQueries.push(query);

        return { status: "success", data: { resultType: "matrix", result: [{ metric: {}, values: [[1, query]] }] } };
      };
    });

    const requestNamed = () =>
      di.inject(addMetricsRouteInjectable).handler({
        cluster,
        payload: { cpuUsage: { category: "cluster" }, unsupported: { category: "cluster" } },
        query: new URLSearchParams(),
      } as never);

    it("sends only the queries the provider has, with the options of the service", async () => {
      await requestNamed();

      expect(sentQueries).toEqual(['cpuUsage{cluster="prod"}']);
    });

    it("answers the other names with an empty result", async () => {
      const { response } = (await requestNamed()) as { response: Record<string, unknown> };

      expect(response).toEqual({
        cpuUsage: {
          status: "success",
          data: { resultType: "matrix", result: [{ metric: {}, values: [[1, 'cpuUsage{cluster="prod"}']] }] },
        },
        unsupported: { status: "success", data: { resultType: "matrix", result: [] } },
      });
    });
  });

  describe("given a view whose queries Prometheus partly rejects", () => {
    const rejected = JSON.stringify({ status: "error", errorType: "execution", error: "some-execution-error" });
    const result = (query: string) => ({
      status: "success",
      data: { resultType: "matrix", result: [{ metric: {}, values: [[1, query]] }] },
    });

    beforeEach(() => {
      getPrometheusDetails = async () => ({
        prometheusPath: "monitoring/services/prometheus-operated:9090",
        provider: { ...provider, getQuery: (_opts: unknown, queryName: string) => queryName } as PrometheusProvider,
      });
    });

    const requestNamed = (...names: string[]) =>
      di.inject(addMetricsRouteInjectable).handler({
        cluster,
        payload: Object.fromEntries(names.map((name) => [name, { category: "nodes" }])),
        query: new URLSearchParams(),
      } as never) as Promise<{ response: Record<string, unknown> }>;

    it("answers the others, and the rejected ones with an empty result", async () => {
      getMetrics = async (...args: unknown[]) => {
        const { query } = args[2] as { query: string };

        if (query === "workloadMemoryUsage") {
          throw await requestError(422, rejected);
        }

        return result(query);
      };

      const { response } = await requestNamed("fsUsage", "workloadMemoryUsage", "fsSize");

      expect(response).toEqual({
        fsUsage: result("fsUsage"),
        workloadMemoryUsage: { status: "success", data: { resultType: "matrix", result: [] } },
        fsSize: result("fsSize"),
      });
      expect(cluster.metadata.prometheus).toMatchObject({ success: true });
      expect(logger.warn).toHaveBeenCalledWith("[METRICS-ROUTE]: query failed for clusterId=some-cluster-id", {
        query: "workloadMemoryUsage",
        status: 422,
        response: rejected,
      });
    });

    it("answers with no metrics when every query fails", async () => {
      getMetrics = async () => {
        throw await requestError(403, forbidden);
      };

      const { response } = await requestNamed("fsUsage", "fsSize");

      expect(response).toEqual({});
      expect(cluster.metadata.prometheus).toMatchObject({ success: false });
      expect(logger.warn).toHaveBeenCalledTimes(1);
    });
  });

  describe("given a query that fails", () => {
    let attempts: number;

    beforeEach(() => {
      attempts = 0;
      // Only what the retries wait with and what the attempts are timed with: Response bodies are read with the others.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const failWith = (status: number, body: string, { after = 0 }: { after?: number } = {}) => {
      getMetrics = async () => {
        attempts += 1;
        vi.setSystemTime(Date.now() + after);

        throw await requestError(status, body);
      };
    };

    const settle = async () => {
      const response = request();

      await vi.runAllTimersAsync();

      return response;
    };

    it("does not run it again when the proxy of the API server cut it", async () => {
      failWith(
        504,
        JSON.stringify({
          kind: "Status",
          apiVersion: "v1",
          status: "Failure",
          message: "Timeout: request did not complete within the allotted timeout",
          reason: "Timeout",
          code: 504,
        }),
        { after: 60_000 },
      );

      await settle();

      expect(attempts).toBe(1);
    });

    it("does not run it again on a fast 504", async () => {
      failWith(504, "Gateway Timeout");

      await settle();

      expect(attempts).toBe(1);
    });

    it("does not run it again when Prometheus answers that it timed out", async () => {
      failWith(
        503,
        JSON.stringify({ status: "error", errorType: "timeout", error: "query timed out in expression evaluation" }),
      );

      await settle();

      expect(attempts).toBe(1);
    });

    it("does not run it again when it failed after a long attempt", async () => {
      failWith(503, "Service Unavailable", { after: 30_000 });

      await settle();

      expect(attempts).toBe(1);
    });

    it("does not run it again when the request timed out on the way", async () => {
      getMetrics = async () => {
        attempts += 1;

        throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
      };

      await settle();

      expect(attempts).toBe(1);
    });

    it("does not run it again when getMetrics gave it up at its bound, and logs that it timed out", async () => {
      // What the fetch of getMetrics rejects with when the bound aborts it: the reason of the timeout.
      const reason = "Operation timed out: timeout 2m30s";

      getMetrics = async () => {
        attempts += 1;
        vi.setSystemTime(Date.now() + metricsQueryTimeoutMs);

        throw reason;
      };

      await settle();

      expect(attempts).toBe(1);
      expect(logger.warn).toHaveBeenCalledWith(
        "[METRICS-ROUTE]: failed to get metrics for clusterId=some-cluster-id: Error: Metrics not available",
        { query: "up", message: reason },
      );
    });

    it("runs it again on a fast 5xx, and answers with the result of the attempt that succeeds", async () => {
      const result = { status: "success", data: { resultType: "matrix", result: [] } };

      getMetrics = async () => {
        attempts += 1;

        if (attempts < 3) {
          throw await requestError(503, "Service Unavailable");
        }

        return result;
      };

      const { response } = (await settle()) as { response: unknown };

      expect(attempts).toBe(3);
      expect(response).toEqual(result);
    });

    it("runs it again at most five times in all on a fast 5xx", async () => {
      failWith(502, "Bad Gateway");

      await settle();

      expect(attempts).toBe(5);
    });

    it("does not run it again on a 4xx", async () => {
      failWith(403, forbidden);

      await settle();

      expect(attempts).toBe(1);
    });
  });

  describe("given a renderer that drops the request while the query runs", () => {
    let response: EventEmitter & { writableEnded: boolean };
    let signals: (AbortSignal | undefined)[];

    beforeEach(() => {
      response = Object.assign(new EventEmitter(), { writableEnded: false });
      signals = [];
      getMetrics = (...args: unknown[]) => {
        const signal = args[3] as AbortSignal | undefined;

        signals.push(signal);

        return new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")));
        });
      };
    });

    const requestDropped = async () => {
      const handled = di
        .inject(addMetricsRouteInjectable)
        .handler({ cluster, payload: "up", query: new URLSearchParams(), raw: { res: response } } as never);

      await vi.waitFor(() => expect(signals).toHaveLength(1));
      response.emit("close");

      return handled;
    };

    it("cancels the request to Prometheus", async () => {
      await requestDropped();

      expect(signals[0]?.aborted).toBe(true);
    });

    it("does not run the query again", async () => {
      await requestDropped();

      expect(signals).toHaveLength(1);
    });

    it("neither logs a failure nor takes Prometheus to be unavailable", async () => {
      await requestDropped();

      expect(logger.warn).not.toHaveBeenCalled();
      expect(cluster.metadata.prometheus).toBeUndefined();
    });

    it("sends no query when the request is dropped before its first attempt", async () => {
      let detected: (details: Awaited<ReturnType<typeof getPrometheusDetails>>) => void = () => {};

      getPrometheusDetails = () => new Promise((resolve) => (detected = resolve));
      getMetrics = async (...args: unknown[]) => {
        signals.push(args[3] as AbortSignal | undefined);

        return {};
      };

      for (const payload of ["up", ["up"], { cpuUsage: {} }]) {
        const handled = di
          .inject(addMetricsRouteInjectable)
          .handler({ cluster, payload, query: new URLSearchParams(), raw: { res: response } } as never);

        response.emit("close");
        detected({ prometheusPath: "monitoring/services/prometheus-operated:9090", provider });

        await expect(handled).resolves.toEqual({ response: {} });
      }

      expect(signals).toHaveLength(0);
      expect(logger.warn).not.toHaveBeenCalled();
      expect(cluster.metadata.prometheus).toBeUndefined();
    });

    it("does not cancel anything when the response closes after it was written", async () => {
      getMetrics = async (...args: unknown[]) => {
        signals.push(args[3] as AbortSignal | undefined);

        return {};
      };

      await di
        .inject(addMetricsRouteInjectable)
        .handler({ cluster, payload: "up", query: new URLSearchParams(), raw: { res: response } } as never);
      response.writableEnded = true;
      response.emit("close");

      expect(signals[0]?.aborted).toBe(false);
    });
  });

  it("logs no details of the providers when no Prometheus service was found", async () => {
    getPrometheusDetails = async () => {
      throw new Error("No Prometheus service found", {
        cause: [
          new Error('Failed to find Prometheus provider for "Prometheus Operator"', {
            cause: new Error("Failed to list services in all namespaces: services is forbidden"),
          }),
          new Error('Failed to find Prometheus provider for "Lens"', {
            cause: new Error("No service found from any namespace"),
          }),
        ],
      });
    };

    await request();

    expect(logger.warn).toHaveBeenCalledWith(
      "[METRICS-ROUTE]: failed to get metrics for clusterId=some-cluster-id: Error: No Prometheus service found",
    );
  });
});
