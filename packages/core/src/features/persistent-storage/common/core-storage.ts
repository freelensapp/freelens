/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";
import { getInjectionToken } from "@ogre-tools/injectable";

import type { Result } from "@freelensapp/utilities";

import type { PersistentStorageParams } from "./create.injectable";

/**
 * A store of the application itself, as opposed to the store of an extension.
 * Main owns its file; a frame gets its state from main and opens no file.
 */
export interface CorePersistentStorage {
  /**
   * Loads the state and starts syncing it with the other process.
   *
   * In main, the state is read from the file before the call returns, so the
   * promise it returns is already resolved. In a frame, the state comes from
   * main, and is there once the promise resolves.
   *
   * Calling it again stops the syncing started by the previous call first.
   */
  loadAndStartSyncing: () => Promise<void>;

  /**
   * Stops the syncing started by {@link CorePersistentStorage.loadAndStartSyncing}.
   * Does nothing when the storage is not syncing.
   */
  stopSyncing: () => void;
}

/**
 * The file of a core store is always in the directory for user data, so the
 * parameters have no `cwd`, and a store with another folder cannot become a
 * core store. The options of `conf` apply in main only.
 */
export type CorePersistentStorageParams<T extends object> = Omit<PersistentStorageParams<T>, "cwd">;

export type CreateCorePersistentStorage = <T extends object>(
  params: CorePersistentStorageParams<T>,
) => CorePersistentStorage;

export const createCorePersistentStorageInjectionToken = getInjectionToken<CreateCorePersistentStorage>({
  id: "create-core-persistent-storage-token",
});

/**
 * The current state of a core store in main, by its `configName`: the
 * `toJSON()` of main's store, not the file. Main refuses a name that is not
 * the name of a core store.
 */
export const corePersistentStorageStateChannel = getRequestChannel<string, Result<object, string>>(
  "core-persistent-storage-state",
);

/**
 * The name the sync channels of a core store carry after their prefix. Those
 * of an extension store carry the path of its file, which is absolute, so the
 * two never meet.
 */
export const getCorePersistentStorageSyncChannelName = (configName: string) => `core:${configName}`;
