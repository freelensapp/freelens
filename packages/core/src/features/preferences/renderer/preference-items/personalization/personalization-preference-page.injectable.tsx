/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { HorizontalLine } from "../../../../../renderer/components/horizontal-line/horizontal-line";
import { PreferencePageComponent } from "../../preference-page-component";
import { preferenceItemInjectionToken } from "../preference-item-injection-token";

import type { PreferenceItemComponent, PreferencePage } from "../preference-item-injection-token";

const PersonalizationPage: PreferenceItemComponent<PreferencePage> = ({ children, item }) => (
  <PreferencePageComponent title="Personalization" id={item.id}>
    {children}
  </PreferencePageComponent>
);

const personalizationPreferencePageInjectable = getInjectable({
  id: "personalization-preference-page",

  instantiate: () => ({
    kind: "page" as const,
    id: "personalization-page",
    parentId: "personalization-tab",
    Component: PersonalizationPage,
    childSeparator: () => <HorizontalLine />,
  }),

  injectionToken: preferenceItemInjectionToken,
});

export default personalizationPreferencePageInjectable;
