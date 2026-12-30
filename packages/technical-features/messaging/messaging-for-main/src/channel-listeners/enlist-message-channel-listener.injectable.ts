/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { enlistMessageChannelListenerInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import ipcMainInjectable from "../ipc-main/ipc-main.injectable";

import type { IpcMainEvent } from "electron";

const enlistMessageChannelListenerInjectable = getInjectable({
  id: "enlist-message-channel-listener",

  instantiate: (di) => {
    const ipcMain = di.inject(ipcMainInjectable);

    return ({ channel, handler }) => {
      const nativeOnCallback = (nativeEvent: IpcMainEvent, message: any) => {
        handler(message, { frameId: nativeEvent.frameId, processId: nativeEvent.processId });
      };

      ipcMain.on(channel.id, nativeOnCallback);

      return () => {
        ipcMain.off(channel.id, nativeOnCallback);
      };
    };
  },

  injectionToken: enlistMessageChannelListenerInjectionToken,
});

export default enlistMessageChannelListenerInjectable;
