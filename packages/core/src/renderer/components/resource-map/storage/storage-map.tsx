/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";

import type { ResourceMapKindRef } from "../types";

const kinds: ResourceMapKindRef[] = [{ kind: "PersistentVolumeClaim", apiVersion: "v1" }];

const connectedKinds: ResourceMapKindRef[] = [
  { kind: "Deployment", apiVersion: "apps/v1" },
  { kind: "StatefulSet", apiVersion: "apps/v1" },
  { kind: "DaemonSet", apiVersion: "apps/v1" },
  { kind: "CronJob", apiVersion: "batch/v1" },
  { kind: "Pod", apiVersion: "v1" },
  { kind: "PersistentVolume", apiVersion: "v1" },
  { kind: "StorageClass", apiVersion: "storage.k8s.io/v1" },
];

export const StorageMap = () => <ResourceMapPage id="storage-map" kinds={kinds} connectedKinds={connectedKinds} />;
