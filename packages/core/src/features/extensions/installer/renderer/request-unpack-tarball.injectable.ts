/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { unpackExtensionTarballChannel } from "../common/tarball-channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestUnpackExtensionTarball = ChannelRequester<typeof unpackExtensionTarballChannel>;

const requestUnpackExtensionTarballInjectable = getInjectable({
  id: "request-unpack-extension-tarball",
  instantiate: (di): RequestUnpackExtensionTarball => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(unpackExtensionTarballChannel, request);
  },
});

export default requestUnpackExtensionTarballInjectable;
