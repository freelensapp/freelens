/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { extensionDataFolderChannel } from "../common/channels";

/**
 * Answers with the data folder of an extension by its store name, which main
 * names and creates. Rejects with the message of main when main fails.
 */
export type RequestExtensionDataFolder = (storeName: string) => Promise<string>;

const requestExtensionDataFolderInjectable = getInjectable({
  id: "request-extension-data-folder",
  instantiate: (di): RequestExtensionDataFolder => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return async (storeName) => {
      const result = await requestFromChannel(extensionDataFolderChannel, storeName);

      if (!result.callWasSuccessful) {
        throw new Error(result.error);
      }

      return result.response;
    };
  },
});

export default requestExtensionDataFolderInjectable;
