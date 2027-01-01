/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { preferenceItemInjectionToken } from "../preference-item-injection-token";

/**
 * The first tab of the Extensions group, before the tabs that extensions add.
 */
const marketplacePreferenceTabInjectable = getInjectable({
  id: "marketplace-preference-tab",

  instantiate: () => ({
    kind: "tab" as const,
    id: "marketplace-tab",
    parentId: "extensions-tab-group" as const,
    pathId: "marketplace",
    label: "Marketplace",
    orderNumber: 0,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default marketplacePreferenceTabInjectable;
