/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { kindKeyOf } from "../kind-key";

import type { ResourceMapKindRef } from "../types";

const storage: ResourceMapKindRef[] = [
  { kind: "PersistentVolumeClaim", apiVersion: "v1" },
  { kind: "PersistentVolume", apiVersion: "v1" },
  { kind: "StorageClass", apiVersion: "storage.k8s.io/v1" },
];

// The ConfigMaps and the Secrets are drawn by their names, without a kind here.
const aroundWorkload: ResourceMapKindRef[] = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
  { kind: "Service", apiVersion: "v1" },
  { kind: "Pod", apiVersion: "v1" },
  { kind: "ServiceAccount", apiVersion: "v1" },
  ...storage,
];

/** What the map in the details of an object looks for around it, by the kind of the object. */
const kindsAround = new Map<string, readonly ResourceMapKindRef[]>([
  ["apps/Deployment", aroundWorkload],
  ["apps/StatefulSet", aroundWorkload],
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
