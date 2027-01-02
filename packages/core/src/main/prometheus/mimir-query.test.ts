/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  filterMimirQuery,
  getMimirQuery,
  mimirFilterLabelOpt,
  mimirFilterValueOpt,
} from "@freelensapp/prometheus/src/mimir-query";
import { describe, expect, it } from "vitest";

const opts = {
  mountpoints: "/",
  namespace: "shop",
  pods: "web-.*",
  selector: "pod, namespace",
  pvc: "data",
  ingress: "web",
};
const filter = { [mimirFilterLabelOpt]: "cluster_name", [mimirFilterValueOpt]: 'prod"\\east\n' };

describe("Mimir query filtering", () => {
  const queries = {
    cluster: [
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
    ],
    nodes: [
      "memoryUsage",
      "workloadMemoryUsage",
      "memoryCapacity",
      "memoryAllocatableCapacity",
      "cpuUsage",
      "cpuCapacity",
      "cpuAllocatableCapacity",
      "fsSize",
      "fsUsage",
    ],
    pods: [
      "cpuUsage",
      "cpuRequests",
      "cpuLimits",
      "memoryUsage",
      "memoryRequests",
      "memoryLimits",
      "fsUsage",
      "fsWrites",
      "fsReads",
      "networkReceive",
      "networkTransmit",
    ],
    pvc: ["diskUsage", "diskCapacity"],
    ingress: ["bytesSentSuccess", "bytesSentFailure", "requestDurationSeconds", "responseDurationSeconds"],
  };

  for (const [category, names] of Object.entries(queries)) {
    it.each(names)(`filters every selector for ${category}/%s`, (name) => {
      const raw = getMimirQuery({ ...opts, category }, name)!;
      const scoped = getMimirQuery({ ...opts, ...filter, category }, name)!;
      const count = (text: string) => (text.match(/cluster_name="prod/g) ?? []).length;
      const code = raw.replace(/"(?:\\.|[^"\\])*"/g, '""');
      const expectedSelectors =
        (code.match(/\b(?:node|container|kube|kubelet|nginx)_[a-zA-Z0-9_]+/g) ?? []).length +
        (code.match(/\{\s*__name__\s*[!=~]/g) ?? []).length;

      expect(count(scoped)).toBe(expectedSelectors);
      expect(expectedSelectors).toBeGreaterThan(0);
      expect(
        scoped
          .replaceAll(`cluster_name=${JSON.stringify(filter[mimirFilterValueOpt])},`, "")
          .replaceAll(`{cluster_name=${JSON.stringify(filter[mimirFilterValueOpt])}}`, ""),
      ).toBe(raw);
    });
  }

  it.each(["cpuRequests", "cpuLimits", "memoryRequests", "memoryLimits"])("filters pods/%s of a sidecar", (name) => {
    const sidecar = { ...opts, ...filter, category: "pods", containerType: "initContainers" };

    expect(getMimirQuery(sidecar, name)!.match(/cluster_name=/g)).toHaveLength(1);
  });

  it("filters both sides of a join and the name-only selector", () => {
    expect(
      getMimirQuery({ ...opts, ...filter, category: "cluster" }, "cpuRequests")!.match(/cluster_name=/g),
    ).toHaveLength(2);
    expect(getMimirQuery({ ...opts, ...filter, category: "cluster" }, "podUsage")).toContain('{cluster_name="prod');
  });

  it("rejects invalid labels and unexpected new metric names", () => {
    expect(() => filterMimirQuery("sum(node_cpu_seconds_total)", 'cluster"}', "prod")).toThrow();
    expect(() => filterMimirQuery("sum(node_new_metric)", "cluster", "prod")).toThrow();
    expect(() => filterMimirQuery("sum(custom_metric)", "cluster", "prod")).toThrow();
    expect(() => filterMimirQuery('sum({job="test"})', "cluster", "prod")).toThrow();
    expect(() => filterMimirQuery("sum(node_cpu_seconds_total)", "__name__", "prod")).toThrow();
  });

  it("rejects a filter without a value", () => {
    expect(() => getMimirQuery({ ...opts, category: "cluster", [mimirFilterLabelOpt]: "cluster" }, "cpuUsage")).toThrow(
      "Invalid Mimir cluster label filter",
    );
  });
});
