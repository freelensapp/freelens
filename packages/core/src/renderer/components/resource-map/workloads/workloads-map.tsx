/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { expectsOfDaemonSet, expectsOfReplicas } from "./workloads-expectations";

import type { ResourceMapKind } from "../source";

const kinds: ResourceMapKind[] = [
  { kind: "Deployment", apiVersion: "apps/v1", expects: expectsOfReplicas },
  { kind: "StatefulSet", apiVersion: "apps/v1", expects: expectsOfReplicas },
  { kind: "DaemonSet", apiVersion: "apps/v1", expects: expectsOfDaemonSet },
  { kind: "CronJob", apiVersion: "batch/v1" },
  { kind: "Pod", apiVersion: "v1" },
  { kind: "Service", apiVersion: "v1", onlyConnected: true },
  { kind: "ConfigMap", apiVersion: "v1", onlyConnected: true },
  { kind: "Secret", apiVersion: "v1", onlyConnected: true },
  { kind: "PersistentVolumeClaim", apiVersion: "v1", onlyConnected: true },
];

export const WorkloadsMap = () => <ResourceMapPage section="workloads" kinds={kinds} />;
