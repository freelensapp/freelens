/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { pathKindChannel } from "../common/channel";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestPathKind = ChannelRequester<typeof pathKindChannel>;

const requestPathKindInjectable = getInjectable({
  id: "request-path-kind",
  instantiate: (di): RequestPathKind => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (path) => requestFromChannel(pathKindChannel, path);
  },
});

export default requestPathKindInjectable;
