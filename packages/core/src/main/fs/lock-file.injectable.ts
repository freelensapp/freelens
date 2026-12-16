/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import * as lockFile from "proper-lockfile";

export type ReleaseFileLock = () => Promise<void>;

/**
 * Takes the `proper-lockfile` lock of an existing file, which other processes
 * that use the same library respect, and resolves to its release.
 */
export type LockFile = (filePath: string) => Promise<ReleaseFileLock>;

const lockFileInjectable = getInjectable({
  id: "lock-file",
  instantiate: (): LockFile => (filePath) => lockFile.lock(filePath),
  causesSideEffects: true,
});

export default lockFileInjectable;
