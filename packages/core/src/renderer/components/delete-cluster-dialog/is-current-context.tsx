/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { Cluster } from "../../../common/cluster/cluster";
import type { ClusterKubeconfigContexts } from "../../../features/cluster/kubeconfig-contexts/common/channel";

export function isCurrentContext(kubeconfig: Pick<ClusterKubeconfigContexts, "currentContext">, cluster: Cluster) {
  return kubeconfig.currentContext == cluster.contextName.get();
}
