/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { toJS } from "mobx";
import { persistentStorageIpcChannelPrefixesInjectionToken } from "../common/channel-prefix";
import createPersistentStorageInjectable from "../common/create.injectable";
import { createExtensionPersistentStorageInjectionToken } from "../common/extension-storage";
import extensionPersistentStoragesInjectable from "./extension-storages.injectable";

import type { CreateExtensionPersistentStorage } from "../common/extension-storage";
import type { LoadedExtensionPersistentStorage } from "./extension-storages.injectable";

/**
 * An extension store in main: `conf` reads, migrates and writes its file, and
 * its sync channels are named by the path of the file.
 *
 * While it syncs, main answers a frame that asks for the state of the same
 * file with the state of this store. When a frame read the file before this
 * store loaded, it sends its state to the frames once it has loaded.
 */
const createExtensionPersistentStorageInjectable = getInjectable({
  id: "create-extension-persistent-storage",
  instantiate: (di): CreateExtensionPersistentStorage => {
    const createPersistentStorage = di.inject(createPersistentStorageInjectable);
    const storages = di.inject(extensionPersistentStoragesInjectable);
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const ipcChannelPrefixes = di.inject(persistentStorageIpcChannelPrefixesInjectionToken);
    const logger = di.inject(loggerInjectionToken);

    return ({ extensionName, ...params }) => {
      const entry: LoadedExtensionPersistentStorage = {
        toJSON: () => toJS(params.toJSON()),
      };
      let registeredPath: string | undefined;

      const unregister = () => {
        if (registeredPath !== undefined && storages.loaded.get(registeredPath) === entry) {
          storages.loaded.delete(registeredPath);
        }

        registeredPath = undefined;
      };

      const storage = createPersistentStorage(params, {
        onLoaded: (filePath) => {
          registeredPath = filePath;
          storages.loaded.set(filePath, entry);

          if (storages.readForFrames.delete(filePath)) {
            logger.info(`[EXTENSION-STORE]: sending the state of ${filePath} of ${extensionName} to the frames`);
            sendMessageToChannel({ id: `${ipcChannelPrefixes.remote}:${filePath}` }, entry.toJSON());
          }
        },
      });

      return {
        loadAndStartSyncing: () => {
          unregister();
          storage.loadAndStartSyncing();
        },
        stopSyncing: () => {
          unregister();
          storage.stopSyncing();
        },
      };
    };
  },
  injectionToken: createExtensionPersistentStorageInjectionToken,
});

export default createExtensionPersistentStorageInjectable;
