/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { sendMessageToChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { historyTraversalRequestChannel } from "../../../../../../../features/navigation/scoped-history/common/channels";

const goForwardInjectable = getInjectable({
  id: "go-forward",

  instantiate: (di) => {
    const sendMessageToChannel = di.inject(sendMessageToChannelInjectionToken);

    // Main decides which frame moves: the cluster shown, or the root frame.
    return () => sendMessageToChannel(historyTraversalRequestChannel, "forward");
  },
});

export default goForwardInjectable;
