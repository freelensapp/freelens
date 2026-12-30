/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import requestPodMetricsInNamespaceInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-pod-metrics-in-namespace.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import selectedMetricsTimeRangeInjectable from "../cluster/overview/selected-metrics-time-range.injectable";
import namespaceMetricsInjectable from "./metrics.injectable";

import type { Namespace } from "@freelensapp/kube-object";

describe("namespace-metrics injectable", () => {
  it("requests namespace pod metrics with the selected time range", () => {
    const di = getDiForUnitTesting();
    const requestPodMetricsInNamespace = vi.fn().mockResolvedValue({});
    const namespace = {
      getId: () => "namespace-id",
      getName: () => "namespace-name",
      getNs: () => "namespace-name",
    } as unknown as Namespace;

    di.override(requestPodMetricsInNamespaceInjectable, () => requestPodMetricsInNamespace);
    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          timestamps: {
            get: () => ({ start: 6000, end: 6100, range: 100 }),
          },
          value: {
            get: () => ({ duration: 100, customStart: undefined, customEnd: undefined }),
          },
        }) as never,
    );

    const metrics = di.inject(namespaceMetricsInjectable, { namespace });

    metrics.value.get();

    expect(requestPodMetricsInNamespace).toHaveBeenCalledWith("namespace-name", undefined, {
      start: 6000,
      end: 6100,
      range: 100,
      signal: expect.any(AbortSignal),
    });
  });
});
