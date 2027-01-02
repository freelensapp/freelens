/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node, Pod } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { getMetricsServerLastPoints } from "./metrics-server-last-points";

import type { NodeStatus, PodStatus } from "@freelensapp/kube-object";

const Mi = 1024 ** 2;
const Gi = 1024 ** 3;

const node = (name: string, status?: NodeStatus) =>
  new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: { name, uid: name, resourceVersion: "1", selfLink: `/api/v1/nodes/${name}` },
    status,
  });

const pod = (name: string, phase: string, resources?: object) =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name,
      namespace: "default",
      uid: name,
      resourceVersion: "1",
      selfLink: `/api/v1/namespaces/default/pods/${name}`,
    },
    spec: { containers: [{ name: "main", image: "some-image", resources }] },
    status: { phase } as PodStatus,
  } as never);

const nodes = [
  node("node-1", {
    capacity: { cpu: "4", memory: "8Gi", pods: "110" },
    allocatable: { cpu: "3500m", memory: "7Gi", pods: "100" },
  } as NodeStatus),
  node("node-2", {
    capacity: { cpu: "2", memory: "4Gi", pods: "32" },
    allocatable: { cpu: "2", memory: "3Gi", pods: "30" },
  } as NodeStatus),
];

const nodeStoreWith = (usages: Record<string, { cpu: number; memory: number }>) => ({
  getNodeKubeMetrics: (node: Node) => usages[node.getName()] ?? { cpu: NaN, memory: NaN },
});

const podStoreWith = (podsByNode: Record<string, Pod[]>) => ({
  getPodsByNode: (name: string) => podsByNode[name] ?? [],
});

const usages = { "node-1": { cpu: 1, memory: 2 * Gi }, "node-2": { cpu: 0.25, memory: Gi } };

describe("getMetricsServerLastPoints", () => {
  it("sums the usage and the capacity of the nodes, and the requests and limits of their pods", () => {
    const resources = { requests: { cpu: "100m", memory: "64Mi" }, limits: { cpu: "1", memory: "128Mi" } };
    const podStore = podStoreWith({
      "node-1": [pod("a", "Running", resources), pod("without-resources", "Running")],
      "node-2": [pod("b", "Running", resources)],
    });

    expect(getMetricsServerLastPoints(nodes, nodeStoreWith(usages), podStore)).toEqual({
      cpuUsage: 1.25,
      cpuCapacity: 6,
      cpuAllocatableCapacity: 5.5,
      cpuRequests: 0.2,
      cpuLimits: 2,
      memoryUsage: 3 * Gi,
      memoryCapacity: 12 * Gi,
      memoryAllocatableCapacity: 10 * Gi,
      memoryRequests: 128 * Mi,
      memoryLimits: 256 * Mi,
      podUsage: 3,
      podCapacity: 142,
      podAllocatableCapacity: 130,
    });
  });

  it("leaves out pods that ended, and counts only the running ones", () => {
    const resources = { requests: { cpu: "1" } };
    const podStore = podStoreWith({
      "node-1": [
        pod("running", "Running", resources),
        pod("pending", "Pending", resources),
        pod("succeeded", "Succeeded", resources),
        pod("failed", "Failed", resources),
      ],
    });

    expect(getMetricsServerLastPoints(nodes, nodeStoreWith(usages), podStore)).toMatchObject({
      cpuRequests: 2,
      podUsage: 1,
    });
  });

  it("has no requests, limits and pods without the pods", () => {
    const points = getMetricsServerLastPoints(nodes, nodeStoreWith(usages), undefined);

    expect(points).toMatchObject({ cpuUsage: 1.25, cpuAllocatableCapacity: 5.5 });
    expect(points).not.toHaveProperty("cpuRequests");
    expect(points).not.toHaveProperty("podAllocatableCapacity");
  });

  it("reads a round thousand of pods, which the API server writes with a suffix", () => {
    const large = node("node-1", { capacity: { pods: "1k" }, allocatable: { pods: "1k" } } as NodeStatus);

    expect(getMetricsServerLastPoints([large, nodes[1]], nodeStoreWith(usages), podStoreWith({}))).toMatchObject({
      podCapacity: 1032,
      podAllocatableCapacity: 1030,
    });
  });

  it("takes a node without a status for one without capacity", () => {
    const points = getMetricsServerLastPoints([node("node-1"), nodes[1]], nodeStoreWith(usages), podStoreWith({}));

    expect(points).toMatchObject({ cpuUsage: 1.25, cpuCapacity: 2, memoryCapacity: 4 * Gi, podCapacity: 32 });
  });
});
