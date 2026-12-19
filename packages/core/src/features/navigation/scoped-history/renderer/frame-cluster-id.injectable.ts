/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import hostedClusterIdInjectable from "../../../../renderer/cluster-frame-context/hosted-cluster-id.injectable";
import currentlyInClusterFrameInjectable from "../../../../renderer/routes/currently-in-cluster-frame.injectable";

import type { ClusterId } from "../../../../common/cluster-types";

/**
 * The cluster of this frame, or `null` in the root frame.
 */
const frameClusterIdInjectable = getInjectable({
  id: "frame-cluster-id",

  instantiate: (di): ClusterId | null => {
    if (!di.inject(currentlyInClusterFrameInjectable)) {
      return null;
    }

    return di.inject(hostedClusterIdInjectable) ?? null;
  },
});

export default frameClusterIdInjectable;
