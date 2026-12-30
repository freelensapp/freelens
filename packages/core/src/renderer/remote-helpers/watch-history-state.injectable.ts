/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { compareStructural, reaction } from "mobx";
import { frameHistoryStateChannel } from "../../features/navigation/scoped-history/common/channels";
import frameClusterIdInjectable from "../../features/navigation/scoped-history/renderer/frame-cluster-id.injectable";
import scopedHistoryInjectable from "../../features/navigation/scoped-history/renderer/scoped-history.injectable";
import matchedClusterIdInjectable from "../navigation/matched-cluster-id.injectable";

import type { FrameHistoryReport } from "../../features/navigation/scoped-history/common/channels";

/**
 * Reports the scoped history of this frame to main, which enables back and
 * forward for the frame the window shows.
 */
const watchHistoryStateInjectable = getInjectable({
  id: "watch-history-state",

  instantiate: (di) => {
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const scopedHistory = di.inject(scopedHistoryInjectable);
    const frameClusterId = di.inject(frameClusterIdInjectable);
    const matchedClusterId = di.inject(matchedClusterIdInjectable);

    return () =>
      reaction(
        (): FrameHistoryReport => ({
          clusterId: frameClusterId,
          shownClusterId: frameClusterId === null ? (matchedClusterId.get() ?? null) : null,
          canGoBack: scopedHistory.canGoBack.get(),
          canGoForward: scopedHistory.canGoForward.get(),
        }),
        (report) => sendMessageToChannel(frameHistoryStateChannel, report),
        { fireImmediately: true, equals: compareStructural },
      );
  },

  causesSideEffects: true,
});

export default watchHistoryStateInjectable;
