/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";

export interface RegisteredCorePersistentStorage {
  /**
   * Resolves once main has loaded the store from its file.
   */
  readonly whenLoaded: Promise<void>;
  readonly toJSON: () => object;
}

/**
 * The core stores main has created, by their `configName`. A frame can ask for
 * the state of these only: an extension store is never in it.
 */
const corePersistentStoragesInjectable = getInjectable({
  id: "core-persistent-storages",
  instantiate: () => new Map<string, RegisteredCorePersistentStorage>(),
});

export default corePersistentStoragesInjectable;
