/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { historyTraversalRequestChannel } from "../common/channels";
import windowHistoryInjectable from "./window-history.injectable";

const historyTraversalRequestListenerInjectable = getMessageChannelListenerInjectable({
  id: "main",
  channel: historyTraversalRequestChannel,
  getHandler: (di) => di.inject(windowHistoryInjectable).traverse,
});

export default historyTraversalRequestListenerInjectable;
