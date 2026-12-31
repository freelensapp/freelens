/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getHelmLikeQueryFor } from "@freelensapp/prometheus/src/helm-provider.injectable";
import { getLensLikeQueryFor } from "@freelensapp/prometheus/src/lens-provider.injectable";
import { getOperatorLikeQueryFor } from "@freelensapp/prometheus/src/operator-provider.injectable";
import { getStacklightLikeQueryFor } from "@freelensapp/prometheus/src/stacklight-provider.injectable";
import { describe, expect, it } from "vitest";

import type { GetPrometheusQuery } from "@freelensapp/prometheus/src/provider";

const queryBuilders: [string, (opts: { rateAccuracy: string }) => GetPrometheusQuery][] = [
  ["lens", getLensLikeQueryFor],
  ["helm", getHelmLikeQueryFor],
  ["operator", getOperatorLikeQueryFor],
  ["stacklight", getStacklightLikeQueryFor],
];

const podOpts = {
  category: "pods",
  pods: "test-pod",
  container: "istio-proxy",
  namespace: "default",
  selector: "pod, container, namespace",
};

describe("pod container resource queries", () => {
  it.each(queryBuilders)(
    "%s reads requests and limits of an init container from the init container series",
    (_, getQueryFor) => {
      const getQuery = getQueryFor({ rateAccuracy: "1m" });
      const opts = { ...podOpts, containerType: "initContainers" };

      expect(getQuery(opts, "cpuRequests")).toContain("kube_pod_init_container_resource_requests");
      expect(getQuery(opts, "cpuLimits")).toContain("kube_pod_init_container_resource_limits");
      expect(getQuery(opts, "memoryRequests")).toContain("kube_pod_init_container_resource_requests");
      expect(getQuery(opts, "memoryLimits")).toContain("kube_pod_init_container_resource_limits");
      expect(getQuery(opts, "cpuRequests")).not.toContain("kube_pod_container_resource_requests{");
    },
  );

  it.each(queryBuilders)(
    "%s keeps reading requests and limits of a regular container from the container series",
    (_, getQueryFor) => {
      const getQuery = getQueryFor({ rateAccuracy: "1m" });

      for (const opts of [podOpts, { ...podOpts, containerType: "containers" }]) {
        expect(getQuery(opts, "cpuRequests")).toContain("kube_pod_container_resource_requests{");
        expect(getQuery(opts, "cpuLimits")).toContain("kube_pod_container_resource_limits{");
        expect(getQuery(opts, "memoryRequests")).toContain("kube_pod_container_resource_requests{");
        expect(getQuery(opts, "memoryLimits")).toContain("kube_pod_container_resource_limits{");
      }
    },
  );
});
