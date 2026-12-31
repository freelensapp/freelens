/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";
import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";

/**
 * What the renderer may ask main about the bearer token of the Prometheus of an OpenShift cluster. No operation gives
 * the token back: only main reads it, when it sends a query to `directUrl`.
 */
export type OpenShiftPrometheusTokenRequest =
  | { operation: "status"; clusterId: ClusterId; directUrl: string }
  | { operation: "set"; clusterId: ClusterId; directUrl: string; token: string }
  | { operation: "delete"; clusterId: ClusterId };

export const openShiftPrometheusTokenChannel = getRequestChannel<OpenShiftPrometheusTokenRequest, SecretResponse>(
  "openshift-prometheus-token",
);
