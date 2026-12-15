/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { enlistSyncRequestChannelListenerInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";

/**
 * Only main answers a synchronous channel: main has no way to block on a
 * frame.
 */
const enlistSyncRequestChannelListenerInjectable = getInjectable({
  id: "enlist-sync-request-channel-listener-for-renderer",

  instantiate: () => (listener) => {
    throw new Error(
      `Tried to enlist synchronous request channel "${listener.channel.id}" in "renderer", but only main answers one.`,
    );
  },

  injectionToken: enlistSyncRequestChannelListenerInjectionToken,
});

export default enlistSyncRequestChannelListenerInjectable;
