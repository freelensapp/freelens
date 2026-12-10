/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { getInjectable } from "@ogre-tools/injectable";
import favoritesPersistentStorageInjectable from "../common/storage.injectable";

const loadFavoritesStorageInjectable = getInjectable({
  id: "load-favorites-storage",
  instantiate: (di) => ({
    run: () => {
      const storage = di.inject(favoritesPersistentStorageInjectable);

      return storage.loadAndStartSyncing();
    },
  }),
  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default loadFavoritesStorageInjectable;
