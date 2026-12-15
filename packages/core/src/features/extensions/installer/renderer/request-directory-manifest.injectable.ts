/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { readExtensionDirectoryManifestChannel } from "../common/install-channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestExtensionDirectoryManifest = ChannelRequester<typeof readExtensionDirectoryManifestChannel>;

const requestExtensionDirectoryManifestInjectable = getInjectable({
  id: "request-extension-directory-manifest",
  instantiate: (di): RequestExtensionDirectoryManifest => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(readExtensionDirectoryManifestChannel, request);
  },
});

export default requestExtensionDirectoryManifestInjectable;
