/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { groupOf, kindKeyOf } from "./kind-key";

import type { ApiManager } from "../../../common/k8s-api/api-manager";
import type { ResourceMapLanePlace } from "./lanes";
import type { MapObjects } from "./map-objects";
import type {
  ResourceMapExpectations,
  ResourceMapKindRef,
  ResourceMapRelated,
  ResourceMapScope,
  ResourceMapStatus,
} from "./types";

/**
 * A kind on a map, and what the map cannot know about its objects by itself. The functions can be new with every render.
 * One that throws, or that returns something else than it should, costs what it says about that object.
 */
export interface ResourceMapKind extends ResourceMapKindRef {
  /**
   * Shows only the objects that are connected with those of another kind on the map, as a Secret of a workload is. A
   * function decides for each object, as for one in no namespace, which nothing may lead to and which concerns the whole
   * cluster more than the namespaces that are selected.
   */
  readonly onlyConnected?: boolean | ((object: any, scope: ResourceMapScope) => boolean);
  /**
   * The letters of the beads, such as `KS` of a Kustomization, for a kind whose own ones are those of another kind. More
   * than four do not fit and are cut off. By default they are made from the capitals of the kind.
   */
  readonly shortName?: string;
  /**
   * A column of the cards. Without any, the relations decide. A kind that is in a column already keeps it and gets this
   * one besides it, for the objects that have an arrow which would point back in the first: a ConfigMap that a release
   * takes its values from goes before the release, and one that only a workload uses stays after the workload.
   */
  readonly lane?: ResourceMapLanePlace;
  /**
   * What an object is connected with, besides its owner. An object that it names is drawn only when its kind is on the
   * map, and as not found when it does not exist, unless it is `optional`. Of a ConfigMap or a Secret, the map loads the
   * name alone.
   */
  readonly relate?: (object: any) => readonly ResourceMapRelated[];
  /**
   * The health and the status of an object. Without them, the map shows those that it knows by itself, such as the ones of
   * the `Ready` condition.
   */
  readonly statusOf?: (object: any) => ResourceMapStatus | undefined;
  /**
   * The status of an object in at most five characters, such as `1/3`, which stands next to its bead. The bead has the
   * color of the health already, so it is for what that does not tell. The mark of a missing connection takes its place.
   */
  readonly shortStatusOf?: (object: any) => string | undefined;
  /**
   * What an object is, in a word or two, such as its version or its size, and not how it does. A card shows it when there
   * is room for it next to the whole name. What is missing, such as `no Service`, takes its place.
   */
  readonly detailOf?: (object: any) => string | undefined;
  /**
   * What an object should be connected with. The map marks it when nothing is there. It depends on the object, as a
   * workload that is scaled to zero needs no pods.
   */
  readonly expects?: (object: any) => ResourceMapExpectations;
}

/**
 * The keys of the kinds that are drawn from the references to them, and never loaded for a map: their lists carry their
 * contents, which can be the largest of a cluster, while the map shows only their names. Main lists those names, to tell
 * which ones do not exist. The users and groups of role bindings are names alone: the cluster has no objects for them.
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
  /** The kinds that the map loads. */
  readonly loadedKinds: readonly ResourceMapKindRef[];
  /** The keys of the kinds that the map draws from the references to them. */
  readonly referenceKinds: ReadonlySet<string>;
  /** The keys of the kinds that are loaded to connect others, and that the map does not show. */
  readonly hiddenKinds: ReadonlySet<string>;
}

/** What a map loads for the kinds on it. A map of given objects also has the kinds of those. */
export const resolveKinds = (kinds: readonly ResourceMapKindRef[], objects?: MapObjects): ResolvedKinds => {
  const wanted = new Map<string, ResourceMapKindRef>();

  // The first entry of a kind decides on the version, as that of the application comes before those of the extensions.
  for (const ref of [...kinds, ...(objects?.refs ?? [])]) {
    const { kind, apiVersion } = ref;

    if (!wanted.has(kindKeyOf(ref))) wanted.set(kindKeyOf(ref), { kind, apiVersion });
  }

  if (objects && objects.expand !== "none" && !podOwners.isDisjointFrom(new Set(wanted.keys()))) {
    wanted.set(kindKeyOf(pod), pod);
  }

  const hiddenKinds = new Set<string>();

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
