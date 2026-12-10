/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getInjectable } from "@ogre-tools/injectable";
import Conf from "conf";

import type { ExtensionPersistentStorageReadOptions } from "../common/extension-storage";

export interface ExtensionStoreFile {
  /**
   * The resolved path of the file: `configName` and the extension, directly in
   * the directory of the store.
   */
  readonly filePath: string;
  readonly configName: string;
  readonly options: ExtensionPersistentStorageReadOptions;
}

export type ReadExtensionStoreFile = (file: ExtensionStoreFile) => object;

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";

// `O_NONBLOCK` keeps `open` from waiting for a writer when a named pipe is at
// the path. Windows has no such flag, nor named pipes in a directory.
const readWithoutBlocking = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0);

/**
 * The bytes of the file at `filePath`, following symbolic links, or
 * `undefined` when it is missing. Anything that is not a regular file is
 * refused once it is open and before it is read: reading a named pipe or a
 * device such as `/dev/zero` would not end, and the handler would stop main.
 */
const readRegularFile = (filePath: string): Buffer | undefined => {
  let descriptor: number;

  try {
    descriptor = fs.openSync(filePath, readWithoutBlocking);
  } catch (error) {
    if (isMissing(error)) {
      return undefined;
    }

    throw error;
  }

  try {
    if (!fs.fstatSync(descriptor).isFile()) {
      throw new Error(`The file of the extension store at ${filePath} is not a regular file`);
    }

    return fs.readFileSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
};

/**
 * Reads the file of an extension store as `conf` would, without writing it:
 * no migrations, no version recorded, no file created when it is missing, and
 * the defaults filled in in memory only.
 *
 * `conf` has no read-only mode: opening a store writes the defaults and the
 * version into its file. So `conf` opens a copy of the file in a directory of
 * its own, which is removed afterwards, and the file itself is only read. That
 * decrypts, validates and fills in the defaults exactly as the store does.
 *
 * Only a regular file is read; anything else at the path is refused without
 * blocking, as a frame chooses the directory of its store.
 */
const readExtensionStoreFileInjectable = getInjectable({
  id: "read-extension-store-file",
  instantiate: (): ReadExtensionStoreFile => {
    return ({ filePath, configName, options }) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "freelens-extension-store-"));

      try {
        const content = readRegularFile(filePath);

        if (content !== undefined) {
          fs.writeFileSync(path.join(directory, path.basename(filePath)), content);
        }

        const config = new Conf<Record<string, unknown>>({
          projectName: "lens",
          cwd: directory,
          configName,
          fileExtension: options.fileExtension,
          defaults: options.defaults as Record<string, unknown> | undefined,
          schema: options.schema as never,
          accessPropertiesByDotNotation: options.accessPropertiesByDotNotation,
          clearInvalidConfig: options.clearInvalidConfig,
          encryptionKey: options.encryptionKey,
          encryptionAlgorithm: options.encryptionAlgorithm as never,
        });

        return { ...config.store };
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    };
  },
});

export default readExtensionStoreFileInjectable;
