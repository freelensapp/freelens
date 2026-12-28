/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "../kind-key";
import { expectsOfClaim } from "../storage/storage-expectations";
import { expectsOfReplicas } from "../workloads/workloads-expectations";

import type { ResourceMapKind } from "../kinds";
import type { ResourceMapKindRef } from "../types";

const storage: ResourceMapKind[] = [
  { kind: "PersistentVolumeClaim", apiVersion: "v1", expects: expectsOfClaim },
  { kind: "PersistentVolume", apiVersion: "v1" },
  { kind: "StorageClass", apiVersion: "storage.k8s.io/v1" },
];

// The ConfigMaps and the Secrets are drawn by their names, without a kind here.
const aroundWorkload: ResourceMapKind[] = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
  { kind: "Service", apiVersion: "v1" },
  { kind: "Pod", apiVersion: "v1" },
  { kind: "ServiceAccount", apiVersion: "v1" },
  ...storage,
];

/** What the map in the details of an object looks for around it, by the kind of the object. */
const kindsAround = new Map<string, readonly ResourceMapKind[]>([
  ["apps/Deployment", [{ kind: "Deployment", apiVersion: "apps/v1", expects: expectsOfReplicas }, ...aroundWorkload]],
  ["apps/StatefulSet", [{ kind: "StatefulSet", apiVersion: "apps/v1", expects: expectsOfReplicas }, ...aroundWorkload]],
  [
    "/PersistentVolumeClaim",
    [
      { kind: "Deployment", apiVersion: "apps/v1" },
      { kind: "StatefulSet", apiVersion: "apps/v1" },
      { kind: "DaemonSet", apiVersion: "apps/v1" },
      { kind: "CronJob", apiVersion: "batch/v1" },
      { kind: "Pod", apiVersion: "v1" },
      ...storage,
    ],
  ],
]);

export const detailsMapKindsOf = (object: ResourceMapKindRef) => kindsAround.get(kindKeyOf(object));
