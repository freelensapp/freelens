/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getGlobalOverride } from "@freelensapp/test-utils";
import userDirectoryPathsStateInjectable from "./user-directory-paths-state.injectable";

import type { UserDirectoryPaths } from "./user-directory-paths-channel";

// The values of the global override of user-info, which main computes them from. They are there before
// anything sets the state, because unit tests read the directories without starting the application. A
// test that starts it still gets main's values: main sets the state once, and each frame sets it once
// from what main answers.
export default getGlobalOverride(userDirectoryPathsStateInjectable, () => {
  let state: UserDirectoryPaths = {
    home: "/some-home-dir",
    kube: "/some-home-dir/.kube",
  };
  let wasSet = false;

  return {
    get: () => state,

    set: (newState: UserDirectoryPaths) => {
      if (wasSet) {
        throw new Error("Tried to overwrite existing state of user directory paths.");
      }

      wasSet = true;
      state = newState;
    },
  };
});
