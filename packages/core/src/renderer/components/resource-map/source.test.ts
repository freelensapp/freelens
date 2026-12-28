/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import { keyOfKinds, resolveKinds } from "./source";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapKindRef } from "./types";

const namesOf = (kinds: readonly ResourceMapKindRef[]) => kinds.map(({ kind }) => kind);

describe("the kinds of a resource map", () => {
  const deployment = { kind: "Deployment", apiVersion: "apps/v1" };
  const pod = { kind: "Pod", apiVersion: "v1" };
  const replicaSet = { kind: "ReplicaSet", apiVersion: "apps/v1" };
  const cronJob = { kind: "CronJob", apiVersion: "batch/v1" };
  const secret = { kind: "Secret", apiVersion: "v1", onlyConnected: true };

  it("loads what stands between a workload and its pods, without showing it", () => {
    const { loadedKinds, hiddenKinds, mainKinds } = resolveKinds([deployment, cronJob, pod]);

    expect(namesOf(loadedKinds)).toEqual(["Deployment", "CronJob", "Pod", "ReplicaSet", "Job"]);
    expect([...hiddenKinds]).toEqual(["apps/ReplicaSet", "batch/Job"]);
    expect(namesOf(mainKinds)).toEqual(["Deployment", "CronJob", "Pod"]);
  });

  it("shows a ReplicaSet that is on the map, and loads none without the pods", () => {
    expect(resolveKinds([deployment, replicaSet, pod]).hiddenKinds.size).toBe(0);
    expect(namesOf(resolveKinds([deployment]).loadedKinds)).toEqual(["Deployment"]);
  });

  it("draws the Secrets from the references to them, and only when they are on the map", () => {
    const { loadedKinds, referenceKinds, mainKinds } = resolveKinds([pod, secret]);

    expect(namesOf(loadedKinds)).toEqual(["Pod"]);
    expect([...referenceKinds]).toEqual(["/Secret"]);
    expect(namesOf(mainKinds)).toEqual(["Pod"]);
    expect(resolveKinds([pod]).referenceKinds.size).toBe(0);
  });

  it("asks the function of a kind which of its objects are shown without a connection", () => {
    const onlyConnected = ({ kind }: KubeObject, { isWholeCluster }: { isWholeCluster: boolean }) =>
      kind === "Secret" && !isWholeCluster;
    const { mainKinds, isShownAlone } = resolveKinds([
      deployment,
      { ...pod, onlyConnected: true },
      { ...secret, onlyConnected },
    ]);
    const isShown = (ref: ResourceMapKindRef, isWholeCluster: boolean) =>
      isShownAlone(ref as KubeObject, { isWholeCluster });

    expect(namesOf(mainKinds)).toEqual(["Deployment"]);
    expect([isShown(secret, true), isShown(secret, false)]).toEqual([true, false]);
    expect(isShown(pod, true)).toBe(false);
  });

  it("tells the lists of kinds apart by what is on the map, and not by their functions", () => {
    const keyOf = (onlyConnected?: any) => keyOfKinds([deployment, { ...pod, onlyConnected }]);

    expect(keyOf(() => true)).toBe(keyOf(() => false));
    expect(new Set([keyOf(() => true), keyOf(true), keyOf(false)]).size).toBe(3);
    expect(keyOf()).toBe(keyOf(false));
    expect(keyOfKinds([{ ...pod, expects: () => ({}) }])).not.toBe(keyOfKinds([pod]));
  });
});
