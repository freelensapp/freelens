/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { expectsOfClaim } from "./storage-expectations";

import type { ResourceMapKind } from "../source";

const kinds: ResourceMapKind[] = [
  { kind: "PersistentVolumeClaim", apiVersion: "v1", expects: expectsOfClaim },
  { kind: "Deployment", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "StatefulSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "DaemonSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "CronJob", apiVersion: "batch/v1", onlyConnected: true },
  { kind: "Pod", apiVersion: "v1", onlyConnected: true },
  { kind: "PersistentVolume", apiVersion: "v1", onlyConnected: true },
  { kind: "StorageClass", apiVersion: "storage.k8s.io/v1", onlyConnected: true },
];

export const StorageMap = () => <ResourceMapPage section="storage" kinds={kinds} />;
