/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { stageExtensionTarballChannel } from "../common/install-channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestStageExtensionTarball = ChannelRequester<typeof stageExtensionTarballChannel>;

const requestStageExtensionTarballInjectable = getInjectable({
  id: "request-stage-extension-tarball",
  instantiate: (di): RequestStageExtensionTarball => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(stageExtensionTarballChannel, request);
  },
});

export default requestStageExtensionTarballInjectable;
