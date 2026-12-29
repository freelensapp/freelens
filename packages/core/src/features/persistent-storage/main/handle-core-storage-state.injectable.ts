/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { corePersistentStorageStateChannel } from "../common/core-storage";
import corePersistentStoragesInjectable from "./core-storages.injectable";

import type { Result } from "@freelensapp/utilities";

/**
 * Answers a frame with the state of a core store, as main has it.
 *
 * Main loads every core store before it opens the first window. A request for
 * a store main has created but not loaded yet still waits for the load, rather
 * than answering with a state that was never read from the file, and a load
 * that failed is answered with its error, so the frame does not wait forever.
 */
const handleCorePersistentStorageStateInjectable = getRequestChannelListenerInjectable({
  id: "handle-core-persistent-storage-state",
  channel: corePersistentStorageStateChannel,
  getHandler: (di) => {
    const storages = di.inject(corePersistentStoragesInjectable);

    return async (configName): Promise<Result<object, string>> => {
      if (typeof configName !== "string") {
        return { callWasSuccessful: false, error: "The name of a store must be a string" };
      }

      const storage = storages.get(configName);

      if (!storage) {
        return { callWasSuccessful: false, error: `There is no core store named "${configName}"` };
      }

      try {
        await storage.whenLoaded;
      } catch (error) {
        return { callWasSuccessful: false, error: String(error) };
      }

      return { callWasSuccessful: true, response: storage.toJSON() };
    };
  },
});

export default handleCorePersistentStorageStateInjectable;
