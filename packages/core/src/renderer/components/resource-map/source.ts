/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { groupOf, kindKeyOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { MapObjects } from "./map-objects";
import type { ResourceMapExpectations, ResourceMapKindRef, ResourceMapScope } from "./types";

/** A kind on a map. */
export interface ResourceMapKind extends ResourceMapKindRef {
  /**
   * Shows only the objects that are connected with those of another kind on the map, as a Secret of a workload is. A
   * function decides for each object, as for one in no namespace, which nothing may lead to and which concerns the whole
   * cluster more than the namespaces that are selected. It is the one that the map got first with the same kinds.
   */
  readonly onlyConnected?: boolean | ((object: KubeObject, scope: ResourceMapScope) => boolean);
  /**
   * What an object should be connected with. The map marks it when nothing is there. It depends on the object, as a
   * workload that is scaled to zero needs no pods. It is the one that the map got first with the same kinds.
   */
  readonly expects?: (object: KubeObject) => ResourceMapExpectations;
}

/** Changes with what is on a map, and not with the functions, which can be new with every render. */
export const keyOfKinds = (kinds: readonly ResourceMapKind[]) =>
  JSON.stringify(
    kinds.map(({ onlyConnected, expects, ...ref }) => [
      kindKeyOf(ref),
      ref.apiVersion,
      typeof onlyConnected === "function" ? "function" : Boolean(onlyConnected),
      Boolean(expects),
    ]),
  );

/**
 * The keys of the kinds that are drawn from the references to them, and never loaded for a map: their lists carry their
 * contents, which can be the largest of a cluster, while the map shows only their names. The users and groups of role
 * bindings are names alone: the cluster has no objects for them.
 */
const referencedKinds: ReadonlySet<string> = new Set([
  "/ConfigMap",
  "/Secret",
  "rbac.authorization.k8s.io/User",
  "rbac.authorization.k8s.io/Group",
]);

const replicaSet: ResourceMapKindRef = { kind: "ReplicaSet", apiVersion: "apps/v1" };
const job: ResourceMapKindRef = { kind: "Job", apiVersion: "batch/v1" };
const pod: ResourceMapKindRef = { kind: "Pod", apiVersion: "v1" };

/** The keys of the kinds that own pods, which `expand` adds to a map of given objects. */
const podOwners: ReadonlySet<string> = new Set([
  "apps/Deployment",
  "apps/StatefulSet",
  "apps/DaemonSet",
  "apps/ReplicaSet",
  "batch/Job",
  "batch/CronJob",
]);

export interface ResolvedKinds {
  /** The kinds whose objects are all shown. */
  readonly mainKinds: readonly ResourceMapKindRef[];
  /** Whether an object of one of the other kinds is shown without a connection too. */
  readonly isShownAlone: (object: KubeObject, scope: ResourceMapScope) => boolean;
  /** What an object should be connected with. */
  readonly expectsOf: (object: KubeObject) => ResourceMapExpectations | undefined;
  /** The kinds that the map loads. */
  readonly loadedKinds: readonly ResourceMapKindRef[];
  /** The keys of the kinds that the map draws from the references to them. */
  readonly referenceKinds: ReadonlySet<string>;
  /** The keys of the kinds that are loaded to connect others, and that the map does not show. */
  readonly hiddenKinds: ReadonlySet<string>;
}

/** What a map does with the kinds on it. A map of given objects also has the kinds of those. */
export const resolveKinds = (kinds: readonly ResourceMapKind[], objects?: MapObjects): ResolvedKinds => {
  const wanted = new Map(
    [...(objects?.refs ?? []), ...kinds].map((ref) => [kindKeyOf(ref), ref as ResourceMapKindRef]),
  );

  if (objects && objects.expand !== "none" && !podOwners.isDisjointFrom(new Set(wanted.keys()))) {
    wanted.set(kindKeyOf(pod), pod);
  }

  const hiddenKinds = new Set<string>();
  const deciders = new Map(
    kinds.flatMap(({ onlyConnected, ...ref }) =>
      typeof onlyConnected === "function" ? [[kindKeyOf(ref), onlyConnected] as const] : [],
    ),
  );
  const expectations = new Map(kinds.map((kind) => [kindKeyOf(kind), kind.expects]));

  // What stands between a workload and its pods is loaded to connect them, and not shown.
  for (const [owner, between] of [
    ["apps/Deployment", replicaSet],
    ["batch/CronJob", job],
  ] as const) {
    const key = kindKeyOf(between);

    if (wanted.has(owner) && wanted.has("/Pod") && !wanted.has(key)) {
      wanted.set(key, between);
      hiddenKinds.add(key);
    }
  }

  return {
    mainKinds: kinds.filter(({ onlyConnected }) => !onlyConnected),
    isShownAlone: (object, scope) => deciders.get(kindKeyOf(object))?.(object, scope) === false,
    expectsOf: (object) => expectations.get(kindKeyOf(object))?.(object),
    loadedKinds: [...wanted].filter(([key]) => !referencedKinds.has(key)).map(([, ref]) => ref),
    referenceKinds: referencedKinds.intersection(wanted),
    hiddenKinds,
  };
};

/** The APIs of the kinds, in whatever version the application has them. A kind the cluster does not have is left out. */
export const resolveApis = (apiManager: ApiManager, kinds: readonly ResourceMapKindRef[]) =>
  kinds
    .map(
      ({ kind, apiVersion }) =>
        apiManager.getApiByKind(kind, apiVersion) ??
        apiManager.getApi((api) => api.kind === kind && api.apiGroup === groupOf(apiVersion)),
    )
    .filter((api) => api !== undefined);
