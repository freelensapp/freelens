/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { preferenceItemInjectionToken } from "../../preference-item-injection-token";
import { MarketplaceIndex } from "./marketplace-index";

const marketplaceIndexPreferenceBlockInjectable = getInjectable({
  id: "marketplace-index-preference-item",

  instantiate: () => ({
    kind: "block" as const,
    id: "marketplace-index",
    parentId: "application-page",
    orderNumber: 21,
    Component: MarketplaceIndex,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default marketplaceIndexPreferenceBlockInjectable;
