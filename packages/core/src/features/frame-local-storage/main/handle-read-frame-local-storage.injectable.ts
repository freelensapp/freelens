/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import readJsonFileInjectable from "../../../common/fs/read-json-file.injectable";
import { readFrameLocalStorageChannel } from "../common/channels";
import withFrameLocalStorageFileLockInjectable from "./lock-frame-local-storage-file.injectable";
import { frameLocalStorageLogPrefix } from "./log-prefix";
import resolveFrameLocalStorageFileInjectable from "./resolve-frame-local-storage-file.injectable";

import type { Result } from "@freelensapp/utilities";

import type { FrameLocalStorageState } from "../common/channels";

const handleReadFrameLocalStorageInjectable = getRequestChannelListenerInjectable({
  id: "handle-read-frame-local-storage",
  channel: readFrameLocalStorageChannel,
  getHandler: (di) => {
    const resolveFrameLocalStorageFile = di.inject(resolveFrameLocalStorageFileInjectable);
    const withFrameLocalStorageFileLock = di.inject(withFrameLocalStorageFileLockInjectable);
    const readJsonFile = di.inject(readJsonFileInjectable);
    const logger = di.inject(loggerInjectionToken);

    return (storage) => {
      const file = resolveFrameLocalStorageFile(storage);

      if (!file.callWasSuccessful) {
        return Promise.resolve(file);
      }

      const filePath = file.response;

      return withFrameLocalStorageFileLock(filePath, async (): Promise<Result<FrameLocalStorageState, string>> => {
        try {
          const contents = await readJsonFile(filePath);

          return {
            callWasSuccessful: true,
            response: typeof contents === "object" && contents !== null ? (contents as FrameLocalStorageState) : {},
          };
        } catch {
          // A file that is missing or is not JSON leaves the storage empty
          return { callWasSuccessful: true, response: {} };
        } finally {
          logger.info(`${frameLocalStorageLogPrefix} loading finished for ${filePath}`);
        }
      });
    };
  },
});

export default handleReadFrameLocalStorageInjectable;
