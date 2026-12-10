/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { prefixedLoggerInjectable } from "@freelensapp/logger";
import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { isErrnoException } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import { reaction, runInAction } from "mobx";
import readFileInjectable from "../../../main/fs/read-file.injectable";
import { userResourceTemplatesUpdateChannel } from "../common/channels";
import copyLegacyUserResourceTemplatesFolderInjectable from "./copy-legacy-user-templates-folder.injectable";
import groupedUserResourceTemplatesInjectable from "./grouped-user-templates.injectable";
import { hasCorrectExtension } from "./has-correct-extension";
import userResourceTemplateFilesInjectable from "./user-template-files.injectable";
import watchUserResourceTemplatesFolderInjectable from "./watch-user-templates-folder.injectable";

export type StartUserResourceTemplates = () => void;

/**
 * Starts reading the templates folder, and sending the grouped templates to all frames whenever they
 * change. Only the first call does anything.
 *
 * The folder is watched only after the one-time copy of `~/.freelens/templates` has settled, so that
 * the watcher finds the copied folder complete rather than racing the copy.
 */
const startUserResourceTemplatesInjectable = getInjectable({
  id: "start-user-resource-templates",
  instantiate: (di): StartUserResourceTemplates => {
    const files = di.inject(userResourceTemplateFilesInjectable);
    const grouped = di.inject(groupedUserResourceTemplatesInjectable);
    const readFile = di.inject(readFileInjectable);
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);
    const watchFolder = di.inject(watchUserResourceTemplatesFolderInjectable);
    const copyLegacyFolder = di.inject(copyLegacyUserResourceTemplatesFolderInjectable);
    const logger = di.inject(prefixedLoggerInjectable, "USER-CREATE-RESOURCE-TEMPLATES");

    let started = false;

    const onAddOrChange = async (filePath: string) => {
      if (!hasCorrectExtension(filePath)) {
        // ignore non yaml or json files
        return;
      }

      try {
        const contents = await readFile(filePath);

        runInAction(() => files.set(filePath, contents));
      } catch (error) {
        if (isErrnoException(error) && error.code === "ENOENT") {
          // ignore, file disappeared
        } else {
          logger.warn(`encountered error while reading ${filePath}`, error);
        }
      }
    };
    const onUnlink = (filePath: string) => {
      runInAction(() => files.delete(filePath));
    };

    return () => {
      if (started) {
        return;
      }

      started = true;

      reaction(
        () => grouped.get(),
        (templates) => sendMessageToChannel(userResourceTemplatesUpdateChannel, templates),
      );

      void copyLegacyFolder().then(() =>
        watchFolder({
          onAddOrChange: (filePath) => void onAddOrChange(filePath),
          onUnlink,
        }),
      );
    };
  },
});

export default startUserResourceTemplatesInjectable;
