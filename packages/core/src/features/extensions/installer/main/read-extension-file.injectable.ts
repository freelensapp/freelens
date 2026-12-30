/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import path from "node:path";
import { isErrnoException } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import { checksumSidecarSuffix, parseChecksumSidecar } from "../common/checksums";
import { supportedExtensionFormats } from "../common/supported-extension-formats";
import { messageOfError } from "./tarball-requests";

import type { Result } from "@freelensapp/utilities";

import type { ExtensionFile, ExtensionFileSidecar } from "../common/install-channels";

export type ReadExtensionFile = (filePath: string) => Promise<Result<ExtensionFile, string>>;

const isSupportedExtensionFormat = (fileName: string) =>
  supportedExtensionFormats.some((format) => fileName.toLowerCase().endsWith(`.${format}`));

const describeFormats = () => supportedExtensionFormats.map((format) => `.${format}`).join(" or ");

/**
 * Read a regular file whose name, and the name of what it links to, ends with
 * the suffix the caller accepts. The renderer names the path, so this keeps
 * the channel from reading any file but an extension package and its
 * checksum: not `/etc/passwd`, nor a link named `*.tgz` that points to it.
 *
 * Anything that is not a regular file is refused before it is opened: reading
 * a named pipe or a device would not end. A path where `stat` fails is left to
 * `readFile`, so that its error, which the installer showed before the read
 * moved to main, is the one reported.
 */
async function readRegularFile(
  filePath: string,
  hasAcceptedName: (fileName: string) => boolean,
  describeAccepted: string,
): Promise<Uint8Array> {
  const notAccepted = new Error(`${filePath} is not a ${describeAccepted} file`);

  if (!hasAcceptedName(path.basename(filePath))) {
    throw notAccepted;
  }

  const stats = await fse.stat(filePath).catch(() => undefined);

  if (stats && !stats.isFile()) {
    throw new Error(`${filePath} is not a file`);
  }

  const realPath = await fse.realpath(filePath).catch(() => undefined);

  if (realPath && !hasAcceptedName(path.basename(realPath))) {
    throw notAccepted;
  }

  const buffer = await fse.readFile(filePath);

  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

const isChecksumSidecarName = (fileName: string) => fileName.toLowerCase().endsWith(checksumSidecarSuffix);

async function readSidecar(filePath: string): Promise<ExtensionFileSidecar | undefined> {
  const sidecarPath = `${filePath}${checksumSidecarSuffix}`;

  try {
    const contents = new TextDecoder().decode(
      await readRegularFile(sidecarPath, isChecksumSidecarName, checksumSidecarSuffix),
    );

    return { digest: parseChecksumSidecar(contents, path.basename(filePath)) };
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") {
      return undefined;
    }

    return { error: messageOfError(error) };
  }
}

/**
 * Read a tarball the user picked to install from a file, with the digest its
 * `.sha256` sidecar gives, if there is one beside it.
 *
 * The path is any the user picked, so there is no directory to hold it to, as
 * there is for the tarballs the installer stages; only an extension package
 * is read. A relative path resolves against the working directory of main.
 */
const readExtensionFileInjectable = getInjectable({
  id: "read-extension-file",
  instantiate: (): ReadExtensionFile => async (filePath) => {
    if (typeof filePath !== "string") {
      return { callWasSuccessful: false, error: "The path is not a string." };
    }

    let data: Uint8Array;

    try {
      data = await readRegularFile(filePath, isSupportedExtensionFormat, describeFormats());
    } catch (error) {
      return { callWasSuccessful: false, error: messageOfError(error) };
    }

    const sidecar = await readSidecar(filePath);

    return { callWasSuccessful: true, response: sidecar ? { data, sidecar } : { data } };
  },
});

export default readExtensionFileInjectable;
