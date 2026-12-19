/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isSyncRequestReply, requestFromChannelSyncInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import ipcRendererInjectable from "../ipc/ipc-renderer.injectable";

import type { RequestFromChannelSync } from "@freelensapp/messaging";

/**
 * Asks main with `ipcRenderer.sendSync`, which blocks the frame until main has
 * answered. No message of another channel is handled while it waits: those
 * that arrive are handled once the task that asked has ended.
 */
const requestFromChannelSyncInjectable = getInjectable({
  id: "request-from-channel-sync",

  instantiate: (di): RequestFromChannelSync => {
    const ipcRenderer = di.inject(ipcRendererInjectable);

    return ((channel, request) => {
      const reply: unknown = ipcRenderer.sendSync(channel.id, request);

      if (!isSyncRequestReply(reply)) {
        throw new Error(`Main has no listener that answers the synchronous channel "${channel.id}"`);
      }

      if (reply.status === "failed") {
        throw new Error(reply.error);
      }

      return reply.response;
    }) as RequestFromChannelSync;
  },

  injectionToken: requestFromChannelSyncInjectionToken,
});

export default requestFromChannelSyncInjectable;
