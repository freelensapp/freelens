/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceMapExpectations, ResourceMapScope } from "../types";

interface RbacObject {
  readonly metadata: { readonly labels?: Readonly<Partial<Record<string, string>>> };
  readonly subjects?: readonly object[];
}

/** Kubernetes makes some roles and bindings in every cluster, whether anything uses them or not. */
const isBuiltIn = ({ metadata }: RbacObject) => metadata.labels?.["kubernetes.io/bootstrapping"] !== undefined;

/** The subjects that a binding names are on the map, also those that do not exist. */
export const expectsOfBinding = (binding: RbacObject): ResourceMapExpectations =>
  isBuiltIn(binding) || binding.subjects?.length
    ? {}
    : { before: { what: "subject", kinds: [{ kind: "ServiceAccount", apiVersion: "v1" }] } };

/**
 * A binding of users and groups alone, such as the one that makes a group the admins of the cluster, belongs to no
 * namespace, so it would be out of place among the objects of a selected one.
 */
export const isOnlyConnectedBinding = (binding: RbacObject, { isWholeCluster }: ResourceMapScope) =>
  !isWholeCluster || isBuiltIn(binding);

export const expectsOfRole = (role: RbacObject): ResourceMapExpectations =>
  isBuiltIn(role)
    ? {}
    : { before: { what: "binding", kinds: [{ kind: "RoleBinding", apiVersion: "rbac.authorization.k8s.io/v1" }] } };
