/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import requestMetricsInjectable from "./request-metrics.injectable";
import requestPodMetricsInjectable from "./request-pod-metrics.injectable";

import type { Container, ContainerWithType, Pod } from "@freelensapp/kube-object";

describe("requestPodMetricsInjectable", () => {
  const instantiateRequestPodMetrics = () => {
    const requestMetrics = vi.fn().mockResolvedValue({});
    const requestPodMetrics = requestPodMetricsInjectable.instantiate({
      inject: (injectable: unknown) => {
        if (injectable === requestMetricsInjectable) {
          return requestMetrics;
        }

        throw new Error(`Unexpected injectable: ${String(injectable)}`);
      },
    } as never);

    return { requestMetrics, requestPodMetrics };
  };

  const pod = { getName: () => "pod-name" } as unknown as Pod;

  it("passes the type of an init container, so providers read the init container resource series", async () => {
    const { requestMetrics, requestPodMetrics } = instantiateRequestPodMetrics();
    const sidecar = { name: "istio-proxy", type: "initContainers", restartPolicy: "Always" } as ContainerWithType;

    await requestPodMetrics([pod], "pod-ns", sidecar, "pod, container, namespace");

    expect(requestMetrics).toHaveBeenCalledWith(
      expect.objectContaining({
        cpuRequests: expect.objectContaining({ container: "istio-proxy", containerType: "initContainers" }),
        memoryLimits: expect.objectContaining({ container: "istio-proxy", containerType: "initContainers" }),
      }),
      expect.anything(),
    );
  });

  it("passes the type of a regular container", async () => {
    const { requestMetrics, requestPodMetrics } = instantiateRequestPodMetrics();
    const container = { name: "main", type: "containers" } as ContainerWithType;

    await requestPodMetrics([pod], "pod-ns", container, "pod, container, namespace");

    expect(requestMetrics).toHaveBeenCalledWith(
      expect.objectContaining({
        cpuRequests: expect.objectContaining({ container: "main", containerType: "containers" }),
      }),
      expect.anything(),
    );
  });

  it("sets no container type for a container without one", async () => {
    const { requestMetrics, requestPodMetrics } = instantiateRequestPodMetrics();
    const container = { name: "main" } as Container;

    await requestPodMetrics([pod], "pod-ns", container, "pod, container, namespace");

    expect(requestMetrics).toHaveBeenCalledWith(
      expect.objectContaining({
        cpuRequests: expect.objectContaining({ container: "main" }),
      }),
      expect.anything(),
    );
    expect(requestMetrics.mock.calls[0][0].cpuRequests).not.toHaveProperty("containerType");
  });
});
