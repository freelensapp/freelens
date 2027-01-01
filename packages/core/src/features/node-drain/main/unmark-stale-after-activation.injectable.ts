/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { afterClusterActivationInjectionToken } from "../../../main/cluster/after-cluster-activation";
import drainAnnotationInjectable from "./drain-annotation.injectable";

const unmarkStaleNodeDrainsAfterActivationInjectable = getInjectable({
  id: "unmark-stale-node-drains-after-activation",
  instantiate: (di) => {
    const drainAnnotation = di.inject(drainAnnotationInjectable);

    return {
      id: "unmark-stale-node-drains",
      run: (cluster) => drainAnnotation.unmarkStale(cluster),
    };
  },
  injectionToken: afterClusterActivationInjectionToken,
});

export default unmarkStaleNodeDrainsAfterActivationInjectable;
