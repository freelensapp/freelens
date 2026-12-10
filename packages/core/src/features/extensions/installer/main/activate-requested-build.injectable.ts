/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import statInjectable from "../../../../common/fs/stat.injectable";
import extensionsRootInjectable from "../common/extensions-root.injectable";
import { installedExtensionEntryModel } from "../common/installed-extensions";
import activateInstalledBuildInjectable from "./activate-installed-build.injectable";
import { activationRefusalOf } from "./activation-requests";
import { messageOfError } from "./tarball-requests";

import type { Result } from "@freelensapp/utilities";

export type ActivateRequestedBuild = (entry: unknown) => Promise<Result<void, string>>;

/**
 * Activate the build the installer in the renderer asks for, once it is
 * established that the entry is one the installer makes (see
 * `activationRefusalOf`) and that its path is a directory.
 *
 * The renderer then waits for discovery, which reacts to the registry here in
 * main, to load the build.
 */
const activateRequestedBuildInjectable = getInjectable({
  id: "activate-requested-build",
  instantiate: (di): ActivateRequestedBuild => {
    const extensionsRoot = di.inject(extensionsRootInjectable);
    const activateInstalledBuild = di.inject(activateInstalledBuildInjectable);
    const stat = di.inject(statInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async (request) => {
      const parsed = installedExtensionEntryModel.safeParse(request);

      if (!parsed.success) {
        logger.warn("[EXTENSION-INSTALL]: refused to activate a build which is not an entry of an installed extension");

        return { callWasSuccessful: false, error: "The request is not an entry of an installed extension." };
      }

      const entry = parsed.data;
      const refusal = activationRefusalOf(extensionsRoot, entry);

      if (refusal) {
        logger.warn(`[EXTENSION-INSTALL]: refused to activate ${entry.name} at ${entry.path}: ${refusal}`);

        return { callWasSuccessful: false, error: refusal };
      }

      try {
        if (!(await stat(entry.path)).isDirectory()) {
          return { callWasSuccessful: false, error: `${entry.path} is not a directory` };
        }

        await activateInstalledBuild(entry);

        return { callWasSuccessful: true };
      } catch (error) {
        return { callWasSuccessful: false, error: messageOfError(error) };
      }
    };
  },
});

export default activateRequestedBuildInjectable;
