/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getMessageChannelListenerInjectable } from "@freelensapp/messaging";
import { frameHistoryStateChannel } from "../common/channels";
import windowHistoryInjectable from "./window-history.injectable";

const frameHistoryStateListenerInjectable = getMessageChannelListenerInjectable({
  id: "main",
  channel: frameHistoryStateChannel,
  getHandler: (di) => di.inject(windowHistoryInjectable).report,
});

export default frameHistoryStateListenerInjectable;
