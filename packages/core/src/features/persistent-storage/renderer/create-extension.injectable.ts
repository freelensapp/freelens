/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import {
  enlistMessageChannelListenerInjectionToken,
  requestFromChannelSyncInjectionToken,
  sendMessageToChannelInjectionToken,
} from "@freelensapp/messaging";
import { isPromiseLike } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { isEqual, kebabCase } from "es-toolkit";
import { reaction } from "mobx";
import { persistentStorageIpcChannelPrefixesInjectionToken } from "../common/channel-prefix";
import {
  createExtensionPersistentStorageInjectionToken,
  extensionPersistentStorageReadOptionKeys,
  extensionPersistentStorageStateChannel,
} from "../common/extension-storage";

import type { MessageChannel } from "@freelensapp/messaging";

import type {
  CreateExtensionPersistentStorage,
  ExtensionPersistentStorageParams,
  ExtensionPersistentStorageReadOptions,
} from "../common/extension-storage";

const getReadOptions = <T extends object>(
  params: ExtensionPersistentStorageParams<T>,
): ExtensionPersistentStorageReadOptions => {
  const options: Record<string, unknown> = {};

  for (const key of extensionPersistentStorageReadOptionKeys) {
    if (params[key] !== undefined) {
      options[key] = params[key];
    }
  }

  return options;
};

/**
 * An extension store in a frame. The frame opens no file: it gets the state
 * from main, and syncs with main over the channels named by the path of the
 * file, as main's store does.
 *
 * The order of loading, all of it in one synchronous task:
 *
 * 1. It asks main with a synchronous request, which blocks the frame until
 *    main answers with the state and the path of the file.
 * 2. It applies the state with `fromStore`, so the state is there when
 *    `loadAndStartSyncing()` returns.
 * 3. It listens on the sync channel of that path.
 * 4. It sends its own changes to main from then on.
 *
 * A message from main is handled in a task of its own, never inside this one,
 * so every update main sends after its answer reaches the listener of step 3.
 *
 * The options that are functions, `migrations` among them, are not sent: they
 * apply in main only.
 */
const createExtensionPersistentStorageInjectable = getInjectable({
  id: "create-extension-persistent-storage",
  instantiate: (di): CreateExtensionPersistentStorage => {
    const logger = di.inject(loggerInjectionToken);
    const ipcChannelPrefixes = di.inject(persistentStorageIpcChannelPrefixesInjectionToken);
    const enlistMessageChannelListener = di.inject(enlistMessageChannelListenerInjectionToken);
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const requestFromChannelSync = di.inject(requestFromChannelSyncInjectionToken);

    return <T extends object>(params: ExtensionPersistentStorageParams<T>) => {
      const { configName, cwd, extensionName, fromStore, toJSON, syncOptions } = params;
      const displayName = kebabCase(configName).toUpperCase();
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

      const loadAndStartSyncing = () => {
        // A second sync on the same state would send back every change the
        // first one receives, which main sends back again.
        stopSyncing();

        logger.info(`[${displayName}]: LOADING ...`);

        const answer = requestFromChannelSync(extensionPersistentStorageStateChannel, {
          extensionName,
          configName,
          cwd,
          options: getReadOptions(params),
        });

        if (!answer.callWasSuccessful) {
          throw new Error(`[${displayName}]: main did not send the state of ${configName}: ${answer.error}`);
        }

        const { path, state } = answer.response;

        applyFromStore(state as Partial<T>);

        const sendChannel: MessageChannel<T> = { id: `${ipcChannelPrefixes.remote}:${path}` };
        const receiveChannel: MessageChannel<T> = { id: `${ipcChannelPrefixes.local}:${path}` };
        let isStopped = false;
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
            logger.silly(`[${displayName}]: syncing ${path}`, { model });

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

        startSending();

        logger.info(`[${displayName}]: LOADED from main, ${path}`);
      };

      return {
        loadAndStartSyncing,
        stopSyncing,
      };
    };
  },
  injectionToken: createExtensionPersistentStorageInjectionToken,
});

export default createExtensionPersistentStorageInjectable;
