/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { readFolderFilesChannel } from "../common/channels";
import { messageOfError } from "./message-of-error";
import readFolderFilesInjectable from "./read-folder-files.injectable";

/**
 * The folder is any an extension names: one it ships, or one it wrote. Main
 * holds it to the shape of a folder rather than to a directory of the host.
 */
const handleReadFolderFilesInjectable = getRequestChannelListenerInjectable({
  id: "handle-read-folder-files",
  channel: readFolderFilesChannel,
  getHandler: (di) => {
    const readFolderFiles = di.inject(readFolderFilesInjectable);

    return async (folderPath) => {
      if (typeof folderPath !== "string") {
        return { callWasSuccessful: false, error: "The folder is not a string." };
      }

      if (!path.isAbsolute(folderPath)) {
        return { callWasSuccessful: false, error: `${folderPath} is not an absolute path` };
      }

      try {
        return { callWasSuccessful: true, response: await readFolderFiles(folderPath) };
      } catch (error) {
        return { callWasSuccessful: false, error: messageOfError(error) };
      }
    };
  },
});

export default handleReadFolderFilesInjectable;
