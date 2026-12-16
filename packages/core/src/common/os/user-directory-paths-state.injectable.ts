/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";

import type { UserDirectoryPaths } from "./user-directory-paths-channel";

const userDirectoryPathsStateInjectable = getInjectable({
  id: "user-directory-paths-state",

  instantiate: () => {
    let state: UserDirectoryPaths | undefined;

    return {
      get: (): UserDirectoryPaths => {
        if (!state) {
          throw new Error("Tried to get user directory paths before state is set.");
        }

        return state;
      },

      set: (newState: UserDirectoryPaths) => {
        if (state) {
          throw new Error("Tried to overwrite existing state of user directory paths.");
        }

        state = newState;
      },
    };
  },
});

export default userDirectoryPathsStateInjectable;
