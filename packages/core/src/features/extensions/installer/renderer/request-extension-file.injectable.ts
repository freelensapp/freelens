/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { readExtensionFileChannel } from "../common/install-channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestExtensionFile = ChannelRequester<typeof readExtensionFileChannel>;

const requestExtensionFileInjectable = getInjectable({
  id: "request-extension-file",
  instantiate: (di): RequestExtensionFile => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(readExtensionFileChannel, request);
  },
});

export default requestExtensionFileInjectable;
