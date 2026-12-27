/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";

import type { ResourceMapKindRef } from "../types";

const kinds: ResourceMapKindRef[] = [
  { kind: "Deployment", apiVersion: "apps/v1" },
  { kind: "StatefulSet", apiVersion: "apps/v1" },
  { kind: "DaemonSet", apiVersion: "apps/v1" },
  { kind: "CronJob", apiVersion: "batch/v1" },
  { kind: "Pod", apiVersion: "v1" },
];

const connectedKinds: ResourceMapKindRef[] = [
  { kind: "Service", apiVersion: "v1" },
  { kind: "ConfigMap", apiVersion: "v1" },
  { kind: "Secret", apiVersion: "v1" },
  { kind: "PersistentVolumeClaim", apiVersion: "v1" },
];

export const WorkloadsMap = () => <ResourceMapPage id="workloads-map" kinds={kinds} connectedKinds={connectedKinds} />;
