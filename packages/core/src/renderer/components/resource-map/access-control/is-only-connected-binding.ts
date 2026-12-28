/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isBuiltIn } from "../build-graph";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapScope } from "../types";

/**
 * A binding of users and groups alone, such as the one that makes a group the admins of the cluster, belongs to no
 * namespace, so it would be out of place among the objects of a selected one.
 */
export const isOnlyConnectedBinding = (binding: KubeObject, { isWholeCluster }: ResourceMapScope) =>
  !isWholeCluster || isBuiltIn(binding);
