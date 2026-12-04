/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Node, Pod } from "@freelensapp/kube-object";
import { describe, expect, it, vi } from "vitest";
import { NonInjectedNodesRoute } from "./route";

import type { EventStore } from "../events/store";
import type { PodStore } from "../workloads-pods/store";
import type { NodeStore } from "./store";

const createPod = (name: string, nodeName: string, phase: string) =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name,
      resourceVersion: "1",
      uid: name,
      namespace: "default",
      selfLink: `/api/v1/namespaces/default/pods/${name}`,
    },
    spec: { nodeName } as Pod["spec"],
    status: { phase } as Pod["status"],
  });

const createNode = (name: string) =>
  new Node({
    apiVersion: "v1",
    kind: "Node",
    metadata: {
      name,
      resourceVersion: "1",
      uid: name,
      selfLink: `/api/v1/nodes/${name}`,
    },
    spec: {},
  });

describe("NonInjectedNodesRoute", () => {
  it("looks up pods by node index without scanning every pod for each lookup", () => {
    const runningPod = createPod("running", "node-1", "Running");
    const pendingPod = createPod("pending", "node-1", "Pending");
    const succeededPod = createPod("succeeded", "node-1", "Succeeded");
    const failedPod = createPod("failed", "node-1", "Failed");
    let itemsAccesses = 0;
    const getPodsByNode = vi.fn((nodeName: string) =>
      nodeName === "node-1" ? [runningPod, pendingPod, succeededPod, failedPod] : [],
    );
    const podStore = {
      isLoaded: true,
      getPodsByNode,
    };

    Object.defineProperty(podStore, "items", {
      get: () => {
        itemsAccesses++;

        return [];
      },
    });

    const route = new NonInjectedNodesRoute({
      requestAllNodeMetrics: vi.fn(),
      nodeStore: {} as NodeStore,
      eventStore: {} as EventStore,
      podStore: podStore as unknown as PodStore,
      subscribeStores: () => () => {},
      loadPodsFromAllNamespaces: () => {},
    });
    const node = createNode("node-1");

    expect(route.getNonTerminatedPods(node)).toEqual([runningPod, pendingPod]);
    expect(route.getNonTerminatedPods(node)).toEqual([runningPod, pendingPod]);
    expect(getPodsByNode).toHaveBeenCalledWith("node-1");
    expect(itemsAccesses).toBe(0);
  });
});
