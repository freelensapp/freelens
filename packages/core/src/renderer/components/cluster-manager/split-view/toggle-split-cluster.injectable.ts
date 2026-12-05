/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { action } from "mobx";
import requestClusterActivationInjectable from "../../../../features/cluster/activation/renderer/request-activation.injectable";
import clusterFrameHandlerInjectable from "../cluster-frame-handler.injectable";
import splitClusterIdsInjectable, { maxSplitPanes } from "./split-cluster-ids.injectable";

import type { ClusterId } from "../../../../common/cluster-types";

export type ToggleSplitCluster = (clusterId: ClusterId) => void;

const toggleSplitClusterInjectable = getInjectable({
  id: "toggle-split-cluster",
  instantiate: (di): ToggleSplitCluster => {
    const splitClusterIds = di.inject(splitClusterIdsInjectable);
    const clusterFrames = di.inject(clusterFrameHandlerInjectable);
    const requestClusterActivation = di.inject(requestClusterActivationInjectable);

    return action((clusterId) => {
      if (splitClusterIds.remove(clusterId)) {
        if (splitClusterIds.length < 2) {
          splitClusterIds.clear();
        }

        return;
      }

      const visibleClusterId = clusterFrames.visibleClusterId;

      // Starting a split keeps the cluster on screen as its first pane.
      if (splitClusterIds.length === 0 && visibleClusterId && visibleClusterId !== clusterId) {
        splitClusterIds.push(visibleClusterId);
      }

      if (splitClusterIds.length >= maxSplitPanes) {
        return;
      }

      splitClusterIds.push(clusterId);
      requestClusterActivation({ clusterId });
      clusterFrames.initView(clusterId);
    });
  },
});

export default toggleSplitClusterInjectable;
