/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { logInfoInjectionToken, logWarningInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import copyInjectable from "../../../main/fs/copy.injectable";
import fsInjectable from "../../../main/fs/fs.injectable";
import pathExistsInjectable from "../../../main/fs/path-exists.injectable";
import removePathInjectable from "../../../main/fs/remove.injectable";
import legacyUserResourceTemplatesFolderInjectable from "./legacy-user-templates-folder.injectable";
import userResourceTemplatesFolderInjectable from "./user-templates-folder.injectable";

export type CopyLegacyUserTemplatesFolder = () => Promise<void>;

const prefix = "[USER-CREATE-RESOURCE-TEMPLATES]";

/**
 * Copies `~/.freelens/templates` with its subfolders into the templates folder, when the templates
 * folder does not exist yet and the old one does. Never fails: an error is logged.
 *
 * The copy goes to a staging folder beside the templates folder, which is renamed into place once
 * it is complete. A copy that fails halfway therefore leaves no templates folder, and is tried
 * again at the next start, rather than leaving a partial folder that would stop any further copy.
 * The old folder is only read.
 */
const copyLegacyUserResourceTemplatesFolderInjectable = getInjectable({
  id: "copy-legacy-user-resource-templates-folder",
  instantiate: (di): CopyLegacyUserTemplatesFolder => {
    const legacyFolder = di.inject(legacyUserResourceTemplatesFolderInjectable);
    const folder = di.inject(userResourceTemplatesFolderInjectable);
    const pathExists = di.inject(pathExistsInjectable);
    const copy = di.inject(copyInjectable);
    const removePath = di.inject(removePathInjectable);
    const { rename } = di.inject(fsInjectable);
    const logInfo = di.inject(logInfoInjectionToken);
    const logWarning = di.inject(logWarningInjectionToken);

    const stagingFolder = `${folder}.copying`;

    return async () => {
      try {
        if ((await pathExists(folder)) || !(await pathExists(legacyFolder))) {
          return;
        }

        // A leftover of a copy that was interrupted.
        await removePath(stagingFolder);
        await copy(legacyFolder, stagingFolder, { overwrite: false, errorOnExist: true });
        await rename(stagingFolder, folder);

        logInfo(`${prefix} copied the templates of ${legacyFolder} to ${folder}`);
      } catch (error) {
        logWarning(
          `${prefix} could not copy the templates of ${legacyFolder} to ${folder}, will try again at the next start`,
          error,
        );

        try {
          await removePath(stagingFolder);
        } catch {
          // The next attempt removes it first.
        }
      }
    };
  },
});

export default copyLegacyUserResourceTemplatesFolderInjectable;
