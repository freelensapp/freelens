/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { portForwardEndedChannel } from "../../common/port-forward/port-forward-ended-channel";
import hostedClusterIdInjectable from "../cluster-frame-context/hosted-cluster-id.injectable";
import portForwardStoreInjectable from "./port-forward-store/port-forward-store.injectable";

const portForwardEndedListenerInjectable = getMessageChannelListenerInjectable({
  id: "show-ended-port-forward-as-stopped",
  channel: portForwardEndedChannel,
  // Injected lazily: the message reaches every frame, and creating the store starts its saved port-forwards
  getHandler: (di) => (portForward) => {
    if (portForward.clusterId === di.inject(hostedClusterIdInjectable)) {
      di.inject(portForwardStoreInjectable).setEnded(portForward);
    }
  },
});

export default portForwardEndedListenerInjectable;
