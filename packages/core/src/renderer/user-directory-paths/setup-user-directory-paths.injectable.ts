/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeApplicationIsLoadingInjectionToken } from "@freelensapp/application";
import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { userDirectoryPathsChannel } from "../../common/os/user-directory-paths-channel";
import userDirectoryPathsStateInjectable from "../../common/os/user-directory-paths-state.injectable";

const setupUserDirectoryPathsInjectable = getInjectable({
  id: "setup-user-directory-paths",

  instantiate: (di) => ({
    run: async () => {
      const requestFromChannel = di.inject(requestFromChannelInjectionToken);
      const userDirectoryPathsState = di.inject(userDirectoryPathsStateInjectable);

      userDirectoryPathsState.set(await requestFromChannel(userDirectoryPathsChannel));
    },
  }),

  injectionToken: beforeApplicationIsLoadingInjectionToken,
});

export default setupUserDirectoryPathsInjectable;
