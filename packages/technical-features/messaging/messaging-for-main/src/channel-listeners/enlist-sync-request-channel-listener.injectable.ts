/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { enlistSyncRequestChannelListenerInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import ipcMainInjectable from "../ipc-main/ipc-main.injectable";

import type { EnlistSyncRequestChannelListener, SyncRequestReply } from "@freelensapp/messaging";

import type { IpcMainEvent } from "electron";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Answers `ipcRenderer.sendSync` of any frame, the root frame and the frame of
 * a cluster alike: Electron sends the event of every frame of a window to
 * `ipcMain`. The frame waits until `returnValue` is set, so it is set on every
 * path, the error of the handler included, and the frame throws that error
 * again.
 */
const enlistSyncRequestChannelListenerInjectable = getInjectable({
  id: "enlist-sync-request-channel-listener-for-main",

  instantiate: (di): EnlistSyncRequestChannelListener => {
    const ipcMain = di.inject(ipcMainInjectable);

    return ({ channel, handler }) => {
      const nativeOnCallback = (event: IpcMainEvent, request: unknown) => {
        let reply: SyncRequestReply<unknown>;

        try {
          reply = { status: "answered", response: handler(request as never) };
        } catch (error) {
          reply = { status: "failed", error: messageOf(error) };
        }

        event.returnValue = reply;
      };

      ipcMain.on(channel.id, nativeOnCallback);

      return () => {
        ipcMain.off(channel.id, nativeOnCallback);
      };
    };
  },

  injectionToken: enlistSyncRequestChannelListenerInjectionToken,
});

export default enlistSyncRequestChannelListenerInjectable;
