/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { loggerInjectionToken } from "@freelensapp/logger";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { compareStructural, reaction, runInAction, toJS } from "mobx";
import {
  describeFrameLocalStorage,
  readFrameLocalStorageChannel,
  writeFrameLocalStorageChannel,
} from "../../../features/frame-local-storage/common/channels";
import setupAppPathsInjectable from "../../app-paths/setup-app-paths.injectable";
import hostedClusterIdInjectable from "../../cluster-frame-context/hosted-cluster-id.injectable";
import { storageHelperLogPrefix } from "../storage-helper";
import lensLocalStorageStateInjectable from "./state.injectable";
import storageSaveDelayInjectable from "./storage-save-delay.injectable";

import type { FrameLocalStorage } from "../../../features/frame-local-storage/common/channels";

const initializeStateInjectable = getInjectable({
  id: "initialize-lens-local-storage-state",
  instantiate: (di) => ({
    run: async () => {
      const hostedClusterId = di.inject(hostedClusterIdInjectable);
      const lensLocalStorageState = di.inject(lensLocalStorageStateInjectable);
      const requestFromChannel = di.inject(requestFromChannelInjectionToken);
      const logger = di.inject(loggerInjectionToken);
      const storageSaveDelay = di.inject(storageSaveDelayInjectable);

      // Main reads and writes the file of the storage, and builds its path
      const storage: FrameLocalStorage = hostedClusterId
        ? { type: "cluster", clusterId: hostedClusterId }
        : { type: "app" };
      const description = describeFrameLocalStorage(storage);

      try {
        const answer = await requestFromChannel(readFrameLocalStorageChannel, storage);

        if (answer?.callWasSuccessful) {
          runInAction(() => {
            Object.assign(lensLocalStorageState, answer.response);
          });
        } else if (answer) {
          logger.warn(`${storageHelperLogPrefix} loading failed for ${description}: ${answer.error}`);
        }
      } catch {
        // do nothing
      } finally {
        logger.info(`${storageHelperLogPrefix} loading finished for ${description}`);
      }

      reaction(() => toJS(lensLocalStorageState), saveFile, {
        delay: storageSaveDelay, // lazy, avoid excessive writes to fs
        equals: compareStructural, // save only when something really changed
      });

      // Main writes the requests of one storage in the order they are sent
      async function saveFile(state: Record<string, unknown>) {
        let error: unknown;

        try {
          // A request to main is cloned, which fails for the whole state when a
          // value in it has methods of its own, as a port-forward does. Main
          // writes JSON, so it gets what JSON keeps of the state.
          const answer = await requestFromChannel(writeFrameLocalStorageChannel, {
            storage,
            state: JSON.parse(JSON.stringify(state)),
          });

          if (answer && !answer.callWasSuccessful) {
            error = answer.error;
          }
        } catch (requestError) {
          error = requestError;
        }

        if (error !== undefined) {
          logger.error(`${storageHelperLogPrefix} saving failed: ${error}`, { storage: description });
        }
      }
    },
    runAfter: setupAppPathsInjectable,
  }),
  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default initializeStateInjectable;
