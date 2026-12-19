/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

import type { LensExtensionManifest } from "../../../../extensions/installed-extension";
import type { InstalledExtensionEntry } from "./installed-extensions";

/**
 * The `.sha256` sidecar beside a tarball: the digest it gives for the tarball,
 * which is absent when the sidecar says nothing about it, or why main could
 * not read it. Main parses the sidecar, so that its contents never reach the
 * renderer.
 */
export type ExtensionFileSidecar = { digest?: string } | { error: string };

export interface ExtensionFile {
  /**
   * The bytes of the tarball. The renderer verifies them against a checksum
   * and computes the digest of the build from them.
   */
  data: Uint8Array;

  /**
   * The `.sha256` sidecar beside the tarball, absent when there is none.
   */
  sidecar?: ExtensionFileSidecar;
}

/**
 * Read a tarball the user picked to install, with its `.sha256` sidecar. The
 * request is the path of the tarball. A failure is the message to show to the
 * user.
 */
export const readExtensionFileChannel = getRequestChannel<string, Result<ExtensionFile, string>>("read-extension-file");

/**
 * Read and validate `package.json` of a directory the user registers as an
 * extension in place. The request is the path of the directory. A failure is
 * the message to show to the user.
 */
export const readExtensionDirectoryManifestChannel = getRequestChannel<string, Result<LensExtensionManifest, string>>(
  "read-extension-directory-manifest",
);

export interface StageExtensionTarballRequest {
  /**
   * The name of the tarball, a plain file name: main writes it into the
   * downloads directory of the installer under this name.
   */
  fileName: string;

  /**
   * The bytes of the tarball, already checked against the checksum of their
   * source, if there was one.
   */
  data: Uint8Array;
}

export interface StagedExtensionTarball {
  /**
   * Where main wrote the tarball, a file directly in the downloads directory
   * of the installer.
   */
  tarball: string;

  manifest: LensExtensionManifest;
}

/**
 * Write a tarball into the downloads directory of the installer, and read and
 * validate its manifest. Main picks the path. A failure is the message to show
 * to the user.
 */
export const stageExtensionTarballChannel = getRequestChannel<
  StageExtensionTarballRequest,
  Result<StagedExtensionTarball, string>
>("stage-extension-tarball");

export interface UnpackExtensionTarballRequest {
  /**
   * The staged tarball, a file directly in the downloads directory of the
   * installer. Main removes it once unpacking ends, whether it succeeded or
   * not.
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
 * Unpack a staged tarball into a build directory. A failure is the message to
 * show to the user.
 */
export const unpackExtensionTarballChannel = getRequestChannel<UnpackExtensionTarballRequest, Result<void, string>>(
  "unpack-extension-tarball",
);

/**
 * Make an installed build the live one: record it in the registry of
 * installed extensions, and remove the build it replaces when that build is
 * one of the extensions root. The request is the entry to record, either a
 * build directory the installer unpacked, or a directory the user registers
 * in place. A failure is the message to show to the user.
 */
export const activateInstalledBuildChannel = getRequestChannel<InstalledExtensionEntry, Result<void, string>>(
  "activate-installed-build",
);
