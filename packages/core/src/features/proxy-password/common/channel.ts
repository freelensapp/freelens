/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../common/cluster-types";
import type { SecretResponse } from "../../address-bound-secrets/common/secret-status";

/** Whose HTTP proxy a password is for: the one of the preferences, or the one of the settings of a cluster. */
export type ProxyOwner = { kind: "application" } | { kind: "cluster"; clusterId: ClusterId };

/**
 * What the renderer may ask main about the password of an HTTP proxy. No operation gives the password back: only main
 * reads it, when it puts the URL of the proxy together. `url` is the one of the settings, without the password.
 */
export type ProxyPasswordRequest =
  | { operation: "status"; owner: ProxyOwner; url: string }
  | { operation: "set"; owner: ProxyOwner; url: string; password: string }
  | { operation: "delete"; owner: ProxyOwner };

export const proxyPasswordChannel = getRequestChannel<ProxyPasswordRequest, SecretResponse>("proxy-password");
