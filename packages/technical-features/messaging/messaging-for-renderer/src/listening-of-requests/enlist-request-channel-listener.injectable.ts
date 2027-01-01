/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { enlistRequestChannelListenerInjectionToken } from "@freelensapp/messaging";
/* c8 ignore start */
import { getInjectable } from "@ogre-tools/injectable";

const enlistRequestChannelListenerInjectable = getInjectable({
  id: "enlist-request-channel-listener-for-renderer",

  instantiate: () => (listener) => {
    throw new Error(
      `Tried to enlist request channel "${listener.channel.id}" in "renderer", but requesting it's not supported yet.`,
    );
  },

  injectionToken: enlistRequestChannelListenerInjectionToken,
});

export default enlistRequestChannelListenerInjectable;
/* c8 ignore end */
