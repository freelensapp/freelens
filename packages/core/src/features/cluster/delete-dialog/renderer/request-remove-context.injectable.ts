/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { removeClusterContextChannel } from "../common/remove-context-channel";

import type { RemoveClusterContextRequest } from "../common/remove-context-channel";

export type RequestRemoveClusterContext = (request: RemoveClusterContextRequest) => Promise<void>;

const requestRemoveClusterContextInjectable = getInjectable({
  id: "request-remove-cluster-context",
  instantiate: (di): RequestRemoveClusterContext => {
    const requestChannel = di.inject(requestFromChannelInjectionToken);

    return (request) => requestChannel(removeClusterContextChannel, request);
  },
});

export default requestRemoveClusterContextInjectable;
