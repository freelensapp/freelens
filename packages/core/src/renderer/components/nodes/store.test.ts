/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node, NodeMetrics } from "@freelensapp/kube-object";
import { observable, runInAction } from "mobx";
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

const nodeStore = (list: () => Promise<NodeMetrics[]>, metricsFetchingEnabled = observable.box(true)) =>
  new NodeStore(
    { nodeMetricsApi: { list }, metricsFetchingEnabled } as unknown as NodeStoreDependencies,
    {} as NodeApi,
  );

describe("NodeStore metrics of Metrics Server", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives each node its own usage, and none to a node that is not reported", async () => {
    const list = async () => [
      nodeMetrics("node-1", { cpu: "250m", memory: "1Ki" }),
      nodeMetrics("node-2", { cpu: "44876997n", memory: "2Ki" }),
    ];
    const store = nodeStore(list);

    await expect(store.loadKubeMetrics()).resolves.toBe(true);
    expect(store.getNodeKubeMetrics(node("node-1"))).toEqual({ cpu: 0.25, memory: 1024 });
    expect(store.getNodeKubeMetrics(node("node-2"))).toEqual({ cpu: 0.044876997, memory: 2048 });
    expect(store.getNodeKubeMetrics(node("node-3"))).toEqual({ cpu: NaN, memory: NaN });
  });

  it("tells that a load failed, and keeps the usage loaded before", async () => {
    const list = vi.fn(async () => [nodeMetrics("node-1", { cpu: "1", memory: "1Ki" })]);
    const store = nodeStore(list);

    vi.spyOn(console, "warn").mockImplementation(() => {});
    await store.loadKubeMetrics();
    list.mockRejectedValue(new Error("the server could not find the requested resource"));

    await expect(store.loadKubeMetrics()).resolves.toBe(false);
    expect(store.getNodeKubeMetrics(node("node-1"))).toEqual({ cpu: 1, memory: 1024 });
  });

  it("drops the usage and requests none while fetching metrics is disabled", async () => {
    const list = vi.fn(async () => [nodeMetrics("node-1", { cpu: "1", memory: "1Ki" })]);
    const metricsFetchingEnabled = observable.box(true);
    const store = nodeStore(list, metricsFetchingEnabled);

    await store.loadKubeMetrics();
    runInAction(() => metricsFetchingEnabled.set(false));

    await expect(store.loadKubeMetrics()).resolves.toBe(false);
    expect(store.getNodeKubeMetrics(node("node-1"))).toEqual({ cpu: NaN, memory: NaN });
    expect(list).toHaveBeenCalledOnce();
  });
});
