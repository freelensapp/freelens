/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { uninstallExtensionChannel } from "../common/channels";

import type { ChannelRequester } from "@freelensapp/messaging";

export type RequestUninstallExtension = ChannelRequester<typeof uninstallExtensionChannel>;

const requestUninstallExtensionInjectable = getInjectable({
  id: "request-uninstall-extension",
  instantiate: (di): RequestUninstallExtension => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (extensionId) => requestFromChannel(uninstallExtensionChannel, extensionId);
  },
});

export default requestUninstallExtensionInjectable;
