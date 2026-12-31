/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { KubeObject } from "@freelensapp/kube-object";
import { kindKeyOf } from "./kind-key";
import { refOf } from "./object-ref";

import type { ResourceMapExpand } from "./reach";
import type { ResourceMapObjectRef } from "./types";

/** What a map shows in place of every object of its kinds. */
export interface MapObjects {
  readonly refs: readonly ResourceMapObjectRef[];
  readonly expand: ResourceMapExpand;
  /** The namespaces that the map loads, whatever is selected. */
  readonly namespaces: readonly string[];
}

export const toRef = (object: ResourceMapObjectRef | KubeObject): ResourceMapObjectRef =>
  object instanceof KubeObject ? refOf(object) : object;

/** The namespaces of the objects that an object names: a volume is in none, and a binding can name accounts of others. */
const namedNamespacesOf = (object: ResourceMapObjectRef | KubeObject): (string | undefined)[] => {
  if (!(object instanceof KubeObject)) return [];

  switch (kindKeyOf(object)) {
    case "/PersistentVolume":
      return [(object.spec as { claimRef?: { namespace?: string } } | undefined)?.claimRef?.namespace];
    case "rbac.authorization.k8s.io/RoleBinding":
    case "rbac.authorization.k8s.io/ClusterRoleBinding":
      return ((object as { subjects?: readonly { namespace?: string }[] }).subjects ?? []).map(
        ({ namespace }) => namespace,
      );
    default:
      return [];
  }
};

export const mapObjectsOf = (
  objects: readonly (ResourceMapObjectRef | KubeObject)[],
  expand: ResourceMapExpand,
): MapObjects => {
  const refs = objects.map(toRef);
  const namespaces = [
    ...refs.map(({ namespace }) => namespace),
    ...(expand === "related" ? objects.flatMap(namedNamespacesOf) : []),
  ];

  return { refs, expand, namespaces: [...new Set(namespaces.filter((namespace) => namespace !== undefined))].sort() };
};
