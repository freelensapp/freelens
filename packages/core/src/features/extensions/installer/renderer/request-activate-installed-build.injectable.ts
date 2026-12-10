/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { activateInstalledBuildChannel } from "../common/install-channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestActivateInstalledBuild = ChannelRequester<typeof activateInstalledBuildChannel>;

const requestActivateInstalledBuildInjectable = getInjectable({
  id: "request-activate-installed-build",
  instantiate: (di): RequestActivateInstalledBuild => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestFromChannel(activateInstalledBuildChannel, request);
  },
});

export default requestActivateInstalledBuildInjectable;
