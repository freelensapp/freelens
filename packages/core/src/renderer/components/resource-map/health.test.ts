/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { describe, expect, it } from "vitest";
import { healthOf, shortStatusOf, worstHealth } from "./health";

const object = (kind: string, apiVersion: string, { spec, status }: any = {}) =>
  new KubeObject({
    kind,
    apiVersion,
    metadata: { name: "one", namespace: "shop", uid: "one", resourceVersion: "1", selfLink: "/" },
    spec,
    status,
  } as any);
const pod = (status: object) => healthOf(object("Pod", "v1", { status }));
const waiting = (reason: string) => [{ ready: false, state: { waiting: { reason } } }];

describe("the health of an object on a resource map", () => {
  it("fails a pod whose containers restart in a loop, although its phase says otherwise", () => {
    expect(pod({ phase: "Running", containerStatuses: waiting("CrashLoopBackOff") })).toEqual({
      health: "error",
      status: "CrashLoopBackOff",
    });
    expect(
      pod({
        phase: "Pending",
        initContainerStatuses: waiting("CrashLoopBackOff"),
        containerStatuses: waiting("PodInitializing"),
      }),
    ).toEqual({ health: "error", status: "CrashLoopBackOff" });
  });

  it("tells a pod that runs from one that starts, is not ready or has ended", () => {
    expect(pod({ phase: "Running", containerStatuses: [{ ready: true }] })).toEqual({
      health: "ok",
      status: "Running",
    });
    expect(pod({ phase: "Running", containerStatuses: [{ ready: true }, { ready: false }] })).toEqual({
      health: "warning",
      status: "Not ready",
    });
    expect(pod({ phase: "Pending", containerStatuses: waiting("ContainerCreating") })).toEqual({
      health: "warning",
      status: "Pending",
    });
    // The init containers of a pod that has ended are not ready either.
    expect(pod({ phase: "Succeeded", initContainerStatuses: [{ ready: true }] })).toEqual({
      health: "ok",
      status: "Completed",
    });
    expect(pod({ phase: "Failed" })).toEqual({ health: "error", status: "Failed" });
  });

  it("compares the replicas of a workload that are ready with those it wants", () => {
    const deployment = (replicas: number | undefined, readyReplicas?: number) =>
      healthOf(object("Deployment", "apps/v1", { spec: { replicas }, status: { readyReplicas } }));

    expect(deployment(3, 3)).toEqual({ health: "ok", status: "3/3 ready" });
    expect(deployment(3, 1)).toEqual({ health: "warning", status: "1/3 ready" });
    expect(deployment(undefined)).toEqual({ health: "error", status: "0/1 ready" });
    expect(deployment(0)).toEqual({ health: "ok", status: "0/0 ready" });
    expect(healthOf(object("DaemonSet", "apps/v1", { status: { desiredNumberScheduled: 2, numberReady: 1 } }))).toEqual(
      { health: "warning", status: "1/2 ready" },
    );
  });

  it("has a short status only for a workload that waits for pods", () => {
    const shortStatus = (readyReplicas: number) =>
      shortStatusOf(healthOf(object("Deployment", "apps/v1", { spec: { replicas: 3 }, status: { readyReplicas } })));

    expect([shortStatus(3), shortStatus(1), shortStatus(0)]).toEqual([undefined, "1/3", "0/3"]);
    expect(shortStatusOf(pod({ phase: "Failed" }))).toBeUndefined();
  });

  it("reads the Ready condition of a kind it does not know, also one that shares its name with a built-in kind", () => {
    const status = { conditions: [{ type: "Ready", status: "False", reason: "NoRevision" }] };

    expect(healthOf(object("Deployment", "example.com/v1", { status }))).toEqual({
      health: "error",
      status: "NoRevision",
    });
    expect(healthOf(object("Service", "v1"))).toEqual({ health: "unknown" });
  });

  it("takes the worst health, and does not let an unknown one hide that the rest is healthy", () => {
    expect(worstHealth(["ok", "unknown"])).toBe("ok");
    expect(worstHealth(["ok", "error", "warning"])).toBe("error");
    expect(worstHealth([])).toBe("unknown");
  });
});
