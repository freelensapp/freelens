/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { resolveKinds } from "./source";

import type { ResourceMapKindRef } from "./types";

const namesOf = (kinds: readonly ResourceMapKindRef[]) => kinds.map(({ kind }) => kind);

describe("the kinds of a resource map", () => {
  const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
  const pod = { kind: "Pod", apiVersion: "v1" };
  const replicaSet = { kind: "ReplicaSet", apiVersion: "apps/v1" };
  const cronJob = { kind: "CronJob", apiVersion: "batch/v1" };
  const secret = { kind: "Secret", apiVersion: "v1", onlyConnected: true };

  it("loads what stands between a workload and its pods, without showing it", () => {
    const { loadedKinds, hiddenKinds } = resolveKinds([deployment, cronJob, pod]);

    expect(namesOf(loadedKinds)).toEqual(["Deployment", "CronJob", "Pod", "ReplicaSet", "Job"]);
    expect([...hiddenKinds]).toEqual(["apps/ReplicaSet", "batch/Job"]);
  });

  it("shows a ReplicaSet that is on the map, and loads none without the pods", () => {
    expect(resolveKinds([deployment, replicaSet, pod]).hiddenKinds.size).toBe(0);
    expect(namesOf(resolveKinds([deployment]).loadedKinds)).toEqual(["Deployment"]);
  });

  it("draws the Secrets from the references to them, and only when they are on the map", () => {
    const { loadedKinds, referenceKinds } = resolveKinds([pod, secret]);

    expect(namesOf(loadedKinds)).toEqual(["Pod"]);
    expect([...referenceKinds]).toEqual(["/Secret"]);
    expect(resolveKinds([pod]).referenceKinds.size).toBe(0);
  });

  it("loads a kind with several entries once, in the version of the first one", () => {
    const { loadedKinds } = resolveKinds([
      { ...deployment, relate: () => [] } as ResourceMapKindRef,
      { kind: "Deployment", apiVersion: "apps/v1beta1" },
    ]);

    expect(loadedKinds).toEqual([deployment]);
  });
});
