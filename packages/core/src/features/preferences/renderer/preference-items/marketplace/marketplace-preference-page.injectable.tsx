/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { HorizontalLine } from "../../../../../renderer/components/horizontal-line/horizontal-line";
import { PreferencePageComponent } from "../../preference-page-component";
import { preferenceItemInjectionToken } from "../preference-item-injection-token";

import type { PreferenceItemComponent, PreferencePage } from "../preference-item-injection-token";

const MarketplacePage: PreferenceItemComponent<PreferencePage> = ({ children, item }) => (
  <PreferencePageComponent title="Marketplace" id={item.id}>
    {children}
  </PreferencePageComponent>
);

const marketplacePreferencePageInjectable = getInjectable({
  id: "marketplace-preference-page",

  instantiate: () => ({
    kind: "page" as const,
    id: "marketplace-page",
    parentId: "marketplace-tab",
    Component: MarketplacePage,
    childSeparator: () => <HorizontalLine size="sm" />,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default marketplacePreferencePageInjectable;
