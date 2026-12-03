/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannel, getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import frameIdsInjectable, { toFrameIdKey } from "./frameIds.injectable";

const frameCommunicationAdminChannel = getMessageChannel<undefined>("frame-communication-admin-channel");

const allowCommunicationListenerInjectable = getMessageChannelListenerInjectable({
  id: "allow-communication",
  channel: frameCommunicationAdminChannel,

  getHandler: (di) => {
    const frameIds = di.inject(frameIdsInjectable);

    return (_, data) => {
      if (data) {
        const { frameId, processId } = data;

        frameIds.set(toFrameIdKey({ frameId, processId }), { frameId, processId });
      }
    };
  },
});

export default allowCommunicationListenerInjectable;
