/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getSyncRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { extensionPersistentStorageStateChannel } from "../common/extension-storage";
import extensionPersistentStoragesInjectable from "./extension-storages.injectable";
import { parseExtensionStorageStateRequest } from "./parse-extension-storage-state-request";
import readExtensionStoreFileInjectable from "./read-extension-store-file.injectable";

import type { Result } from "@freelensapp/utilities";

import type { ExtensionPersistentStorageState } from "../common/extension-storage";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Answers a frame with the state of an extension store, synchronously.
 *
 * Main does not wait for its own extensions to activate, so either process
 * may load a store first. When main has a store on the file, the answer is the
 * state of that store. When it has none yet, the answer is the file read
 * without writing it, and main sends its state to the frames once its own
 * store has loaded and migrated the file.
 */
const handleExtensionPersistentStorageStateInjectable = getSyncRequestChannelListenerInjectable({
  id: "handle-extension-persistent-storage-state",
  channel: extensionPersistentStorageStateChannel,
  getHandler: (di) => {
    const storages = di.inject(extensionPersistentStoragesInjectable);
    const readExtensionStoreFile = di.inject(readExtensionStoreFileInjectable);
    const logger = di.inject(loggerInjectionToken);

    return (request): Result<ExtensionPersistentStorageState, string> => {
      const parsed = parseExtensionStorageStateRequest(request);

      if (!parsed.callWasSuccessful) {
        logger.warn(`[EXTENSION-STORE]: refused a request for the state of an extension store: ${parsed.error}`);

        return parsed;
      }

      const { extensionName, filePath } = parsed.response;
      const loaded = storages.loaded.get(filePath);

      if (loaded) {
        return { callWasSuccessful: true, response: { path: filePath, state: loaded.toJSON() } };
      }

      try {
        const state = readExtensionStoreFile(parsed.response);

        storages.readForFrames.add(filePath);
        logger.info(`[EXTENSION-STORE]: read ${filePath} of ${extensionName} for a frame, before main loaded it`);

        return { callWasSuccessful: true, response: { path: filePath, state } };
      } catch (error) {
        return { callWasSuccessful: false, error: `Cannot read ${filePath}: ${messageOf(error)}` };
      }
    };
  },
});

export default handleExtensionPersistentStorageStateInjectable;
