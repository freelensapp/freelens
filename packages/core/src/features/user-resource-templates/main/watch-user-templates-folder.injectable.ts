/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { prefixedLoggerInjectable } from "@freelensapp/logger";
import { delay } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import watchInjectable from "../../../main/fs/watch/watch.injectable";
import userResourceTemplatesFolderInjectable from "./user-templates-folder.injectable";
import { waitForPath } from "./wait-for-path";

export interface UserTemplatesFolderHandlers {
  onAddOrChange: (filePath: string) => void;
  onUnlink: (filePath: string) => void;
}

export type WatchUserTemplatesFolder = (handlers: UserTemplatesFolderHandlers) => void;

/**
 * Waits for the templates folder to exist, then reports every file in it and every file added,
 * changed or removed later.
 */
const watchUserResourceTemplatesFolderInjectable = getInjectable({
  id: "watch-user-resource-templates-folder",
  instantiate: (di): WatchUserTemplatesFolder => {
    const watch = di.inject(watchInjectable);
    const userTemplatesFolder = di.inject(userResourceTemplatesFolderInjectable);
    const logger = di.inject(prefixedLoggerInjectable, "USER-CREATE-RESOURCE-TEMPLATES");

    return ({ onAddOrChange, onUnlink }) => {
      void (async () => {
        for (let i = 1; ; i *= 2) {
          try {
            await waitForPath(userTemplatesFolder);
            break;
          } catch (error) {
            logger.warn(
              `encountered error while waiting for ${userTemplatesFolder} to exist, waiting and trying again`,
              error,
            );
            await delay(i * 1000); // exponential backoff in seconds
          }
        }

        /**
         * NOTE: There is technically a race condition here of the form "time-of-check to time-of-use"
         */
        watch(userTemplatesFolder, {
          ignorePermissionErrors: true,
          usePolling: false,
          awaitWriteFinish: {
            pollInterval: 100,
            stabilityThreshold: 1000,
          },
          ignoreInitial: false,
          atomic: 150, // for "atomic writes"
        })
          .on("add", onAddOrChange)
          .on("change", onAddOrChange)
          .on("unlink", onUnlink)
          .on("error", (error) => {
            logger.warn(`encountered error while watching files under ${userTemplatesFolder}`, error);
          });
      })();
    };
  },
  causesSideEffects: true,
});

export default watchUserResourceTemplatesFolderInjectable;
