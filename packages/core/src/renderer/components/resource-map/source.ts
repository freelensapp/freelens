/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeApi } from "@freelensapp/kube-api";
import type { KubeObject } from "@freelensapp/kube-object";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { CreateCustomResourceStore } from "../../../common/k8s-api/api-manager/create-custom-resource-store.injectable";
import type { KubeObjectStore } from "../../../common/k8s-api/kube-object.store";
import type { ResourceMapExpand } from "./reach";
import type { ResourceMapKindRef, ResourceMapObjectRef } from "./types";

/**
 * Kinds that are drawn from the references to them, and never loaded for a map: their lists carry their contents,
 * which can be the largest of a cluster, while the map shows only their names.
 */
export const referenceKinds: ReadonlySet<string> = new Set(["ConfigMap", "Secret"]);

const coreKinds = {
  Pod: { kind: "Pod", apiVersion: "v1" },
  Service: { kind: "Service", apiVersion: "v1" },
  ReplicaSet: { kind: "ReplicaSet", apiVersion: "apps/v1" },
  Job: { kind: "Job", apiVersion: "batch/v1" },
  Ingress: { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
} as const satisfies Record<string, ResourceMapKindRef>;

const podOwners = new Set(["Deployment", "StatefulSet", "DaemonSet", "ReplicaSet", "Job", "CronJob"]);

interface KindsParams {
  readonly kinds: readonly ResourceMapKindRef[];
  readonly objects?: readonly ResourceMapObjectRef[];
  readonly expand: ResourceMapExpand;
}

interface StoresParams extends KindsParams {
  readonly apiManager: ApiManager;
  readonly createStore: CreateCustomResourceStore;
}

type MapStore = KubeObjectStore<KubeObject, KubeApi<KubeObject>>;

const groupOf = (apiVersion: string) => (apiVersion.includes("/") ? apiVersion.split("/")[0] : "");

/** The kinds a map loads, and those of them that it does not show. */
export const resolveKinds = ({ kinds, objects, expand }: KindsParams) => {
  const wanted = new Map<string, ResourceMapKindRef>();
  const hiddenKinds = new Set<string>();
  const want = (ref: ResourceMapKindRef) => wanted.set(`${groupOf(ref.apiVersion)}/${ref.kind}`, ref);
  const has = (kind: string) => [...wanted.values()].some((ref) => ref.kind === kind);

  kinds.forEach(want);
  objects?.forEach(want);

  if (objects && expand !== "none" && [...wanted.values()].some((ref) => podOwners.has(ref.kind))) want(coreKinds.Pod);

  if (objects && expand === "related") {
    want(coreKinds.Service);
    want(coreKinds.Ingress);
  }

  // What stands between a workload and its pods is loaded to connect them, and not shown.
  for (const [owner, between] of [
    ["Deployment", coreKinds.ReplicaSet],
    ["CronJob", coreKinds.Job],
  ] as const) {
    if (has(owner) && has("Pod") && !has(between.kind)) {
      want(between);
      hiddenKinds.add(between.kind);
    }
  }

  return { loadedKinds: [...wanted.values()].filter((ref) => !referenceKinds.has(ref.kind)), hiddenKinds };
};

/**
 * The stores a map reads. A map of kinds uses the stores of the host, which hold the selected namespaces. A map of
 * given objects gets stores of its own, because its objects can be in namespaces that are not selected, and loading
 * those into the stores of the host would show them on every other view.
 */
export const resolveStores = ({ apiManager, createStore, ...params }: StoresParams): MapStore[] =>
  resolveKinds(params)
    .loadedKinds.map((ref) => {
      const api =
        apiManager.getApiByKind(ref.kind, ref.apiVersion) ??
        apiManager.getApi((candidate) => candidate.kind === ref.kind && candidate.apiGroup === groupOf(ref.apiVersion));

      return api && (params.objects ? createStore(api) : apiManager.getStore(api));
    })
    .filter((store) => store !== undefined) as MapStore[];

/** The namespaces a map of given objects loads. */
export const namespacesOf = (objects: readonly ResourceMapObjectRef[]) =>
  [...new Set(objects.map((ref) => ref.namespace).filter((namespace) => namespace !== undefined))].sort();
