/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { expectsOfBinding, expectsOfRole } from "./access-control-expectations";
import { isOnlyConnectedBinding } from "./is-only-connected-binding";

import type { ResourceMapKind } from "../source";

const rbac = "rbac.authorization.k8s.io/v1";

// The objects of the whole cluster are on the map when they concern the selected namespaces: a cluster has dozens of
// cluster roles and bindings of its own.
const kinds: ResourceMapKind[] = [
  { kind: "ServiceAccount", apiVersion: "v1" },
  { kind: "RoleBinding", apiVersion: rbac, expects: expectsOfBinding },
  { kind: "Role", apiVersion: rbac, expects: expectsOfRole },
  { kind: "ClusterRoleBinding", apiVersion: rbac, onlyConnected: isOnlyConnectedBinding, expects: expectsOfBinding },
  { kind: "ClusterRole", apiVersion: rbac, onlyConnected: true },
  { kind: "User", apiVersion: rbac, onlyConnected: true },
  { kind: "Group", apiVersion: rbac, onlyConnected: true },
  { kind: "Deployment", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "StatefulSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "DaemonSet", apiVersion: "apps/v1", onlyConnected: true },
  { kind: "CronJob", apiVersion: "batch/v1", onlyConnected: true },
  { kind: "Pod", apiVersion: "v1", onlyConnected: true },
];

export const AccessControlMap = () => <ResourceMapPage section="access-control" kinds={kinds} />;
