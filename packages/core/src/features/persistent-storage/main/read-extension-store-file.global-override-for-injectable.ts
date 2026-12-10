/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import readJsonSyncInjectable from "../../../main/fs/read-json-sync.injectable";
import readExtensionStoreFileInjectable from "./read-extension-store-file.injectable";

/**
 * Reads the in-memory disk of the tests, as the fake of `conf` does: the JSON
 * of the file, without the bookkeeping of `conf`, over the defaults.
 */
export default getGlobalOverride(readExtensionStoreFileInjectable, (di) => {
  const readJsonSync = di.inject(readJsonSyncInjectable);

  return ({ filePath, options }) => {
    let stored: Record<string, unknown>;

    try {
      stored = { ...readJsonSync(filePath) };
    } catch {
      stored = {};
    }

    delete stored.__internal__;

    return { ...options.defaults, ...stored };
  };
});
