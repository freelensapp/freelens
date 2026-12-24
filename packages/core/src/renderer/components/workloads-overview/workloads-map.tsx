/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMap } from "../resource-map";

const kinds = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1" },
  { kind: "Service", apiVersion: "v1" },
  { kind: "Deployment", apiVersion: "apps/v1" },
  { kind: "StatefulSet", apiVersion: "apps/v1" },
  { kind: "DaemonSet", apiVersion: "apps/v1" },
  { kind: "CronJob", apiVersion: "batch/v1" },
  { kind: "Pod", apiVersion: "v1" },
];

export const WorkloadsMap = () => <ResourceMap kinds={kinds} data-testid="workloads-map" />;
