/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { constants } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import { readFolderFilesInjectionToken } from "../common/read-folder-files";

import type { FolderFile } from "../common/channels";
import type { ReadFolderFiles } from "../common/read-folder-files";

// `O_NONBLOCK` keeps `open` from waiting for a writer, should a named pipe
// take the place of a file after `stat`. Windows has no such flag, nor named
// pipes in a folder.
const readWithoutBlocking = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0);

/**
 * The contents of a regular file, following symbolic links, or `undefined`
 * for anything else. Anything else is not opened before it is known to be a
 * regular file, and is checked again once it is open: reading a named pipe or
 * a device would not end.
 */
async function readRegularFile(filePath: string): Promise<string | undefined> {
  if (!(await stat(filePath)).isFile()) {
    return undefined;
  }

  const handle = await open(filePath, readWithoutBlocking);

  try {
    if (!(await handle.stat()).isFile()) {
      return undefined;
    }

    return await handle.readFile("utf-8");
  } finally {
    await handle.close();
  }
}

const readFolderFilesInjectable = getInjectable({
  id: "read-folder-files",
  instantiate: (di): ReadFolderFiles => {
    const logger = di.inject(loggerInjectionToken);

    return async (folderPath) => {
      const files: FolderFile[] = [];

      for (const name of await readdir(folderPath)) {
        const content = await readRegularFile(path.join(folderPath, name));

        if (content === undefined) {
          logger.warn(`[RESOURCE-STACK]: left out ${name} of ${folderPath}, which is not a regular file`);
        } else {
          files.push([name, content]);
        }
      }

      return files;
    };
  },
  injectionToken: readFolderFilesInjectionToken,
});

export default readFolderFilesInjectable;
