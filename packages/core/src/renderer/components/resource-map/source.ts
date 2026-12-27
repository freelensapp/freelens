/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { groupOf, kindKeyOf } from "./kind-key";

import type { KubeApi } from "@freelensapp/kube-api";
import type { KubeObject } from "@freelensapp/kube-object";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { CreateCustomResourceStore } from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ResourceMapExpand } from "./reach";
import type { ResourceMapKindRef, ResourceMapObjectRef } from "./types";

/**
 * The keys of the kinds that are drawn from the references to them, and never loaded for a map: their lists carry their contents,
 * which can be the largest of a cluster, while the map shows only their names. The users and groups of role bindings are
 * names alone: the cluster has no objects for them.
 */
export const referenceKinds: ReadonlySet<string> = new Set([
  "/ConfigMap",
  "/Secret",
  "rbac.authorization.k8s.io/User",
  "rbac.authorization.k8s.io/Group",
]);

const coreKinds = {
  Pod: { kind: "Pod", apiVersion: "v1" },
  Service: { kind: "Service", apiVersion: "v1" },
  ReplicaSet: { kind: "ReplicaSet", apiVersion: "apps/v1" },
  Job: { kind: "Job", apiVersion: "batch/v1" },
  Ingress: { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
} as const satisfies Record<string, ResourceMapKindRef>;

const podOwners = new Set([
  "apps/Deployment",
  "apps/StatefulSet",
  "apps/DaemonSet",
  "apps/ReplicaSet",
  "batch/Job",
  "batch/CronJob",
]);

interface KindsParams {
  readonly kinds: readonly ResourceMapKindRef[];
  readonly objects?: readonly ResourceMapObjectRef[];
  readonly expand: ResourceMapExpand;
}

interface StoresParams {
  readonly apiManager: ApiManager;
  readonly createStore: CreateCustomResourceStore;
  /** Whether the map gets stores of its own. */
  readonly isOwn: boolean;
}

type MapStore = KubeObjectStore<KubeObject, KubeApi<KubeObject>>;

/** The kinds a map loads, and those of them that it does not show. */
export const resolveKinds = ({ kinds, objects, expand }: KindsParams) => {
  const wanted = new Map<string, ResourceMapKindRef>();
  const hiddenKinds = new Set<string>();
  const want = (ref: ResourceMapKindRef) => wanted.set(kindKeyOf(ref), ref);

  kinds.forEach(want);
  objects?.forEach(want);

  if (objects && expand !== "none" && [...wanted.keys()].some((key) => podOwners.has(key))) want(coreKinds.Pod);

  if (objects && expand === "related") {
    want(coreKinds.Service);
    want(coreKinds.Ingress);
  }

  // What stands between a workload and its pods is loaded to connect them, and not shown.
  for (const [owner, between] of [
    ["apps/Deployment", coreKinds.ReplicaSet],
    ["batch/CronJob", coreKinds.Job],
  ] as const) {
    if (wanted.has(owner) && wanted.has("/Pod") && !wanted.has(kindKeyOf(between))) {
      want(between);
      hiddenKinds.add(kindKeyOf(between));
    }
  }

  return { loadedKinds: [...wanted.values()].filter((ref) => !referenceKinds.has(kindKeyOf(ref))), hiddenKinds };
};

/** The APIs of the kinds a map loads. A kind that the cluster does not have is left out. */
export const resolveApis = ({ apiManager, ...params }: KindsParams & { readonly apiManager: ApiManager }) =>
  resolveKinds(params)
    .loadedKinds.map(
      (ref) =>
        apiManager.getApiByKind(ref.kind, ref.apiVersion) ??
        apiManager.getApi((api) => api.kind === ref.kind && api.apiGroup === groupOf(ref.apiVersion)),
    )
    .filter((api) => api !== undefined);

/**
 * The stores a map reads. A map of kinds uses the stores of the host, which hold the selected namespaces. A map of
 * given objects gets stores of its own, because its objects can be in namespaces that are not selected, and loading
 * those into the stores of the host would show them on every other view.
 */
export const resolveStores = (
  apis: ReturnType<typeof resolveApis>,
  { apiManager, createStore, isOwn }: StoresParams,
): MapStore[] =>
  apis
    .map((api) => (isOwn ? createStore(api) : apiManager.getStore(api)))
    .filter((store) => store !== undefined) as MapStore[];

/** The namespaces a map of given objects loads. */
export const namespacesOf = (objects: readonly ResourceMapObjectRef[]) =>
  [...new Set(objects.map((ref) => ref.namespace).filter((namespace) => namespace !== undefined))].sort();
