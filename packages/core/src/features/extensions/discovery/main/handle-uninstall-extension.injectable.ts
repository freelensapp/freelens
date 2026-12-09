/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { uninstallExtensionChannel } from "../common/channels";
import extensionDiscoveryInjectable from "./extension-discovery.injectable";

const handleUninstallExtensionInjectable = getRequestChannelListenerInjectable({
  id: "handle-uninstall-extension",
  channel: uninstallExtensionChannel,
  getHandler: (di) => {
    const extensionDiscovery = di.inject(extensionDiscoveryInjectable);

    return async (extensionId) => {
      try {
        await extensionDiscovery.uninstallExtension(extensionId);

        return { callWasSuccessful: true };
      } catch (error) {
        // The message travels as a value: a rejected request would prefix it
        // with Electron's own text, which the user would see.
        return { callWasSuccessful: false, error: error instanceof Error ? error.message : String(error) };
      }
    };
  },
});

export default handleUninstallExtensionInjectable;
