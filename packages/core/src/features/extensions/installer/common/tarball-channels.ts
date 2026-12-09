/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

import type { LensExtensionManifest } from "../../../../extensions/installed-extension";

/**
 * Read and validate the manifest of a downloaded tarball. The request is the
 * path of the tarball, which main accepts only from the downloads directory of
 * the installer. A failure is the message to show to the user.
 */
export const readExtensionTarballManifestChannel = getRequestChannel<string, Result<LensExtensionManifest, string>>(
  "read-extension-tarball-manifest",
);

export interface UnpackExtensionTarballRequest {
  /**
   * The downloaded tarball, a file directly in the downloads directory of the
   * installer.
   */
  tarball: string;

  /**
   * The build directory to unpack it into,
   * `<extensionsRoot>/<sanitized-name>/<version>-<digest>`. What it holds is
   * replaced.
   */
  destination: string;
}

/**
 * Unpack a downloaded tarball into a build directory. A failure is the message
 * to show to the user.
 */
export const unpackExtensionTarballChannel = getRequestChannel<UnpackExtensionTarballRequest, Result<void, string>>(
  "unpack-extension-tarball",
);
