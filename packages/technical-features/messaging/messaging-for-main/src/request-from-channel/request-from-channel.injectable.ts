/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { RequestChannel, RequestFromChannel, requestFromChannelInjectionToken } from "@freelensapp/messaging";
/* c8 ignore start */
import { getInjectable } from "@ogre-tools/injectable";

const requestFromChannelInjectable = getInjectable({
  id: "request-from-channel",

  instantiate: () =>
    ((channel: RequestChannel<any, any>) => {
      throw new Error(`Tried to request from channel "${channel.id}" but requesting in "main" it's not supported yet`);
    }) as unknown as RequestFromChannel,

  injectionToken: requestFromChannelInjectionToken,
});

export default requestFromChannelInjectable;
/* c8 ignore stop */
