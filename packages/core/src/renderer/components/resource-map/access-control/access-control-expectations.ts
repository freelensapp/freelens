/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isBuiltIn } from "../build-graph";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapExpectations } from "../types";

/** The subjects that a binding names are on the map, also those that do not exist. */
export const expectsOfBinding = (binding: KubeObject): ResourceMapExpectations =>
  isBuiltIn(binding) || (binding as { subjects?: readonly object[] }).subjects?.length
    ? {}
    : { before: { what: "subject", kinds: [{ kind: "ServiceAccount", apiVersion: "v1" }] } };

export const expectsOfRole = (role: KubeObject): ResourceMapExpectations =>
  isBuiltIn(role)
    ? {}
    : { before: { what: "binding", kinds: [{ kind: "RoleBinding", apiVersion: "rbac.authorization.k8s.io/v1" }] } };
