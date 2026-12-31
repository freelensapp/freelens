/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import requestIngressMetricsInjectable from "../../../common/k8s-api/endpoints/metrics.api/request-ingress-metrics.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import selectedMetricsTimeRangeInjectable from "../cluster/overview/selected-metrics-time-range.injectable";
import ingressMetricsInjectable from "./metrics.injectable";

import type { Ingress } from "@freelensapp/kube-object";

describe("ingress-metrics injectable", () => {
  it("requests ingress metrics with the selected time range", () => {
    const di = getDiForUnitTesting();
    const requestIngressMetrics = vi.fn().mockResolvedValue({});
    const ingress = {
      getId: () => "ingress-id",
      getName: () => "ingress-name",
      getNs: () => "ingress-ns",
    } as unknown as Ingress;

    di.override(requestIngressMetricsInjectable, () => requestIngressMetrics);
    di.override(
      selectedMetricsTimeRangeInjectable,
      () =>
        ({
          timestamps: {
            get: () => ({ start: 1_700_000_000, end: 1_700_000_600, range: 600 }),
          },
          value: {
            get: () => ({ duration: 100, customStart: undefined, customEnd: undefined }),
          },
        }) as never,
    );

    const metrics = di.inject(ingressMetricsInjectable, {
      ingress,
    });

    metrics.value.get();

    expect(requestIngressMetrics).toHaveBeenCalledWith("ingress-name", "ingress-ns", {
      start: 1_700_000_000,
      end: 1_700_000_600,
      range: 600,
      signal: expect.any(AbortSignal),
    });
  });
});
