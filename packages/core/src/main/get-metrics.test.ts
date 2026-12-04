/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { azurePrometheusProviderKind } from "@freelensapp/prometheus";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Cluster } from "../common/cluster/cluster";
import proxyFetchInjectable from "./fetch/proxy-fetch.injectable";
import getMetricsInjectable from "./get-metrics.injectable";
import { getDiForUnitTesting } from "./getDiForUnitTesting";
import k8sRequestInjectable from "./k8s-request.injectable";
import azurePrometheusTokenProviderInjectable from "./prometheus/get-azure-prometheus-token.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ProxyFetch } from "./fetch/proxy-fetch.injectable";
import type { K8sRequest } from "./k8s-request.injectable";
import type { AzurePrometheusTokenProvider } from "./prometheus/get-azure-prometheus-token.injectable";

const amwUrl = "https://amw-demo-123.westeurope.prometheus.monitor.azure.com";

describe("getMetricsInjectable directUrl authentication", () => {
  let di: DiContainer;
  let proxyFetchMock: ReturnType<typeof vi.fn<ProxyFetch>>;
  let k8sRequestMock: ReturnType<typeof vi.fn<K8sRequest>>;
  let azureTokenProviderMock: {
    getToken: ReturnType<typeof vi.fn<AzurePrometheusTokenProvider["getToken"]>>;
    refreshToken: ReturnType<typeof vi.fn<AzurePrometheusTokenProvider["refreshToken"]>>;
    clearCluster: ReturnType<typeof vi.fn<AzurePrometheusTokenProvider["clearCluster"]>>;
  };

  beforeEach(() => {
    di = getDiForUnitTesting();
    proxyFetchMock = vi.fn();
    k8sRequestMock = vi.fn();
    azureTokenProviderMock = {
      getToken: vi.fn(),
      refreshToken: vi.fn(),
      clearCluster: vi.fn(),
    };

    di.override(proxyFetchInjectable, () => proxyFetchMock as unknown as ProxyFetch);
    di.override(k8sRequestInjectable, () => k8sRequestMock as unknown as K8sRequest);
    di.override(azurePrometheusTokenProviderInjectable, () => azureTokenProviderMock);
  });

  it("acquires an Entra ID token, ignores stale bearerToken, trims URL, and sets redirect: error", async () => {
    azureTokenProviderMock.getToken.mockResolvedValue("entra-tok-1");
    proxyFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ status: "success", data: { resultType: "matrix", result: [] } }), { status: 200 }),
    );

    const cluster = new Cluster({
      id: "aks-1",
      contextName: "aks-1",
      kubeConfigPath: "/fake/kubeconfig",
      preferences: {
        prometheusProvider: { type: azurePrometheusProviderKind },
        prometheus: {
          namespace: "",
          service: "",
          port: 0,
          prefix: "",
          directUrl: `  ${amwUrl}/  `,
          bearerToken: "stale-openshift-jwt",
        },
      },
    });

    const getMetrics = di.inject(getMetricsInjectable);
    const result = await getMetrics(cluster, "/services/:0", { query: "up", start: 1, end: 2, step: 60 });

    expect(result).toEqual({ status: "success", data: { resultType: "matrix", result: [] } });
    expect(azureTokenProviderMock.getToken).toHaveBeenCalledWith(cluster, amwUrl);
    expect(proxyFetchMock).toHaveBeenCalledWith(
      `${amwUrl}/api/v1/query_range`,
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: expect.objectContaining({ Authorization: "Bearer entra-tok-1" }),
      }),
    );
  });

  it("refreshes the Azure token once on HTTP 401 and attaches statusCode on non-2xx failure", async () => {
    azureTokenProviderMock.getToken.mockResolvedValueOnce("expired-tok");
    azureTokenProviderMock.refreshToken.mockResolvedValueOnce("fresh-tok");
    proxyFetchMock
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401, statusText: "Unauthorized" }))
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403, statusText: "Forbidden" }));

    const cluster = new Cluster({
      id: "aks-2",
      contextName: "aks-2",
      kubeConfigPath: "/fake/kubeconfig",
      preferences: {
        prometheusProvider: { type: azurePrometheusProviderKind },
        prometheus: { namespace: "", service: "", port: 0, prefix: "", directUrl: amwUrl },
      },
    });

    const getMetrics = di.inject(getMetricsInjectable);

    await expect(
      getMetrics(cluster, "/services/:0", { query: "up", start: 1, end: 2, step: 60 }),
    ).rejects.toMatchObject({
      statusCode: 403,
      error: "Forbidden",
    });

    expect(azureTokenProviderMock.refreshToken).toHaveBeenCalledWith(cluster, amwUrl, "expired-tok");
    expect(proxyFetchMock).toHaveBeenCalledTimes(2);
    expect(proxyFetchMock).toHaveBeenLastCalledWith(
      `${amwUrl}/api/v1/query_range`,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer fresh-tok" }),
      }),
    );
  });

  it("rejects untrusted or HTTP Azure directUrls before minting any token (statusCode 400)", async () => {
    const cluster = new Cluster({
      id: "aks-3",
      contextName: "aks-3",
      kubeConfigPath: "/fake/kubeconfig",
      preferences: {
        prometheusProvider: { type: azurePrometheusProviderKind },
        prometheus: { namespace: "", service: "", port: 0, prefix: "", directUrl: "https://evil.example.com" },
      },
    });

    const getMetrics = di.inject(getMetricsInjectable);

    await expect(
      getMetrics(cluster, "/services/:0", { query: "up", start: 1, end: 2, step: 60 }),
    ).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(azureTokenProviderMock.getToken).not.toHaveBeenCalled();
    expect(proxyFetchMock).not.toHaveBeenCalled();
  });

  it("ignores stale directUrl when provider is switched to operator and uses k8sRequest instead", async () => {
    k8sRequestMock.mockResolvedValue({ status: "success", data: { resultType: "matrix", result: [] } });

    const cluster = new Cluster({
      id: "aks-4",
      contextName: "aks-4",
      kubeConfigPath: "/fake/kubeconfig",
      preferences: {
        prometheusProvider: { type: "operator" },
        prometheus: {
          namespace: "monitoring",
          service: "prometheus-operated",
          port: 9090,
          prefix: "",
          directUrl: amwUrl,
        },
      },
    });

    const getMetrics = di.inject(getMetricsInjectable);

    await getMetrics(cluster, "monitoring/services/prometheus-operated:9090", {
      query: "up",
      start: 1,
      end: 2,
      step: 60,
    });

    expect(proxyFetchMock).not.toHaveBeenCalled();
    expect(k8sRequestMock).toHaveBeenCalledTimes(1);
  });
});
