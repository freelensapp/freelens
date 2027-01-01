/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { readFolderFilesChannel } from "../common/channels";
import { readFolderFilesInjectionToken } from "../common/read-folder-files";

import type { ReadFolderFiles } from "../common/read-folder-files";

/**
 * Asks main for the files of a folder. Rejects with the message of main when
 * main refuses the folder or fails to read it.
 */
const readFolderFilesInjectable = getInjectable({
  id: "read-folder-files-from-main",
  instantiate: (di): ReadFolderFiles => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return async (folderPath) => {
      const result = await requestFromChannel(readFolderFilesChannel, folderPath);

      if (!result.callWasSuccessful) {
        throw new Error(result.error);
      }

      return result.response;
    };
  },
  injectionToken: readFolderFilesInjectionToken,
});

export default readFolderFilesInjectable;
