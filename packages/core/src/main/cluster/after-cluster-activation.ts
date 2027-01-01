/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { Cluster } from "../../common/cluster/cluster";

/**
 * Work to do once a cluster has connected and is accessible. It runs in the background: the
 * activation neither waits for it nor fails with it.
 */
export interface AfterClusterActivation {
  readonly id: string;
  run(cluster: Cluster): Promise<void>;
}

export const afterClusterActivationInjectionToken = getInjectionToken<AfterClusterActivation>({
  id: "after-cluster-activation",
});
