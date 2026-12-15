/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { userDirectoryPathsChannel } from "../../common/os/user-directory-paths-channel";
import userDirectoryPathsStateInjectable from "../../common/os/user-directory-paths-state.injectable";

const userDirectoryPathsRequestChannelListenerInjectable = getRequestChannelListenerInjectable({
  id: "user-directory-paths-request-channel-listener",
  channel: userDirectoryPathsChannel,
  getHandler: (di) => {
    const userDirectoryPathsState = di.inject(userDirectoryPathsStateInjectable);

    return () => userDirectoryPathsState.get();
  },
});

export default userDirectoryPathsRequestChannelListenerInjectable;
