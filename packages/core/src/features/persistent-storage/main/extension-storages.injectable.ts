/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";

export interface LoadedExtensionPersistentStorage {
  readonly toJSON: () => object;
}

export interface ExtensionPersistentStorages {
  /**
   * The extension stores main has loaded and syncs, by the resolved path of
   * their file.
   */
  readonly loaded: Map<string, LoadedExtensionPersistentStorage>;

  /**
   * The files main answered a frame for by reading them, because it had no
   * store on them. When main loads a store on one of them, it sends its state
   * to the frames once, so that a frame gets what main's migrations made of
   * the file.
   */
  readonly readForFrames: Set<string>;
}

const extensionPersistentStoragesInjectable = getInjectable({
  id: "extension-persistent-storages",
  instantiate: (): ExtensionPersistentStorages => ({
    loaded: new Map(),
    readForFrames: new Set(),
  }),
});

export default extensionPersistentStoragesInjectable;
