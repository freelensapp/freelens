/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { installationIdChannel, installationIdInitializable } from "../common/token";

const installationIdChannelListenerInjectable = getRequestChannelListenerInjectable({
  id: "installation-id-channel-listener",
  channel: installationIdChannel,
  getHandler: (di) => () => di.inject(installationIdInitializable.stateToken),
});

export default installationIdChannelListenerInjectable;
