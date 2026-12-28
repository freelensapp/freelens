/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { expectsOfIngress, expectsOfService } from "./network-expectations";

import type { ResourceMapKind } from "../source";

const kinds: ResourceMapKind[] = [
  { kind: "Ingress", apiVersion: "networking.k8s.io/v1", expects: expectsOfIngress },
  { kind: "Service", apiVersion: "v1", expects: expectsOfService },
  { kind: "Deployment", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "StatefulSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "DaemonSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "Pod", apiVersion: "v1", onlyConnected: true },
];

export const NetworkMap = () => <ResourceMapPage section="network" kinds={kinds} />;
