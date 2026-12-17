/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import thanosPrometheusProviderInjectable from "@freelensapp/prometheus/src/thanos-provider.injectable";
import { createContainer } from "@ogre-tools/injectable";

import type { PrometheusProvider } from "@freelensapp/prometheus";

const clusterMetricNames = [
  "memoryUsage",
  "workloadMemoryUsage",
  "memoryRequests",
  "memoryLimits",
  "memoryCapacity",
  "memoryAllocatableCapacity",
  "cpuUsage",
  "cpuRequests",
  "cpuLimits",
  "cpuCapacity",
  "cpuAllocatableCapacity",
  "podUsage",
  "podCapacity",
  "podAllocatableCapacity",
  "fsSize",
  "fsUsage",
];

// The queries the Thanos provider writes itself; the others come from the Helm provider.
const thanosMetricNames = ["memoryUsage", "workloadMemoryUsage", "cpuUsage", "fsSize", "fsUsage", "podUsage"];

describe("thanos prometheus provider, cluster category", () => {
  let thanos: PrometheusProvider;

  const queryOf = (opts: Record<string, string>, metricName: string): string => {
    const query = thanos.getQuery(opts, metricName);

    if (query === undefined) {
      throw new Error(`thanos has no query for ${metricName}`);
    }

    return query;
  };

  beforeEach(() => {
    const di = createContainer("thanos-provider-test");

    di.register(thanosPrometheusProviderInjectable);
    thanos = di.inject(thanosPrometheusProviderInjectable);
  });

  describe("given a list of node names", () => {
    const opts = { category: "cluster", nodes: "worker-1|worker-2", mountpoints: "/" };

    it.each(clusterMetricNames)("filters %s by the node or instance label", (metricName) => {
      const query = queryOf(opts, metricName);

      expect(query).toMatch(/(node|instance)=~"worker-1\|worker-2"/);
    });

    it.each(thanosMetricNames)("aggregates %s into a single series", (metricName) => {
      expect(queryOf(opts, metricName)).not.toMatch(/\bby\s*\(/);
    });
  });

  describe("given no node names", () => {
    const opts = { category: "cluster", mountpoints: "/" };

    it.each(clusterMetricNames)("does not filter %s by node at all", (metricName) => {
      const query = queryOf(opts, metricName);

      expect(query).not.toMatch(/(node|kubernetes_node|instance)=~/);
      expect(query).not.toContain("undefined");
    });

    it.each(clusterMetricNames)("produces a query with balanced braces for %s", (metricName) => {
      const query = queryOf(opts, metricName);

      expect(query.split("{").length).toBe(query.split("}").length);
      expect(query).not.toContain("{,");
      expect(query).not.toContain("{}");
    });

    it.each(thanosMetricNames)("aggregates %s into a single series", (metricName) => {
      expect(queryOf(opts, metricName)).not.toMatch(/\bby\s*\(/);
    });
  });

  it("keeps the mountpoint filter on the filesystem metrics", () => {
    const opts = { category: "cluster", mountpoints: "/" };

    expect(queryOf(opts, "fsSize")).toContain(`mountpoint=~"/"`);
    expect(queryOf(opts, "fsUsage")).toContain(`mountpoint=~"/"`);
  });
});
