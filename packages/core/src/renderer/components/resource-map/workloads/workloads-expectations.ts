/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { ResourceMapExpectations } from "../types";

interface Workload {
  readonly spec?: { readonly replicas?: number };
  readonly status?: { readonly desiredNumberScheduled?: number };
}

const pods: ResourceMapExpectations = { after: { what: "pods", kinds: [{ kind: "Pod", apiVersion: "v1" }] } };

/** Of a Deployment or a StatefulSet. A quota or an admission webhook can keep all of its pods away. */
export const expectsOfReplicas = ({ spec }: Workload): ResourceMapExpectations =>
  (spec?.replicas ?? 1) > 0 ? pods : {};

/** A DaemonSet wants no pods when no node matches it. */
export const expectsOfDaemonSet = ({ status }: Workload): ResourceMapExpectations =>
  (status?.desiredNumberScheduled ?? 0) > 0 ? pods : {};
