/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isUint8Array } from "node:util/types";
import { loggerInjectionToken } from "@freelensapp/logger";
import { isObject, noop } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import extensionDownloadsDirectoryInjectable from "./extension-downloads-directory.injectable";
import { messageOfError, stagedTarballOf } from "./tarball-requests";
import { validatePackage } from "./validate-package";

import type { Result } from "@freelensapp/utilities";

import type { StagedExtensionTarball, StageExtensionTarballRequest } from "../common/install-channels";

export type StageExtensionTarball = (
  request: StageExtensionTarballRequest,
) => Promise<Result<StagedExtensionTarball, string>>;

/**
 * Write a tarball into the downloads directory of the installer, under the
 * file name the renderer gives, and read and validate its manifest.
 *
 * A tarball whose manifest does not validate is removed again: nothing will
 * unpack it. One that validates stays for `unpackExtensionTarball`, which
 * removes it once unpacking ends.
 */
const stageExtensionTarballInjectable = getInjectable({
  id: "stage-extension-tarball",
  instantiate: (di): StageExtensionTarball => {
    const downloadsDirectory = di.inject(extensionDownloadsDirectoryInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async (request) => {
      // `isUint8Array` rather than `instanceof`, which a typed array of another
      // realm fails.
      if (!isObject(request) || typeof request.fileName !== "string" || !isUint8Array(request.data)) {
        return { callWasSuccessful: false, error: "The request is not a file name and the bytes of a tarball." };
      }

      const { fileName, data } = request;
      const tarballPath = stagedTarballOf(downloadsDirectory, fileName);

      if (!tarballPath) {
        logger.warn(`[EXTENSION-INSTALLATION]: refused to stage ${fileName}, which is not a file name`);

        return { callWasSuccessful: false, error: `${fileName} is not a file name` };
      }

      try {
        await fse.ensureDir(downloadsDirectory, { mode: 0o755 });
        await fse.writeFile(tarballPath, data);

        return {
          callWasSuccessful: true,
          response: { tarball: tarballPath, manifest: await validatePackage(tarballPath) },
        };
      } catch (error) {
        await fse.remove(tarballPath).catch(noop);

        return { callWasSuccessful: false, error: messageOfError(error) };
      }
    };
  },
});

export default stageExtensionTarballInjectable;
