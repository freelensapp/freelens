/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { enlistMessageChannelListenerInjectionToken, sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { disposer, isPromiseLike } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { isEqual, kebabCase } from "es-toolkit";
import { reaction } from "mobx";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import getBasenameOfPathInjectable from "../../../common/path/get-basename.injectable";
import getConfigurationFileModelInjectable from "../../../main/get-configuration-file-model/get-configuration-file-model.injectable";
import { persistentStorageIpcChannelPrefixesInjectionToken } from "../common/channel-prefix";
import { recoverCorruptedConfigFile } from "./recover-corrupted-config-file";
import { persistStateToConfigInjectionToken } from "./save-to-file";

import type { MessageChannel } from "@freelensapp/messaging";

import type Config from "conf";
import type { Options } from "conf";

import type { PersistentStorage, PersistentStorageParams } from "../common/storage";

export interface PersistentStorageSyncOptions {
  /**
   * The name the sync channels of the storage carry after their prefix. The
   * path of the file when not given, which is what an extension store gets.
   */
  readonly syncChannelName?: string;

  /**
   * Called with the path of the file once the state is loaded and the storage
   * listens on its sync channel, on every load.
   */
  readonly onLoaded?: (filePath: string) => void;

  /**
   * Whether to move a file that is not valid JSON aside before opening the
   * store. Core stores use this so one damaged file cannot abort startup;
   * extension stores keep conf's failure behavior.
   */
  readonly recoverCorruptedFile?: boolean;
}

export type CreatePersistentStorage = <T extends object>(
  params: PersistentStorageParams<T>,
  syncOptions?: PersistentStorageSyncOptions,
) => PersistentStorage;

const createPersistentStorageInjectable = getInjectable({
  id: "create-persistent-storage",
  instantiate: (di): CreatePersistentStorage => {
    const directoryForUserData = di.inject(directoryForUserDataInjectable);
    const getConfigurationFileModel = di.inject(getConfigurationFileModelInjectable);
    const logger = di.inject(loggerInjectionToken);
    const getBasenameOfPath = di.inject(getBasenameOfPathInjectable);
    const ipcChannelPrefixes = di.inject(persistentStorageIpcChannelPrefixesInjectionToken);
    const persistStateToConfig = di.inject(persistStateToConfigInjectionToken);
    const enlistMessageChannelListener = di.inject(enlistMessageChannelListenerInjectionToken);
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);

    return <T extends object>(
      rawParams: PersistentStorageParams<T>,
      { syncChannelName, onLoaded, recoverCorruptedFile = false }: PersistentStorageSyncOptions = {},
    ) => {
      const { fromStore, toJSON, syncOptions, migrations, defaults, cwd = directoryForUserData, ...params } = rawParams;
      const displayName = kebabCase(params.configName).toUpperCase();
      let stopCurrentSync: (() => void) | undefined;

      const stopSyncing = () => {
        stopCurrentSync?.();
        stopCurrentSync = undefined;
      };

      const loadAndStartSyncing = () => {
        // A second sync on the same state would send back every change the
        // first one receives, which the other process sends back again.
        stopSyncing();

        logger.info(`[${displayName}]: LOADING ...`);

        if (recoverCorruptedFile) {
          const recovery = recoverCorruptedConfigFile({ cwd, ...params });

          if (recovery && "backupPath" in recovery) {
            logger.warn(
              `[${displayName}]: corrupted configuration file ${recovery.filePath} was moved to ${recovery.backupPath}; loading defaults`,
            );
          } else if (recovery) {
            logger.error(
              `[${displayName}]: corrupted configuration file ${recovery.filePath} could not be moved aside`,
              recovery.error,
            );
          }
        }

        const config = getConfigurationFileModel<T & Record<string, unknown>>({
          projectName: "lens",
          cwd,
          migrations: migrations as Options<T & Record<string, unknown>>["migrations"],
          defaults: defaults as Options<T & Record<string, unknown>>["defaults"],
          ...params,
        }) as Config<T>;

        const res = fromStore(config.store);

        if (isPromiseLike(res)) {
          logger.error(
            `${displayName} extends BaseStore<T>'s fromStore method returns a Promise or promise-like object. This is an error and must be fixed.`,
          );
        }

        logger.info(`[${displayName}]: LOADED from ${config.path}`);

        const syncDisposers = disposer();
        const channelName = syncChannelName ?? config.path;
        const sendChannel: MessageChannel<T> = {
          id: `${ipcChannelPrefixes.remote}:${channelName}`,
        };
        const receiveChannel: MessageChannel<T> = {
          id: `${ipcChannelPrefixes.local}:${channelName}`,
        };
        const name = getBasenameOfPath(config.path);

        // Main applies what a frame sends and syncs it back to every frame, the
        // sender included, which finds it equal and applies nothing.
        syncDisposers.push(
          reaction(
            () => toJSON(),
            (model) => {
              persistStateToConfig(config, model);
              sendMessageToChannel(sendChannel, model);
            },
            syncOptions,
          ),
          enlistMessageChannelListener({
            id: "persistent-storage-sync",
            channel: receiveChannel,
            handler: (model) => {
              logger.silly(`[${displayName}]: syncing ${name}`, { model });

              // todo: use "resourceVersion" if merge required (to avoid equality checks => better performance)
              if (!isEqual(toJSON(), model)) {
                fromStore(model);
              }
            },
          }),
        );

        stopCurrentSync = () => syncDisposers();

        onLoaded?.(config.path);
      };

      return {
        loadAndStartSyncing,
        stopSyncing,
      };
    };
  },
});

export default createPersistentStorageInjectable;
