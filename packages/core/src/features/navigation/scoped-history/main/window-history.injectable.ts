/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { action, compareStructural, computed, observable, observe } from "mobx";
import clusterFramesInjectable from "../../../../common/cluster-frames.injectable";
import { frameHistoryTraverseChannel, windowHistoryStateChannel } from "../common/channels";
import { WindowHistory } from "./window-history";

import type { IComputedValue } from "mobx";

import type { FrameHistoryReport, HistoryDirection } from "../common/channels";

export interface WindowHistoryController {
  report: (report: FrameHistoryReport) => void;
  traverse: (direction: HistoryDirection) => void;
  canGoBack: IComputedValue<boolean>;
  canGoForward: IComputedValue<boolean>;
}

const windowHistoryInjectable = getInjectable({
  id: "window-history",

  instantiate: (di): WindowHistoryController => {
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const clusterFrames = di.inject(clusterFramesInjectable);
    const windowHistory = new WindowHistory();

    const state = observable.box(windowHistory.state, { equals: compareStructural });

    const sendState = action(() => {
      state.set(windowHistory.state);
      sendMessageToChannel(windowHistoryStateChannel, windowHistory.state);
    });

    // A cluster frame that goes away takes its history with it.
    observe(clusterFrames, (change) => {
      if (change.type === "delete") {
        windowHistory.forgetCluster(change.name);
        sendState();
      }
    });

    return {
      report: (report) => {
        windowHistory.report(report);
        sendState();
      },

      traverse: (direction) => {
        sendMessageToChannel(frameHistoryTraverseChannel, {
          direction,
          clusterId: windowHistory.target,
        });
      },

      canGoBack: computed(() => state.get().canGoBack),
      canGoForward: computed(() => state.get().canGoForward),
    };
  },
});

export default windowHistoryInjectable;
