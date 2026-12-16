/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { ClusterId } from "../../../../common/cluster-types";

export interface KubeconfigContext {
  name: string;
  namespace?: string;
}

/**
 * What the views of a cluster show and decide on from the kubeconfig of the
 * cluster: its current context, and the name and namespace of each context.
 */
export interface ClusterKubeconfigContexts {
  currentContext: string;
  contexts: KubeconfigContext[];
  /**
   * Why the kubeconfig could not be read, or does not validate. A kubeconfig
   * that does not validate still lists the contexts of its valid entries; one
   * that could not be read or parsed lists none.
   */
  error?: string;
}

/**
 * Reads the kubeconfig of a cluster, which main does, as parsing it needs
 * @kubernetes/client-node.
 */
export const clusterKubeconfigContextsChannel = getRequestChannel<ClusterId, ClusterKubeconfigContexts>(
  "cluster-kubeconfig-contexts",
);
