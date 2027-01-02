/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { observable } from "mobx";

import type { ClusterId } from "../../../../common/cluster-types";

export const maxSplitPanes = 4;

/**
 * Clusters shown side by side while the visible cluster is one of them.
 */
const splitClusterIdsInjectable = getInjectable({
  id: "split-cluster-ids",
  instantiate: () => observable.array<ClusterId>(),
});

export default splitClusterIdsInjectable;
