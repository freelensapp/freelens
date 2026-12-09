/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import AwaitLock from "../../../common/utils/await-lock";

export type WithFrameLocalStorageFileLock = <T>(filePath: string, work: () => Promise<T>) => Promise<T>;

/**
 * Runs the work on a file of the local storage holding the lock of that file,
 * so two reads or writes of one file never overlap, and they run in the order
 * they asked for the lock. Files of different storages do not wait for each
 * other.
 *
 * The lock is asked for synchronously, so a request handler that calls this
 * before its first `await` keeps the order the requests arrived in.
 */
const withFrameLocalStorageFileLockInjectable = getInjectable({
  id: "with-frame-local-storage-file-lock",
  instantiate: (): WithFrameLocalStorageFileLock => {
    const locks = new Map<string, AwaitLock>();

    return async (filePath, work) => {
      let lock = locks.get(filePath);

      if (!lock) {
        lock = new AwaitLock();
        locks.set(filePath, lock);
      }

      await lock.acquireAsync();

      try {
        return await work();
      } finally {
        lock.release();

        // A lock nobody holds or waits for is dropped, so the map holds only busy files
        if (!lock.acquired) {
          locks.delete(filePath);
        }
      }
    };
  },
});

export default withFrameLocalStorageFileLockInjectable;
