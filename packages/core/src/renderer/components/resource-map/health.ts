/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type { Health } from "./types";

interface Condition {
  readonly type?: string;
  readonly status?: string;
  readonly reason?: string;
}

interface ContainerStatus {
  readonly ready?: boolean;
  readonly state?: { readonly waiting?: { readonly reason?: string } };
}

interface ObjectStatus {
  readonly phase?: string;
  readonly conditions?: readonly Condition[];
  readonly containerStatuses?: readonly ContainerStatus[];
  readonly initContainerStatuses?: readonly ContainerStatus[];
  readonly readyReplicas?: number;
  readonly numberReady?: number;
  readonly desiredNumberScheduled?: number;
}

export interface ObjectHealth {
  /** The color of the object. */
  readonly health: Health;
  /** The status in a word or two. */
  readonly status?: string;
}

export const isProblem = (health: Health) => health === "error" || health === "warning";

const failedWaitingReasons = new Set([
  "CrashLoopBackOff",
  "CreateContainerConfigError",
  "CreateContainerError",
  "ErrImagePull",
  "ImagePullBackOff",
  "InvalidImageName",
  "RunContainerError",
]);

const replicas = (ready: number, desired: number): ObjectHealth => ({
  health: ready >= desired ? "ok" : ready > 0 ? "warning" : "error",
  status: `${ready}/${desired} ready`,
});

/** The status of a workload that needs a look, as short as a bead has room for. */
export const shortStatusOf = ({ health, status }: ObjectHealth): string | undefined =>
  isProblem(health) ? /^\d+\/\d+(?= ready$)/.exec(status ?? "")?.[0] : undefined;

const podHealth = (status: ObjectStatus): ObjectHealth => {
  const containers = status.containerStatuses ?? [];
  // The phase of a pod whose containers restart in a loop is `Running`, or `Pending` when they are init containers.
  const failed = [...(status.initContainerStatuses ?? []), ...containers]
    .map((container) => container.state?.waiting?.reason)
    .find((reason) => failedWaitingReasons.has(reason ?? ""));

  if (failed) return { health: "error", status: failed };
  if (status.phase === "Failed") return { health: "error", status: "Failed" };
  if (status.phase === "Succeeded") return { health: "ok", status: "Completed" };
  if (status.phase === "Running" && containers.every((container) => container.ready)) {
    return { health: "ok", status: "Running" };
  }

  return { health: "warning", status: status.phase === "Running" ? "Not ready" : status.phase };
};

const volumeHealth: Partial<Record<string, Health>> = {
  Available: "ok",
  Bound: "ok",
  Pending: "warning",
  Released: "warning",
  Lost: "error",
  Failed: "error",
};

/** The health of an object and its status in a few words, from the fields its kind reports them in. */
export const healthOf = (object: KubeObject): ObjectHealth => {
  const status = (object.status ?? {}) as ObjectStatus;
  const spec = (object.spec ?? {}) as { replicas?: number };

  switch (kindKeyOf(object)) {
    case "/Pod":
      return podHealth(status);
    case "apps/Deployment":
    case "apps/StatefulSet":
    case "apps/ReplicaSet":
    case "/ReplicationController":
      return replicas(status.readyReplicas ?? 0, spec.replicas ?? 1);
    case "apps/DaemonSet":
      return replicas(status.numberReady ?? 0, status.desiredNumberScheduled ?? 0);
    case "/PersistentVolumeClaim":
    case "/PersistentVolume":
      return { health: volumeHealth[status.phase ?? ""] ?? "unknown", status: status.phase };
    case "batch/Job": {
      const failed = status.conditions?.find((condition) => condition.type === "Failed" && condition.status === "True");

      return failed ? { health: "error", status: failed.reason ?? "Failed" } : { health: "ok" };
    }
  }

  // The convention of custom resources.
  const ready = status.conditions?.find((condition) => condition.type === "Ready");

  switch (ready?.status) {
    case "True":
      return { health: "ok", status: "Ready" };
    case "False":
      return { health: "error", status: ready.reason ?? "Not ready" };
    case "Unknown":
      return { health: "warning", status: ready.reason ?? "In progress" };
    default:
      return { health: "unknown" };
  }
};

const rank: Record<Health, number> = { ok: 0, unknown: 1, warning: 2, error: 3 };

export const healthRank = (health: Health) => rank[health];

/** The worst health of the given ones, where `unknown` does not hide that the rest is healthy. */
export const worstHealth = (healths: Iterable<Health>): Health => {
  let worst: Health = "unknown";

  for (const health of healths) {
    if (health === "unknown") continue;
    if (worst === "unknown" || rank[health] > rank[worst]) worst = health;
  }

  return worst;
};
