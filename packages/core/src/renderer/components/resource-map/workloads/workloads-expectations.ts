/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { KubeObject } from "@freelensapp/kube-object";

import type { ResourceMapExpectations } from "../types";

const pods: ResourceMapExpectations = { after: { what: "pods", kinds: [{ kind: "Pod", apiVersion: "v1" }] } };

/** Of a Deployment or a StatefulSet. A quota or an admission webhook can keep all of its pods away. */
export const expectsOfReplicas = ({ spec }: KubeObject): ResourceMapExpectations =>
  ((spec as { replicas?: number } | undefined)?.replicas ?? 1) > 0 ? pods : {};

/** A DaemonSet wants no pods when no node matches it. */
export const expectsOfDaemonSet = ({ status }: KubeObject): ResourceMapExpectations =>
  ((status as { desiredNumberScheduled?: number } | undefined)?.desiredNumberScheduled ?? 0) > 0 ? pods : {};
