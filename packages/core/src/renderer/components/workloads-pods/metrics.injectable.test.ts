/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import requestPodMetricsInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-pod-metrics.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import selectedMetricsTimeRangeInjectable from "../cluster/overview/selected-metrics-time-range.injectable";
import podMetricsInjectable from "./metrics.injectable";

import type { Pod } from "@freelensapp/kube-object";

describe("pod-metrics injectable", () => {
  it("requests pod metrics with the selected time range", () => {
    const di = getDiForUnitTesting();
    const requestPodMetrics = vi.fn().mockResolvedValue({});
    const pod = {
      getId: () => "pod-id",
      getName: () => "pod-name",
      getNs: () => "pod-ns",
    } as unknown as Pod;

    di.override(requestPodMetricsInjectable, () => requestPodMetrics);
    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          timestamps: {
            get: () => ({ start: 100, end: 200, range: 100 }),
          },
          value: {
            get: () => ({ duration: 100, customStart: undefined, customEnd: undefined }),
          },
        }) as never,
    );

    const metrics = di.inject(podMetricsInjectable, { pod });

    metrics.value.get();

    expect(requestPodMetrics).toHaveBeenCalledWith([pod], "pod-ns", undefined, "pod, namespace", {
      start: 100,
      end: 200,
      range: 100,
      signal: expect.any(AbortSignal),
      metrics: ["cpuUsage", "memoryUsage", "fsUsage", "fsWrites", "fsReads", "networkReceive", "networkTransmit"],
    });
  });
});
