/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";

/**
 * What the renderer may ask main about the token or the password for the external URL of the Prometheus of a cluster. No
 * operation gives the secret back: only main reads it, when it sends a query.
 */
export type ExternalPrometheusSecretRequest =
  | { operation: "status"; clusterId: ClusterId; externalUrl: string }
  | { operation: "set"; clusterId: ClusterId; externalUrl: string; secret: string }
  | { operation: "delete"; clusterId: ClusterId };

export interface ExternalPrometheusSecretStatus {
  /** Whether the system has a secret store to encrypt with. Without one, no secret can be stored. */
  isAvailable: boolean;
  /** Whether a secret is stored for the host of the URL. */
  isStored: boolean;
}

/** The status after the operation, or why it failed. */
export type ExternalPrometheusSecretResponse =
  ({ status: "fulfilled" } & ExternalPrometheusSecretStatus) | { status: "rejected"; message: string };

export const externalPrometheusSecretChannel = getRequestChannel<
  ExternalPrometheusSecretRequest,
  ExternalPrometheusSecretResponse
>("external-prometheus-secret");
