/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { accessControlMapKinds } from "../access-control/access-control-map-kinds";
import { kindKeyOf } from "../kind-key";
import { networkMapKinds } from "../network/network-map-kinds";
import { storageMapKinds } from "../storage/storage-map-kinds";
import { expectsOfDaemonSet, expectsOfReplicas } from "../workloads/workloads-expectations";

import type { ResourceMapKind } from "../source";
import type { ResourceMapKindRef } from "../types";

const deployment: ResourceMapKind = { kind: "Deployment", apiVersion: "apps/v1", expects: expectsOfReplicas };
const statefulSet: ResourceMapKind = { kind: "StatefulSet", apiVersion: "apps/v1", expects: expectsOfReplicas };
const daemonSet: ResourceMapKind = { kind: "DaemonSet", apiVersion: "apps/v1", expects: expectsOfDaemonSet };
const jobs: ResourceMapKind[] = [
  { kind: "CronJob", apiVersion: "batch/v1" },
  { kind: "Job", apiVersion: "batch/v1" },
];

/** What leads to the pods of a workload. */
const beforePods: ResourceMapKind[] = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
  { kind: "Service", apiVersion: "v1" },
];

/** The pods of a workload and what they use. The account is on the map, but not what it may do. */
const podsAndUsed: ResourceMapKind[] = [
  { kind: "Pod", apiVersion: "v1" },
  { kind: "ConfigMap", apiVersion: "v1" },
  { kind: "Secret", apiVersion: "v1" },
  { kind: "ServiceAccount", apiVersion: "v1" },
  { kind: "PersistentVolumeClaim", apiVersion: "v1" },
  { kind: "PersistentVolume", apiVersion: "v1" },
  { kind: "StorageClass", apiVersion: "storage.k8s.io/v1" },
];

/**
 * What the map in the details of an object looks for around it, by the kind of the object. Only kinds whose connections
 * have several levels are here, and none on which too much depends, such as a StorageClass or a Node.
 */
const kindsAround = new Map<string, readonly ResourceMapKind[]>([
  ["apps/Deployment", [...beforePods, deployment, ...podsAndUsed]],
  ["apps/StatefulSet", [...beforePods, statefulSet, ...podsAndUsed]],
  ["apps/DaemonSet", [...beforePods, daemonSet, ...podsAndUsed]],
  ["batch/CronJob", [...jobs, ...podsAndUsed]],
  ["batch/Job", [...jobs, ...podsAndUsed]],
  ["/Pod", [...beforePods, deployment, statefulSet, daemonSet, ...jobs, ...podsAndUsed]],
  ["/Service", networkMapKinds],
  ["networking.k8s.io/Ingress", networkMapKinds],
  ["/PersistentVolumeClaim", storageMapKinds],
  ["/PersistentVolume", storageMapKinds],
  ["/ServiceAccount", accessControlMapKinds],
  ["rbac.authorization.k8s.io/Role", accessControlMapKinds],
  ["rbac.authorization.k8s.io/RoleBinding", accessControlMapKinds],
]);

export const detailsMapKindsOf = (object: ResourceMapKindRef) => kindsAround.get(kindKeyOf(object));
