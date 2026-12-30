/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import {
  createCorePersistentStorageInjectionToken,
  getCorePersistentStorageSyncChannelName,
} from "../common/core-storage";
import corePersistentStoragesInjectable from "./core-storages.injectable";
import createPersistentStorageInjectable from "./create.injectable";

import type { CreateCorePersistentStorage } from "../common/core-storage";

/**
 * A core store in main: its file is read and written with `conf`, as an
 * extension store's is, and its sync channels are named by `configName`, so
 * that a frame knows them before it asks for the state.
 */
const createCorePersistentStorageInjectable = getInjectable({
  id: "create-core-persistent-storage",
  instantiate: (di): CreateCorePersistentStorage => {
    const createPersistentStorage = di.inject(createPersistentStorageInjectable);
    const storages = di.inject(corePersistentStoragesInjectable);

    return (params) => {
      const { configName } = params;

      if (storages.has(configName)) {
        throw new Error(`A core store named "${configName}" has already been created`);
      }

      const storage = createPersistentStorage(params, {
        syncChannelName: getCorePersistentStorageSyncChannelName(configName),
        recoverCorruptedFile: true,
      });
      const { promise: whenLoaded, resolve: markLoaded, reject: markFailed } = Promise.withResolvers<void>();

      // Nothing may ever ask for the state, and an unobserved rejection would
      // be reported as unhandled; the load itself still throws to its caller.
      whenLoaded.catch(() => undefined);

      storages.set(configName, {
        whenLoaded,
        toJSON: () => params.toJSON(),
      });

      return {
        loadAndStartSyncing: () => {
          // conf reads the file synchronously, so the state is loaded here.
          try {
            storage.loadAndStartSyncing();
          } catch (error) {
            markFailed(error);
            throw error;
          }

          markLoaded();

          return Promise.resolve();
        },
        stopSyncing: storage.stopSyncing,
      };
    };
  },
  injectionToken: createCorePersistentStorageInjectionToken,
});

export default createCorePersistentStorageInjectable;
