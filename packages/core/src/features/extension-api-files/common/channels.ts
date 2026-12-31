/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannel } from "@freelensapp/messaging";

import type { Result } from "@freelensapp/utilities";

/**
 * A file of a folder: its name in the folder, and its contents as UTF-8 text.
 */
export type FolderFile = readonly [name: string, content: string];

/**
 * The regular files directly in a folder an extension names, for
 * `createResourceStack`, in the order the directory lists them. The folder is
 * an absolute path of an existing directory; anything in it that is not a
 * regular file, after following symbolic links, is left out. A failure
 * carries the message of the error.
 */
export const readFolderFilesChannel = getRequestChannel<string, Result<FolderFile[], string>>("read-folder-files");

export interface UploadedFile {
  /**
   * The name of the file in the directory: a plain name, without a
   * directory in it.
   */
  name: string;
  data: Uint8Array;
}

export interface UploadFilesRequest {
  /**
   * An absolute path of an existing directory.
   */
  directory: string;
  files: UploadedFile[];
}

/**
 * Writes the files a `FilePicker` with `uploadDir` got into that directory,
 * replacing a regular file of the same name, and answers with their paths in
 * the order of the files. A failure carries the message of the error.
 */
export const uploadFilesChannel = getRequestChannel<UploadFilesRequest, Result<string[], string>>("upload-files");
