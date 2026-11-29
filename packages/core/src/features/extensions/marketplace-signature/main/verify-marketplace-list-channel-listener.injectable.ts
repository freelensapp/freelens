/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { verifyMarketplaceListChannel } from "../common/marketplace-list-signature";
import verifyMarketplaceListInjectable from "./verify-marketplace-list.injectable";

const verifyMarketplaceListChannelListenerInjectable = getRequestChannelListenerInjectable({
  id: "verify-marketplace-list-channel-listener",
  channel: verifyMarketplaceListChannel,
  // Injected on the first request, not when the listener starts: the verification causes side
  // effects, which the tests of the whole application prevent.
  getHandler: (di) => (list) => di.inject(verifyMarketplaceListInjectable)(list),
});

export default verifyMarketplaceListChannelListenerInjectable;
