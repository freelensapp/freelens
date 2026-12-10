/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { isErrnoException } from "@freelensapp/utilities";
import { getInjectable } from "@ogre-tools/injectable";
import fse from "fs-extra";
import { checksumSidecarSuffix } from "../common/checksums";
import { messageOfError } from "./tarball-requests";

import type { Result } from "@freelensapp/utilities";

import type { ExtensionFile, ExtensionFileSidecar } from "../common/install-channels";

export type ReadExtensionFile = (filePath: string) => Promise<Result<ExtensionFile, string>>;

/**
 * Read a regular file. Anything else that is there is refused before it is
 * opened: reading a named pipe or a device would not end. A path where `stat`
 * fails is left to `readFile`, so that its error, which the installer showed
 * before the read moved to main, is the one reported.
 */
async function readRegularFile(filePath: string): Promise<Uint8Array> {
  const stats = await fse.stat(filePath).catch(() => undefined);

  if (stats && !stats.isFile()) {
    throw new Error(`${filePath} is not a file`);
  }

  const buffer = await fse.readFile(filePath);

  return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

async function readSidecar(filePath: string): Promise<ExtensionFileSidecar | undefined> {
  const sidecarPath = `${filePath}${checksumSidecarSuffix}`;

  try {
    return { contents: new TextDecoder().decode(await readRegularFile(sidecarPath)) };
  } catch (error) {
    if (isErrnoException(error) && error.code === "ENOENT") {
      return undefined;
    }

    return { error: messageOfError(error) };
  }
}

/**
 * Read a tarball the user picked to install from a file, with its `.sha256`
 * sidecar, if there is one beside it.
 *
 * The path is any the user picked, so there is no directory to hold it to, as
 * there is for the tarballs the installer stages. A relative path resolves
 * against the working directory of main.
 */
const readExtensionFileInjectable = getInjectable({
  id: "read-extension-file",
  instantiate: (): ReadExtensionFile => async (filePath) => {
    if (typeof filePath !== "string") {
      return { callWasSuccessful: false, error: "The path is not a string." };
    }

    let data: Uint8Array;

    try {
      data = await readRegularFile(filePath);
    } catch (error) {
      return { callWasSuccessful: false, error: messageOfError(error) };
    }

    const sidecar = await readSidecar(filePath);

    return { callWasSuccessful: true, response: sidecar ? { data, sidecar } : { data } };
  },
});

export default readExtensionFileInjectable;
