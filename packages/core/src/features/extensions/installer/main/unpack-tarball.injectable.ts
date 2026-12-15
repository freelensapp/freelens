/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { loggerInjectionToken } from "@freelensapp/logger";
import { noop } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import extractTarInjectable from "../../../../main/fs/extract-tar.injectable";
import extensionsRootInjectable from "../common/extensions-root.injectable";
import extensionDownloadsDirectoryInjectable from "./extension-downloads-directory.injectable";
import { buildDirectoryOf, downloadedTarballOf, messageOfError } from "./tarball-requests";

import type { Result } from "@freelensapp/utilities";

import type { UnpackExtensionTarballRequest } from "../common/install-channels";

export type UnpackExtensionTarball = (request: UnpackExtensionTarballRequest) => Promise<Result<void, string>>;

/**
 * Unpack a tarball the installer staged into a build directory under the
 * extensions root, replacing what the directory held, and refuse any other
 * file or destination. The tarball is removed once unpacking ends, whether it
 * succeeded or not: the installer never unpacks the same one twice.
 *
 * The tarball is extracted into a directory next to it first. A tarball packed
 * with a single top folder, as `npm pack` makes it with `package/`, gives
 * the content of that folder.
 */
const unpackExtensionTarballInjectable = getInjectable({
  id: "unpack-extension-tarball",
  instantiate: (di): UnpackExtensionTarball => {
    const downloadsDirectory = di.inject(extensionDownloadsDirectoryInjectable);
    const extensionsRoot = di.inject(extensionsRootInjectable);
    const extractTar = di.inject(extractTarInjectable);
    const logger = di.inject(loggerInjectionToken);

    return async ({ tarball, destination }) => {
      const tarballPath = downloadedTarballOf(downloadsDirectory, tarball);
      const buildDirectory = buildDirectoryOf(extensionsRoot, destination);

      if (!tarballPath || !buildDirectory) {
        logger.warn(
          `[EXTENSION-INSTALLATION]: refused to unpack ${tarball} into ${destination}, which are not a tarball in ${downloadsDirectory} and a build directory in ${extensionsRoot}`,
        );

        return {
          callWasSuccessful: false,
          error: tarballPath
            ? `${destination} is not a build directory of an extension`
            : `${tarball} is not a downloaded extension`,
        };
      }

      const unpackingDirectory = `${tarballPath}-unpacked`;
      let isStagedFile = false;

      try {
        isStagedFile = (await fse.lstat(tarballPath)).isFile();

        if (!isStagedFile) {
          return { callWasSuccessful: false, error: `${tarball} is not a file` };
        }

        await fse.remove(unpackingDirectory).catch(noop);
        await fse.ensureDir(unpackingDirectory);
        await extractTar(tarballPath, { cwd: unpackingDirectory });

        const unpackedFiles = await fse.readdir(unpackingDirectory);
        const unpackedRoot =
          unpackedFiles.length === 1 ? path.join(unpackingDirectory, unpackedFiles[0]) : unpackingDirectory;

        // Reinstalling the identical tarball lands on the same path, so the
        // previous content of it goes rather than being merged with.
        await fse.remove(buildDirectory).catch(noop);
        await fse.ensureDir(path.dirname(buildDirectory));
        await fse.move(unpackedRoot, buildDirectory, { overwrite: true });

        return { callWasSuccessful: true };
      } catch (error) {
        return { callWasSuccessful: false, error: messageOfError(error) };
      } finally {
        await fse.remove(unpackingDirectory).catch(noop);

        if (isStagedFile) {
          await fse.unlink(tarballPath).catch(noop);
        }
      }
    };
  },
});

export default unpackExtensionTarballInjectable;
