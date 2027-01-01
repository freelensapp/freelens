/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { isUint8Array } from "node:util/types";
import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { isErrnoException, isObject } from "@freelensapp/utilities";
import { uploadFilesChannel } from "../common/channels";
import { messageOfError } from "./message-of-error";

import type { UploadedFile, UploadFilesRequest } from "../common/channels";

// `isUint8Array` rather than `instanceof`, which a typed array of another
// realm fails.
const isUploadedFile = (file: unknown): file is UploadedFile =>
  isObject(file) && typeof file.name === "string" && isUint8Array(file.data);

const isUploadFilesRequest = (request: unknown): request is UploadFilesRequest =>
  isObject(request) &&
  typeof request.directory === "string" &&
  Array.isArray(request.files) &&
  request.files.every(isUploadedFile);

/**
 * A name of a file directly in a directory: not empty, not `.` or `..`, and
 * without a separator of any platform, so that it cannot name a file outside
 * the directory.
 */
const isPlainFileName = (name: string) => Boolean(name) && name !== "." && name !== ".." && !/[\\/\0]/.test(name);

// The file is truncated only once it is known to be a regular file, and
// `O_NONBLOCK` keeps `open` from waiting for a reader, should a named pipe
// take its place after `stat`. Windows has no such flag.
const writeWithoutBlocking = constants.O_WRONLY | constants.O_CREAT | (constants.O_NONBLOCK ?? 0);

const notARegularFile = (filePath: string) => new Error(`${filePath} is not a regular file`);

/**
 * Write `data` to a regular file, creating it or replacing what it holds.
 * Anything else at the path, after following symbolic links, is refused
 * before it is opened, and checked again once it is open: writing to a named
 * pipe or a device may not end.
 */
async function writeRegularFile(filePath: string, data: Uint8Array): Promise<void> {
  const existing = await stat(filePath).catch((error) => {
    if (isErrnoException(error) && error.code === "ENOENT") {
      return undefined;
    }

    throw error;
  });

  if (existing && !existing.isFile()) {
    throw notARegularFile(filePath);
  }

  const handle = await open(filePath, writeWithoutBlocking, 0o666);

  try {
    if (!(await handle.stat()).isFile()) {
      throw notARegularFile(filePath);
    }

    await handle.truncate(0);
    await handle.writeFile(data);
  } finally {
    await handle.close();
  }
}

/**
 * The directory is any `uploadDir` an extension names. Main holds the request
 * to its shape rather than to a directory of the host: an absolute path of an
 * existing directory, and plain file names, so that every file it writes is
 * directly in that directory.
 */
const handleUploadFilesInjectable = getRequestChannelListenerInjectable({
  id: "handle-upload-files",
  channel: uploadFilesChannel,
  getHandler: () => async (request) => {
    if (!isUploadFilesRequest(request)) {
      return { callWasSuccessful: false, error: "The request is not a directory and the names and bytes of files." };
    }

    const { directory, files } = request;

    if (!path.isAbsolute(directory)) {
      return { callWasSuccessful: false, error: `${directory} is not an absolute path` };
    }

    const notPlain = files.find(({ name }) => !isPlainFileName(name));

    if (notPlain) {
      return { callWasSuccessful: false, error: `${JSON.stringify(notPlain.name)} is not a file name` };
    }

    try {
      if (!(await stat(directory)).isDirectory()) {
        return { callWasSuccessful: false, error: `${directory} is not a directory` };
      }

      const paths: string[] = [];

      for (const { name, data } of files) {
        const filePath = path.join(directory, name);

        await writeRegularFile(filePath, data);
        paths.push(filePath);
      }

      return { callWasSuccessful: true, response: paths };
    } catch (error) {
      return { callWasSuccessful: false, error: messageOfError(error) };
    }
  },
});

export default handleUploadFilesInjectable;
