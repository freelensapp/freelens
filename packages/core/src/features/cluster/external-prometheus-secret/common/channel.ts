/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";
import type { SecretResponse } from "../../../address-bound-secrets/common/secret-status";

/**
 * What the renderer may ask main about the token or the password for the external URL of the Prometheus of a cluster. No
 * operation gives the secret back: only main reads it, when it sends a query.
 */
export type ExternalPrometheusSecretRequest =
  | { operation: "status"; clusterId: ClusterId; externalUrl: string }
  | { operation: "set"; clusterId: ClusterId; externalUrl: string; secret: string }
  | { operation: "delete"; clusterId: ClusterId };

export const externalPrometheusSecretChannel = getRequestChannel<ExternalPrometheusSecretRequest, SecretResponse>(
  "external-prometheus-secret",
);
