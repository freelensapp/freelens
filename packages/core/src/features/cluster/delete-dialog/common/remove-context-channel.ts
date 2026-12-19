/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";

export interface RemoveClusterContextRequest {
  clusterId: ClusterId;
  /**
   * The kubeconfig the dialog named. Main writes only the kubeconfig of the
   * cluster, and refuses the request when this is a different file.
   */
  kubeConfigPath: string;
  /**
   * The context to make the current one, which has to be left in the file.
   * Without it the file keeps its current context.
   */
  newCurrentContext?: string;
}

export const removeClusterContextChannel = getRequestChannel<RemoveClusterContextRequest, void>(
  "remove-cluster-context-from-kubeconfig",
);
