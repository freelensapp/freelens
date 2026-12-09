/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { getInjectable } from "@ogre-tools/injectable";
import readFileInjectable from "../../../../common/fs/read-file.injectable";
import getBasenameOfPathInjectable from "../../../../common/path/get-basename.injectable";
import { parseChecksumSidecar } from "../../../../features/extensions/installer/common/checksums";
import { isExistingPath } from "../../../../features/path-kind/common/channel";
import requestPathKindInjectable from "../../../../features/path-kind/renderer/request-path-kind.injectable";
import readFileNotifyInjectable from "../read-file-notify/read-file-notify.injectable";
import attemptInstallInjectable from "./attempt-install.injectable";

import type { InstallChecksum } from "../../../../features/extensions/installer/common/checksums";

export type InstallFromFile = (filePath: string) => Promise<void>;

const sidecarSuffix = ".sha256";

/**
 * Install a tarball already on the filesystem, from the install field, the file
 * dialog or a drop.
 *
 * As with a URL install the checksum comes from an optional `.tgz.sha256`
 * sidecar beside the tarball, and its absence installs the extension disabled
 * rather than refusing it. That is the common case for an author installing
 * their own build, who enables it by hand, or registers the directory instead.
 */
const installFromFileInjectable = getInjectable({
  id: "install-from-file",

  instantiate: (di): InstallFromFile => {
    const attemptInstall = di.inject(attemptInstallInjectable);
    const readFileNotify = di.inject(readFileNotifyInjectable);
    const readFile = di.inject(readFileInjectable);
    const requestPathKind = di.inject(requestPathKindInjectable);
    const getBasenameOfPath = di.inject(getBasenameOfPathInjectable);
    const logger = di.inject(loggerInjectionToken);

    const readChecksum = async (filePath: string): Promise<InstallChecksum | undefined> => {
      const sidecarPath = `${filePath}${sidecarSuffix}`;

      try {
        if (!isExistingPath(await requestPathKind(sidecarPath))) {
          return undefined;
        }

        const value = parseChecksumSidecar(await readFile(sidecarPath), getBasenameOfPath(filePath));

        if (!value) {
          logger.info(`[EXTENSION-INSTALL]: the checksum at ${sidecarPath} says nothing about ${filePath}`);
        }

        return value ? { kind: "sha256", value } : undefined;
      } catch (error) {
        logger.info(`[EXTENSION-INSTALL]: cannot read the checksum at ${sidecarPath}: ${error}`);

        return undefined;
      }
    };

    return async (filePath) => {
      const data = await readFileNotify(filePath);

      if (!data) {
        return;
      }

      return attemptInstall({
        fileName: getBasenameOfPath(filePath),
        data,
        source: { kind: "file", path: filePath },
        checksum: await readChecksum(filePath),
      });
    };
  },
});

export default installFromFileInjectable;
