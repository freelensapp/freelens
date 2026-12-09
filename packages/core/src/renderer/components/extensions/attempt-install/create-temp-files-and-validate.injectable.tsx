/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { getInjectable } from "@ogre-tools/injectable";
import writeFileInjectable from "../../../../common/fs/write-file.injectable";
import joinPathsInjectable from "../../../../common/path/join-paths.injectable";
import extensionDownloadsDirectoryInjectable from "../../../../features/extensions/installer/common/extension-downloads-directory.injectable";
import requestExtensionTarballManifestInjectable from "../../../../features/extensions/installer/renderer/request-tarball-manifest.injectable";
import { getMessageFromError } from "../get-message-from-error/get-message-from-error";

import type { LensExtensionId, LensExtensionManifest } from "../../../../extensions/installed-extension";
import type { InstallChecksum } from "../../../../features/extensions/installer/common/checksums";
import type { InstalledExtensionSource } from "../../../../features/extensions/installer/common/installed-extensions";
import type { InstallRequest } from "./attempt-install.injectable";

export interface InstallRequestValidated {
  fileName: string;
  data: Uint8Array;
  id: LensExtensionId;
  manifest: LensExtensionManifest;
  tempFile: string; // temp system path to packed extension for unpacking
  source?: InstalledExtensionSource;
  checksum?: InstallChecksum;
}

export type CreateTempFilesAndValidate = (request: InstallRequest) => Promise<InstallRequestValidated | null>;

const createTempFilesAndValidateInjectable = getInjectable({
  id: "create-temp-files-and-validate",
  instantiate: (di): CreateTempFilesAndValidate => {
    const logger = di.inject(loggerInjectionToken);
    const writeFile = di.inject(writeFileInjectable);
    const joinPaths = di.inject(joinPathsInjectable);
    const showErrorNotification = di.inject(showErrorNotificationInjectable);
    const extensionDownloadsDirectory = di.inject(extensionDownloadsDirectoryInjectable);
    const requestExtensionTarballManifest = di.inject(requestExtensionTarballManifestInjectable);

    const getTempExtensionPackagePath = (fileName: string) => joinPaths(extensionDownloadsDirectory, fileName);

    return async ({ fileName, data, source, checksum }) => {
      // validate packages
      const tempFile = getTempExtensionPackagePath(fileName);

      try {
        await writeFile(tempFile, data);

        // Main reads the manifest: reading a tarball needs Node.
        const result = await requestExtensionTarballManifest(tempFile);

        if (!result.callWasSuccessful) {
          throw new Error(result.error);
        }

        const manifest = result.response;

        return {
          fileName,
          data,
          manifest,
          tempFile,
          source,
          checksum,
          // An extension is identified by its name, independently of which
          // version of it happens to be installed.
          id: manifest.name,
        };
      } catch (error) {
        const message = getMessageFromError(error);

        logger.info(`[EXTENSION-INSTALLATION]: installing ${fileName} has failed: ${message}`, { error });
        showErrorNotification(
          <div className="flex flex-col gap-2">
            <p>
              {"Installing "}
              <em>{fileName}</em>
              {" has failed, skipping."}
            </p>
            <p>
              {"Reason: "}
              <em>{message}</em>
            </p>
          </div>,
        );
      }

      return null;
    };
  },
});

export default createTempFilesAndValidateInjectable;
