/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import extensionDownloadsDirectoryInjectable from "../common/extension-downloads-directory.injectable";
import { downloadedTarballOf, messageOfError } from "./tarball-requests";
import { validatePackage } from "./validate-package";

import type { Result } from "@freelensapp/utilities";

import type { LensExtensionManifest } from "../../../../extensions/installed-extension";

export type ReadExtensionTarballManifest = (tarball: string) => Promise<Result<LensExtensionManifest, string>>;

/**
 * Read and validate the manifest of a tarball the installer downloaded, and
 * refuse any other file.
 */
const readExtensionTarballManifestInjectable = getInjectable({
  id: "read-extension-tarball-manifest",
  instantiate: (di): ReadExtensionTarballManifest => {
    const downloadsDirectory = di.inject(extensionDownloadsDirectoryInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async (tarball) => {
      const tarballPath = downloadedTarballOf(downloadsDirectory, tarball);

      if (!tarballPath) {
        logger.warn(`[EXTENSION-INSTALLATION]: refused to read ${tarball}, which is not in ${downloadsDirectory}`);

        return { callWasSuccessful: false, error: `${tarball} is not a downloaded extension` };
      }

      try {
        if (!(await fse.lstat(tarballPath)).isFile()) {
          return { callWasSuccessful: false, error: `${tarball} is not a file` };
        }

        return { callWasSuccessful: true, response: await validatePackage(tarballPath) };
      } catch (error) {
        return { callWasSuccessful: false, error: messageOfError(error) };
      }
    };
  },
});

export default readExtensionTarballManifestInjectable;
