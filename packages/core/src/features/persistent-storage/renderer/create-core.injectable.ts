/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import {
  enlistMessageChannelListenerInjectionToken,
  requestFromChannelInjectionToken,
  sendMessageToChannelInjectionToken,
} from "@freelensapp/messaging";
import { isPromiseLike } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { isEqual, kebabCase } from "es-toolkit";
import { reaction } from "mobx";
import { persistentStorageIpcChannelPrefixesInjectionToken } from "../common/channel-prefix";
import {
  corePersistentStorageStateChannel,
  createCorePersistentStorageInjectionToken,
  getCorePersistentStorageSyncChannelName,
} from "../common/core-storage";

import type { MessageChannel } from "@freelensapp/messaging";

import type { CorePersistentStorageParams, CreateCorePersistentStorage } from "../common/core-storage";

/**
 * A core store in a frame. The frame opens no file: it gets the state of
 * main's store, and syncs with it over the channels named by `configName`.
 *
 * The order of loading:
 *
 * 1. It listens on the sync channel before it asks, so no update main sends
 *    after it asked can pass unseen.
 * 2. It asks main for the state.
 * 3. It applies the last update that arrived while it waited, if one did, and
 *    the answer otherwise. Main sends an update for every change of its state,
 *    so an update that arrives before the answer is at least as new as the
 *    answer, and an answer never overwrites it.
 * 4. Only then does it send its own changes to main.
 */
const createCorePersistentStorageInjectable = getInjectable({
  id: "create-core-persistent-storage",
  instantiate: (di): CreateCorePersistentStorage => {
    const logger = di.inject(loggerInjectionToken);
    const ipcChannelPrefixes = di.inject(persistentStorageIpcChannelPrefixesInjectionToken);
    const enlistMessageChannelListener = di.inject(enlistMessageChannelListenerInjectionToken);
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return <T extends object>({ configName, fromStore, toJSON, syncOptions }: CorePersistentStorageParams<T>) => {
      const displayName = kebabCase(configName).toUpperCase();
      const channelName = getCorePersistentStorageSyncChannelName(configName);
      const sendChannel: MessageChannel<T> = {
        id: `${ipcChannelPrefixes.remote}:${channelName}`,
      };
      const receiveChannel: MessageChannel<T> = {
        id: `${ipcChannelPrefixes.local}:${channelName}`,
      };
      let stopCurrentSync: (() => void) | undefined;

      const stopSyncing = () => {
        stopCurrentSync?.();
        stopCurrentSync = undefined;
      };

      const applyFromStore = (data: Partial<T>) => {
        const res = fromStore(data);

        if (isPromiseLike(res)) {
          logger.error(
            `${displayName} extends BaseStore<T>'s fromStore method returns a Promise or promise-like object. This is an error and must be fixed.`,
          );
        }
      };

      const loadAndStartSyncing = async () => {
        // A second sync on the same state would send back every change the
        // first one receives, which main sends back again.
        stopSyncing();

        logger.info(`[${displayName}]: LOADING ...`);

        let isStopped = false;
        let isLoaded = false;
        let latestUpdate: { model: T } | undefined;
        let stopSending: (() => void) | undefined;

        const startSending = () => {
          if (stopSending || isStopped) {
            return;
          }

          stopSending = reaction(
            () => toJSON(),
            (model) => sendMessageToChannel(sendChannel, model),
            syncOptions,
          );
        };

        const pauseSending = () => {
          stopSending?.();
          stopSending = undefined;
        };

        const stopListening = enlistMessageChannelListener({
          id: "persistent-storage-sync",
          channel: receiveChannel,
          handler: (model) => {
            if (!isLoaded) {
              latestUpdate = { model };

              return;
            }

            logger.silly(`[${displayName}]: syncing ${configName}`, { model });

            // What main sends is main's state already, so it is not sent
            // back: the reaction is paused while it applies, and starts again
            // once the reactions its change runs have run.
            pauseSending();

            // todo: use "resourceVersion" if merge required (to avoid equality checks => better performance)
            if (!isEqual(toJSON(), model)) {
              fromStore(model);
            }

            queueMicrotask(startSending);
          },
        });

        stopCurrentSync = () => {
          isStopped = true;
          stopListening();
          pauseSending();
        };

        const answer = await requestFromChannel(corePersistentStorageStateChannel, configName);

        if (isStopped) {
          return;
        }

        if (!answer.callWasSuccessful) {
          stopSyncing();

          throw new Error(`[${displayName}]: main did not send the state of ${configName}: ${answer.error}`);
        }

        applyFromStore(latestUpdate?.model ?? (answer.response as Partial<T>));
        latestUpdate = undefined;
        isLoaded = true;
        startSending();

        logger.info(`[${displayName}]: LOADED from main`);
      };

      return {
        loadAndStartSyncing,
        stopSyncing,
      };
    };
  },
  injectionToken: createCorePersistentStorageInjectionToken,
});

export default createCorePersistentStorageInjectable;
