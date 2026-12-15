/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { frameHistoryTraverseChannel } from "../common/channels";
import frameClusterIdInjectable from "./frame-cluster-id.injectable";
import scopedHistoryInjectable from "./scoped-history.injectable";

const frameHistoryTraverseListenerInjectable = getMessageChannelListenerInjectable({
  id: "renderer",
  channel: frameHistoryTraverseChannel,

  getHandler: (di) => {
    const scopedHistory = di.inject(scopedHistoryInjectable);
    const frameClusterId = di.inject(frameClusterIdInjectable);

    return ({ direction, clusterId }) => {
      if (clusterId === frameClusterId) {
        scopedHistory.go(direction);
      }
    };
  },
});

export default frameHistoryTraverseListenerInjectable;
