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

/**
 * Reads the file of an extension store as `conf` would, without writing it:
 * no migrations, no version recorded, no file created when it is missing, and
 * the defaults filled in in memory only.
 *
 * `conf` has no read-only mode: opening a store writes the defaults and the
 * version into its file. So `conf` opens a copy of the file in a directory of
 * its own, which is removed afterwards, and the file itself is only read. That
 * decrypts, validates and fills in the defaults exactly as the store does.
 */
const readExtensionStoreFileInjectable = getInjectable({
  id: "read-extension-store-file",
  instantiate: (): ReadExtensionStoreFile => {
    return ({ filePath, configName, options }) => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "freelens-extension-store-"));

      try {
        try {
          fs.copyFileSync(filePath, path.join(directory, path.basename(filePath)));
        } catch (error) {
          if (!isMissing(error)) {
            throw error;
          }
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
