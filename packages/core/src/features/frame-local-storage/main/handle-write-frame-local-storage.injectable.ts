/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import writeJsonFileInjectable from "../../../common/fs/write-json-file.injectable";
import { writeFrameLocalStorageChannel } from "../common/channels";
import withFrameLocalStorageFileLockInjectable from "./lock-frame-local-storage-file.injectable";
import { frameLocalStorageLogPrefix } from "./log-prefix";
import resolveFrameLocalStorageFileInjectable from "./resolve-frame-local-storage-file.injectable";

import type { Result } from "@freelensapp/utilities";

const handleWriteFrameLocalStorageInjectable = getRequestChannelListenerInjectable({
  id: "handle-write-frame-local-storage",
  channel: writeFrameLocalStorageChannel,
  getHandler: (di) => {
    const resolveFrameLocalStorageFile = di.inject(resolveFrameLocalStorageFileInjectable);
    const withFrameLocalStorageFileLock = di.inject(withFrameLocalStorageFileLockInjectable);
    const writeJsonFile = di.inject(writeJsonFileInjectable);
    const logger = di.inject(loggerInjectionToken);

    return (request) => {
      if (typeof request !== "object" || request === null) {
        return Promise.resolve({ callWasSuccessful: false, error: "The request is not an object." });
      }

      const { storage, state } = request;
      const file = resolveFrameLocalStorageFile(storage);

      if (!file.callWasSuccessful) {
        return Promise.resolve(file);
      }

      if (typeof state !== "object" || state === null || Array.isArray(state)) {
        return Promise.resolve({ callWasSuccessful: false, error: "The state is not an object." });
      }

      const filePath = file.response;

      // Queued before the first await, so the writes of one file keep the
      // order in which their requests arrived
      return withFrameLocalStorageFileLock(filePath, async (): Promise<Result<void, string>> => {
        try {
          logger.info(`${frameLocalStorageLogPrefix} saving ${filePath}`);
          await writeJsonFile(filePath, state);

          return { callWasSuccessful: true };
        } catch (error) {
          return { callWasSuccessful: false, error: String(error) };
        }
      });
    };
  },
});

export default handleWriteFrameLocalStorageInjectable;
