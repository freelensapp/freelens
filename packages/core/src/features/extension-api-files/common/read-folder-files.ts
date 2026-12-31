/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectionToken } from "@ogre-tools/injectable";

import type { FolderFile } from "./channels";

/**
 * Reads the regular files directly in a folder, in the order the directory
 * lists them, and leaves out anything else. Rejects when the folder cannot be
 * read.
 */
export type ReadFolderFiles = (folderPath: string) => Promise<FolderFile[]>;

export const readFolderFilesInjectionToken = getInjectionToken<ReadFolderFiles>({
  id: "read-folder-files-injection-token",
});
