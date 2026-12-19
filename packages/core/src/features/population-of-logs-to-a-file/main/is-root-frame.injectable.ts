/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { webFrameMain } from "electron";
import freelensProxyPortInjectable from "../../../main/freelens-proxy/freelens-proxy-port.injectable";

import type { LogSender } from "./log-sender";

export type IsRootFrame = (sender: LogSender) => boolean;

/**
 * Whether the sender is the root frame of the application window: a top-level
 * frame on the origin the application window loads. Electron gives the frame
 * and its origin, so the frame cannot claim to be the root frame.
 */
const isRootFrameInjectable = getInjectable({
  id: "is-root-frame",
  instantiate: (di): IsRootFrame => {
    const freelensProxyPort = di.inject(freelensProxyPortInjectable);

    return ({ processId, frameId }) => {
      const frame = webFrameMain.fromId(processId, frameId);

      if (!frame || frame.detached || frame.parent !== null) {
        return false;
      }

      try {
        return frame.origin === new URL(`https://renderer.freelens.app:${freelensProxyPort.get()}`).origin;
      } catch {
        // No port yet means no application window yet
        return false;
      }
    };
  },
  causesSideEffects: true,
});

export default isRootFrameInjectable;
