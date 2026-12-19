/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { extensionDataFolderChannel } from "../common/channels";
import ensureHashedDirectoryForExtensionInjectable from "./ensure-hashed-directory-for-extension.injectable";

const handleExtensionDataFolderInjectable = getRequestChannelListenerInjectable({
  id: "handle-extension-data-folder",
  channel: extensionDataFolderChannel,
  getHandler: (di) => {
    const ensureHashedDirectoryForExtension = di.inject(ensureHashedDirectoryForExtensionInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async (storeName) => {
      // The store name is only hashed into the name of the folder, so it never
      // becomes a part of the path
      if (typeof storeName !== "string") {
        return { callWasSuccessful: false, error: "The store name of an extension must be a string" };
      }

      try {
        return { callWasSuccessful: true, response: await ensureHashedDirectoryForExtension(storeName) };
      } catch (error) {
        logger.error(`[EXTENSION-DATA-FOLDER]: failed to create the data folder of ${storeName}`, error);

        return { callWasSuccessful: false, error: error instanceof Error ? error.message : String(error) };
      }
    };
  },
});

export default handleExtensionDataFolderInjectable;
