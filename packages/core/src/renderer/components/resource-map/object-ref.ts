/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { groupOf } from "./kind-key";

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapObjectRef } from "./types";

/** The id of a node: the version is not part of it, as one object is served in every version of its kind. */
export const nodeId = ({ apiVersion, kind, name, namespace }: ResourceMapObjectRef) =>
  `${groupOf(apiVersion)}/${kind}/${namespace ?? ""}/${name}`;

export const refOf = (object: KubeObject): ResourceMapObjectRef => ({
  apiVersion: object.apiVersion,
  kind: object.kind,
  name: object.getName(),
  namespace: object.getNs(),
});
