/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { getInjectable } from "@ogre-tools/injectable";
import getBasenameOfPathInjectable from "../../../../common/path/get-basename.injectable";
import {
  checksumSidecarSuffix,
  parseChecksumSidecar,
} from "../../../../features/extensions/installer/common/checksums";
import requestExtensionFileInjectable from "../../../../features/extensions/installer/renderer/request-extension-file.injectable";
import attemptInstallInjectable from "./attempt-install.injectable";

import type { InstallChecksum } from "../../../../features/extensions/installer/common/checksums";
import type { ExtensionFileSidecar } from "../../../../features/extensions/installer/common/install-channels";

export type InstallFromFile = (filePath: string) => Promise<void>;

/**
 * Install a tarball already on the filesystem, from the install field, the file
 * dialog or a drop.
 *
 * As with a URL install the checksum comes from an optional `.tgz.sha256`
 * sidecar beside the tarball, and its absence installs the extension disabled
 * rather than refusing it. That is the common case for an author installing
 * their own build, who enables it by hand, or registers the directory instead.
 *
 * Main reads the tarball and the sidecar, as reading a file needs Node. The
 * bytes come back here, where they are verified against the checksum.
 */
const installFromFileInjectable = getInjectable({
  id: "install-from-file",

  instantiate: (di): InstallFromFile => {
    const attemptInstall = di.inject(attemptInstallInjectable);
    const requestExtensionFile = di.inject(requestExtensionFileInjectable);
    const getBasenameOfPath = di.inject(getBasenameOfPathInjectable);
    const showErrorNotification = di.inject(showErrorNotificationInjectable);
    const logger = di.inject(loggerInjectionToken);

    const checksumOf = (filePath: string, sidecar: ExtensionFileSidecar | undefined): InstallChecksum | undefined => {
      if (!sidecar) {
        return undefined;
      }

      const sidecarPath = `${filePath}${checksumSidecarSuffix}`;

      if ("error" in sidecar) {
        logger.info(`[EXTENSION-INSTALL]: cannot read the checksum at ${sidecarPath}: ${sidecar.error}`);

        return undefined;
      }

      const value = parseChecksumSidecar(sidecar.contents, getBasenameOfPath(filePath));

      if (!value) {
        logger.info(`[EXTENSION-INSTALL]: the checksum at ${sidecarPath} says nothing about ${filePath}`);
      }

      return value ? { kind: "sha256", value } : undefined;
    };

    return async (filePath) => {
      const read = await requestExtensionFile(filePath);

      if (!read.callWasSuccessful) {
        logger.info(`[EXTENSION-INSTALL]: preloading ${filePath} has failed: ${read.error}`);
        showErrorNotification(`Error while reading "${filePath}": ${read.error}`);

        return;
      }

      const { data, sidecar } = read.response;

      return attemptInstall({
        fileName: getBasenameOfPath(filePath),
        data,
        source: { kind: "file", path: filePath },
        checksum: checksumOf(filePath, sidecar),
      });
    };
  },
});

export default installFromFileInjectable;
