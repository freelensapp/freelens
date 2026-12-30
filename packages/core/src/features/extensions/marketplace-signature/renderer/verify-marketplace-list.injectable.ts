/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { getInjectable } from "@ogre-tools/injectable";
import { verifyMarketplaceListChannel } from "../common/marketplace-list-signature";

import type { MarketplaceListSignature } from "../common/marketplace-list-signature";

export type VerifyMarketplaceList = (list: unknown) => Promise<MarketplaceListSignature>;

/**
 * Sigstore needs Node, so main verifies the list.
 */
const verifyMarketplaceListInjectable = getInjectable({
  id: "verify-marketplace-list-in-renderer",

  instantiate: (di): VerifyMarketplaceList => {
    const requestFromChannel = di.inject(requestFromChannelInjectionToken);

    return (list) => requestFromChannel(verifyMarketplaceListChannel, list);
  },
});

export default verifyMarketplaceListInjectable;
