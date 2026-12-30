/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import clusterFramesInjectable from "../../../common/cluster-frames.injectable";
import isRootFrameInjectable from "./is-root-frame.injectable";

import type { LogSender } from "./log-sender";

export type LogFileIdOfSender = (sender: LogSender) => string | undefined;

/**
 * The log file of the frame that sent a line, or `undefined` for a frame main
 * does not know. The frame never names the file.
 */
const logFileIdOfSenderInjectable = getInjectable({
  id: "log-file-id-of-sender",
  instantiate: (di): LogFileIdOfSender => {
    const clusterFrames = di.inject(clusterFramesInjectable);
    const isRootFrame = di.inject(isRootFrameInjectable);

    return (sender) => {
      for (const [clusterId, frame] of clusterFrames) {
        if (frame.frameId === sender.frameId && frame.processId === sender.processId) {
          return `renderer-cluster-${clusterId}-frame`;
        }
      }

      return isRootFrame(sender) ? "renderer-root-frame" : undefined;
    };
  },
});

export default logFileIdOfSenderInjectable;
