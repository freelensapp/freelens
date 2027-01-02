/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node, NodeMetrics } from "@freelensapp/kube-object";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NodeStore } from "./store";

import type { NodeApi } from "@freelensapp/kube-api";

import type { NodeStoreDependencies } from "./store";

const node = (name: string) =>
  new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: { name, uid: name, resourceVersion: "1", selfLink: `/api/v1/nodes/${name}` },
  });

const nodeMetrics = (name: string, usage: { cpu: string; memory: string }) =>
  new NodeMetrics({
    apiVersion: "metrics.k8s.io/v1beta1",
    kind: "NodeMetrics",
    metadata: { name, selfLink: `/apis/metrics.k8s.io/v1beta1/nodes/${name}` },
    usage,
  } as never);

describe("NodeStore metrics of Metrics Server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives each node its own usage, and none to a node that is not reported", async () => {
    const list = async () => [
      nodeMetrics("node-1", { cpu: "250m", memory: "1Ki" }),
      nodeMetrics("node-2", { cpu: "44876997n", memory: "2Ki" }),
    ];
    const store = new NodeStore({ nodeMetricsApi: { list } } as unknown as NodeStoreDependencies, {} as NodeApi);

    await expect(store.loadKubeMetrics()).resolves.toBe(true);
    expect(store.getNodeKubeMetrics(node("node-1"))).toEqual({ cpu: 0.25, memory: 1024 });
    expect(store.getNodeKubeMetrics(node("node-2"))).toEqual({ cpu: 0.044876997, memory: 2048 });
    expect(store.getNodeKubeMetrics(node("node-3"))).toEqual({ cpu: NaN, memory: NaN });
  });

  it("tells that a load failed, and keeps the usage loaded before", async () => {
    const list = vi.fn(async () => [nodeMetrics("node-1", { cpu: "1", memory: "1Ki" })]);
    const store = new NodeStore({ nodeMetricsApi: { list } } as unknown as NodeStoreDependencies, {} as NodeApi);

    vi.spyOn(console, "warn").mockImplementation(() => {});
    await store.loadKubeMetrics();
    list.mockRejectedValue(new Error("the server could not find the requested resource"));

    await expect(store.loadKubeMetrics()).resolves.toBe(false);
    expect(store.getNodeKubeMetrics(node("node-1"))).toEqual({ cpu: 1, memory: 1024 });
  });
});
